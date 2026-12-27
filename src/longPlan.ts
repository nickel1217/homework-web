import type { AssignmentType, Task } from "./types";
import { isStudyDate, isStudyTimestamp } from "./studyData.ts";
import { mondayOffset, shiftDay } from "./reviewLogic.ts";
import { closeRun, localDay } from "./studyLogic.ts";
import { guardRun } from "./timerCare.ts";

export type Calendar = { start:string; end:string; weekdays:number[]; rest:string[]; buffer:number };
export type Holiday = Calendar & { id:string; name:string; budget:number };
export type Goal = Calendar & {
  id:string; title:string; category:string; assignmentType:AssignmentType; planId:string;
  unit:string; first:number; total:number; initial:number; perUnit:number; fixed:number;
  baseline:Record<string,number>; overrides:Record<string,number>; archived?:boolean;
};
export type Quota = { id:string; goal:string; date:string; target:number; offset:number };
export type Entry = { id:string; goal:string; date:string; amount:number; at:string; closed:boolean };
export type Planner = { revision:string; plans:Holiday[]; goals:Goal[]; days:Quota[]; entries:Entry[] };
export type PlanWrite = { previous:string; planner:Planner; before:Task[]; after:Task[]; label:string };
export const blankPlanner = ():Planner=>({revision:"",plans:[],goals:[],days:[],entries:[]});
export const dayId = (goal:string,date:string)=>"long:"+goal+":"+date;
export const isLong = (t:Task)=>t.id.startsWith("long:");
export const amount = (p:Planner,g:Goal,date?:string)=>p.entries.reduce((n,e)=>
  e.goal===g.id && (!date || date===e.date) ? n+e.amount : n,date?0:g.initial);
export const finished = (p:Planner,g:Goal)=>amount(p,g)>=g.total;
export const closedDay = (p:Planner,g:Goal,date:string)=>p.entries.some(e=>e.goal===g.id && e.date===date && e.closed);
export const goalFor = (p:Planner,t:Task)=>isLong(t)?p.goals.find(g=>g.id===t.id.split(":")[1]):undefined;

export function pageLabel(g:Goal,q:Quota) {
  if (!q.target) return "自主学习";
  if (!g.first) return q.target+" "+g.unit;
  const start=g.first+q.offset;
  return "第 "+start+(q.target>1?"～"+(start+q.target-1):"")+" 页";
}

const int=(v:number,min=0,max=100000)=>Number.isSafeInteger(v) && v>=min && v<=max;
const name=(s:string)=>typeof s==="string" && s.trim() && s.length<=200 && !s.includes("\0");
const key=(s:string)=>typeof s==="string" && /^[a-zA-Z0-9-]{1,80}$/.test(s);
export function checkCalendar(c:Calendar) {
  if (!isStudyDate(c.start)||!isStudyDate(c.end)||c.start>c.end||c.end>shiftDay(c.start,365))
    throw Error("请检查日期范围，单次计划最多 366 天。");
  if (!Array.isArray(c.weekdays)||!c.weekdays.length||!c.weekdays.every(n=>int(n,0,6))) throw Error("请至少选择一个学习日。");
  if (!Array.isArray(c.rest)||!c.rest.every(isStudyDate)||!int(c.buffer,0,365)||shiftDay(c.end,-c.buffer)<c.start)
    throw Error("请检查休息日和提前完成天数。");
}

export function checkGoal(g:Goal) {
  checkCalendar(g);
  if (!key(g.id)||!name(g.title)||!name(g.category)||!name(g.unit)||!["课堂作业","课外作业"].includes(g.assignmentType))
    throw Error("请填写作业名称、科目和单位。");
  if (!int(g.total,1)||!int(g.initial,0,g.total-1)||!int(g.first)||!int(g.fixed)||!Number.isFinite(g.perUnit)||!(g.perUnit>0 && g.perUnit<=1440)
      || typeof g.planId!=="string" || (g.archived!==undefined && typeof g.archived!=="boolean"))
    throw Error("请检查总量、已完成数量和每单位用时，已完成量必须小于总量。");
  for (const map of [g.baseline,g.overrides]) {
    if (!map || typeof map!=="object" || Array.isArray(map) || !Object.entries(map).every(([d,n])=>isStudyDate(d)&&int(n)))
      throw Error("每日任务量无效。");
  }
}

export function validatePlanner(value:unknown,tasks:Task[]):Planner {
  const p=value as Planner;
  const invalid=()=>{throw Error("长期作业备份有误，请核对计划、进度与每日作业。");};
  if (!p || !(p.revision===""||key(p.revision))) invalid();
  for (const list of [p.plans,p.goals,p.days,p.entries]) {
    if (!Array.isArray(list)||new Set(list.map(x=>x.id)).size!==list.length) invalid();
  }
  for (const plan of p.plans) {
    checkCalendar(plan);
    if (!key(plan.id)||!name(plan.name)||!int(plan.budget,1,1440)) invalid();
  }
  const goals=new Set(p.goals.map(g=>g.id));
  for (const g of p.goals) {
    checkGoal(g);
    if ((g.planId && !p.plans.some(x=>x.id===g.planId))||amount(p,g)>g.total) invalid();
  }
  const byId=new Map(tasks.filter(isLong).map(t=>[t.id,t]));
  if (byId.size!==p.days.length) invalid();
  for (const q of p.days) {
    const task=byId.get(q.id);
    if (!task || !goals.has(q.goal)||!isStudyDate(q.date)||task.startDate!==q.date||q.id!==dayId(q.goal,q.date)
      ||!int(q.target)||!int(q.offset)||task.repeatType!=="none"||task.autoComplete||task.endDate||task.totalSessionId
      ||task.rewardPoints||task.penaltyPoints||task.overduePoints||!!q.target!==!!task.plannedMinutes) invalid();
  }
  for (const e of p.entries) {
    if (!key(e.id)||!goals.has(e.goal)||!isStudyDate(e.date)||!byId.has(dayId(e.goal,e.date))||!int(e.amount)
      ||typeof e.closed!=="boolean"||!isStudyTimestamp(e.at)) invalid();
  }
  return p;
}

export function learningDays(c:Calendar,from=c.start) {
  checkCalendar(c);
  const days:string[]=[];
  const end=shiftDay(c.end,-c.buffer);
  for (let d=from<c.start?c.start:from;d<=end;d=shiftDay(d,1)) {
    if (c.weekdays.includes(mondayOffset(d))&&!c.rest.includes(d)) days.push(d);
    if (d===end) break;
  }
  return days;
}

// Round cumulative shares, not each day. For sparse goals this spaces whole
// essays across the holiday without creating empty assignments.
export function distribute(g:Goal,from:string,offset:number) {
  checkGoal(g);
  const days=learningDays(g,from);
  const free=days.filter(d=>g.overrides[d]===undefined);
  const reserved=days.reduce((n,d)=>n+(g.overrides[d]??0),0);
  const left=Math.max(0,g.total-offset-reserved);
  const share=(i:number)=>free.length?Math.round(i*left/free.length):0;
  const result:Quota[]=[];
  let i=0,available=left;
  for (const date of days) {
    let target=g.overrides[date];
    if (target===undefined) {
      target=Math.min(available,g.fixed || share(i+1)-share(i));
      available-=target;
      i++;
    }
    target=Math.min(target,g.total-offset);
    if (target<=0) continue;
    result.push({id:dayId(g.id,date),date,goal:g.id,target,offset});
    offset+=target;
  }
  return result;
}

export function makeDaily(g:Goal,q:Quota):Task {
  return {id:q.id,category:g.category,title:g.title,assignmentType:g.assignmentType,
    description:pageLabel(g,q),plannedMinutes:Math.ceil(q.target*g.perUnit),startDate:q.date,
    status:"pending",repeatType:"none",autoComplete:false,rewardPoints:0,overduePoints:0,penaltyPoints:0,
    actualMinutes:0,createdAt:new Date().toISOString()};
}

export function newGoal(g:Goal,today:string) {
  const days=distribute(g,today,g.initial);
  if (!days.length) throw Error("剩余日期内没有可用学习日，请调整日历。");
  return {...g,baseline:Object.fromEntries(days.map(q=>[q.date,q.target]))};
}

export function projectedOffset(p:Planner,g:Goal,today:string) {
  const done=amount(p,g);
  const quota=p.days.find(q=>q.id===dayId(g.id,today));
  const reserved=quota && !closedDay(p,g,today)? Math.max(0,quota.target-amount(p,g,today)):0;
  return Math.min(g.total,done+reserved);
}

export function changePlan(p:Planner,tasks:Task[],next:Planner,goals:Goal[],today:string,label:string,
  changed?:{day:Quota;task:Task}) : PlanWrite {
  const previous=new Map(tasks.map(t=>[t.id,t]));
  const before:Task[]=[],after:Task[]=[];
  const planner={...next,revision:crypto.randomUUID(),days:[...next.days]};
  if (changed) {
    const old=previous.get(changed.day.id);
    if (old) before.push(old);
    else planner.days.push(changed.day);
    after.push(changed.task);
  }
  for (const g of goals) {
    const existing=p.goals.some(x=>x.id===g.id);
    const from=existing ? shiftDay(today,1) : today;
    const old=planner.days.filter(q=>q.goal===g.id && q.date>=from);
    const future=g.archived?[]:distribute(g,from,projectedOffset(planner,g,today));
    const map=new Map(future.map(q=>[q.id,q]));
    for (const day of old) {
      const task=previous.get(day.id);
      if (!task || task.status!=="pending" || task.actualMinutes || task.segments?.length || task.startTime) {
        throw Error("未来日期中有学习记录，已保留原计划。");
      }
      const q=map.get(day.id);
      if (q && q.target===day.target && q.offset===day.offset && task.description===pageLabel(g,q) && task.title===g.title &&
        task.category===g.category && task.assignmentType===g.assignmentType && task.plannedMinutes===Math.ceil(q.target*g.perUnit)) {
        map.delete(day.id);
      } else before.push(task);
    }
    planner.days=planner.days.filter(q=>q.goal!==g.id||q.date<from).concat(future);
    for (const day of map.values()) after.push(makeDaily(g,day));
  }
  return {previous:p.revision,planner,before,after,label};
}

export function recordProgress(p:Planner,tasks:Task[],g:Goal,today:string,add:number,finish:boolean,now=Date.now()):PlanWrite {
  const done=amount(p,g);
  const id=dayId(g.id,today);
  const q=p.days.find(d=>d.id===id)??{id,goal:g.id,date:today,target:0,offset:done};
  if (!int(add,0,g.total-done)||(!add&&(!finish||!q.target))||done>=g.total||g.archived
      || (today<g.start && !q.target)||today!==localDay(now))
    throw Error("进度或日期已变化，请重新核对。");
  const task=tasks.find(t=>t.id===id)??makeDaily(g,q);
  if (guardRun(task,now)) throw Error("计时已自动暂停，请刷新后再记录。");
  const count=amount(p,g,today)+add;
  const met=count>0 && (count>=q.target || done+add===g.total);
  const close=finish||met||closedDay(p,g,today);
  if (!add && closedDay(p,g,today)) throw Error("今天已经记录过了。");
  const entry={id:crypto.randomUUID(),goal:g.id,date:today,amount:add,closed:close,at:new Date(now).toISOString()};
  const next={...p,entries:[...p.entries,entry]};
  let updated=task;
  if (task.status!=="completed" && close) {
    const stop=closeRun(task,now,met);
    updated={...task,...stop,startTime:stop.startTime??undefined};
  }
  return changePlan(p,tasks,next,[g],today,g.title,{day:q,task:updated});
}

// A missed day may have no entry at all. Detect a gap in the page offsets
// rather than spreading sparse work again every time the app refreshes.
export function rollForward(p:Planner,tasks:Task[],today:string) {
  const changed:Goal[]=[];
  const corrections=new Map<string,Quota>();
  for (const g of p.goals) {
    if (g.archived || finished(p,g) || today<=g.start) continue;
    const todayId=dayId(g.id,today);
    const q=p.days.find(d=>d.id===todayId);
    const start=amount(p,g)-amount(p,g,today);
    const next=p.days.filter(d=>d.goal===g.id && d.date>today).sort((a,b)=>a.date.localeCompare(b.date))[0];
    if (q && q.offset!==start) corrections.set(q.id,{...q,offset:start});
    const offset=projectedOffset(p,g,today);
    if (corrections.has(todayId) || (next ? next.offset!==offset :
        offset<g.total && today<g.end && distribute(g,shiftDay(today,1),offset).length>0)) changed.push(g);
  }
  if (!changed.length) return;
  const write=changePlan(p,tasks,{...p,days:p.days.map(d=>corrections.get(d.id)??d)},changed,today,"更新长期作业");
  for (const q of corrections.values()) {
    const t=tasks.find(t=>t.id===q.id);
    if (!t) throw Error("长期作业数据不完整。");
    write.before.push(t);
    write.after.push({...t,description:pageLabel(changed.find(g=>g.id===q.goal)!,q)});
  }
  return write;
}

export function applyPlan(tasks:Task[],write:PlanWrite) {
  const replaced=new Set([...write.before,...write.after].map(t=>t.id));
  return [...tasks.filter(t=>!replaced.has(t.id)),...write.after];
}
