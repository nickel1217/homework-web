import assert from "node:assert/strict";
import test from "node:test";
import { amount, applyPlan, blankPlanner, changePlan, closedDay, dayId, distribute, finished, learningDays,
  newGoal, pageLabel, recordProgress, rollForward, validatePlanner } from "../src/longPlan.ts";
import { reviewDays, shiftDay } from "../src/reviewLogic.ts";
import { overdue, taskDay } from "../src/taskSchedule.ts";
import { parseBackup } from "../src/backup.ts";
import { getBadgeStats } from "../src/badgeRules.ts";
import { applyPending } from "../src/offline.ts";

const date="2026-07-06";
const day=n=>shiftDay(date,n);
const at=d=>Date.parse(d+"T16:00:00");
const goal={id:"g",planId:"",title:"练习册",category:"数学",assignmentType:"课堂作业",unit:"页",
  first:1,total:30,initial:0,perUnit:3,fixed:0,baseline:{},overrides:{},weekdays:[0,1,2,3,4,5,6],
  start:date,end:day(2),rest:[],buffer:0};
const sum=qs=>qs.reduce((n,q)=>n+q.target,0);
function create(options={}) {
  const g=newGoal({...goal,...options},date);
  const p=blankPlanner();
  const w=changePlan(p,[],{...p,goals:[g]},[g],date,g.title);
  return {p:w.planner,g,tasks:w.after,w};
}
function progress({p,tasks,g},n,close=false,d=date) {
  const w=recordProgress(p,tasks,g,d,n,close,at(d));
  return {p:w.planner,g,tasks:applyPlan(tasks,w),w};
}

test("长期作业：120 页分 50 天全是整数，不漏页不重页",()=>{
  const {p,tasks}=create({total:120,end:day(49)});
  assert.equal(tasks.length,50);
  assert.equal(sum(p.days),120);
  let cursor=0;
  for (const q of p.days) {
    assert.equal(q.offset,cursor);
    assert.ok([2,3].includes(q.target));
    cursor+=q.target;
  }
  assert.ok(tasks.every(t=>!t.autoComplete && t.repeatType==="none" && !t.rewardPoints));
});
test("选择周一三五，跳过休息日、预留日和开始前进度",()=>{
  const {p,g}=create({first:11,total:31,initial:9,weekdays:[0,2,4],rest:[day(2)],buffer:3,end:day(11)});
  assert.deepEqual(learningDays(g),[date,day(4),day(7)]);
  assert.equal(pageLabel(g,p.days[0]),"第 20～26 页");
  assert.equal(sum(p.days),22);
  assert.throws(()=>create({buffer:3}));
  assert.throws(()=>create({rest:[date,day(1),day(2)]}));
  assert.throws(()=>create({total:3,initial:3}));
  assert.throws(()=>create({weekdays:[]}));
});
test("每周一篇：无空作业，未到排期不能因为刷新不断推迟",()=>{
  const {p,tasks}=create({first:0,unit:"篇",total:2,end:day(13)});
  assert.equal(tasks.length,2);
  assert.equal(rollForward(p,tasks,day(1)),undefined);
  assert.equal(rollForward(p,tasks,day(2)),undefined);
  assert.equal(rollForward(p,tasks,p.days[0].date),undefined);
});
test("固定量及单日调整：预留、跳过和不足量",()=>{
  assert.equal(sum(distribute({...goal,fixed:5},date,0)),15);
  const {p}=create({overrides:{[date]:0,[day(1)]:8}});
  assert.deepEqual(p.days.map(x=>x.target),[8,22]);
  assert.equal(sum(distribute({...goal,fixed:12},date,0)),30);
});
test("未达标分次记进度，计时只结算一次；日计划保持不变",()=>{
  const result=create();
  const t=result.tasks[0];
  Object.assign(t,{status:"running",startTime:new Date(at(date)-12*60000).toISOString()});
  const first=progress(result,4);
  assert.equal(first.tasks.find(x=>x.id===t.id).status,"running");
  assert.equal(first.p.days[0].target,10);
  assert.equal(first.p.days[1].offset,10);
  const final=progress(first,6,true);
  const done=final.tasks.find(x=>x.id===t.id);
  assert.equal(amount(final.p,final.g),10);
  assert.equal(done.status,"completed");
  assert.equal(done.segments.length,1);
  assert.deepEqual(taskDay(done,date,date,false),{minutes:12,planned:30,total:1,completed:1});
  const extra=progress(final,4);
  assert.equal(extra.tasks.find(x=>x.id===t.id).actualMinutes,12);
  assert.equal(extra.p.days[1].offset,14);
  assert.equal(rollForward(extra.p,extra.tasks,day(1)),undefined);
});
test("提前收工不假装完成，剩余量均摊，今天与基准不变",()=>{
  const {g,p,tasks}=progress(create(),4,true);
  assert.equal(closedDay(p,g,date),true);
  assert.equal(tasks.find(t=>t.startDate===date).status,"paused");
  assert.deepEqual(p.days.map(x=>x.target),[10,13,13]);
  assert.deepEqual(Object.values(g.baseline),[10,10,10]);
  assert.equal(overdue(tasks.find(t=>t.startDate===date),day(1)),false);
  assert.equal(rollForward(p,tasks,day(1)),undefined);
});
test("整天未登录或只记了部分，次日保持原任务量并从未做的页开始",()=>{
  for (const n of [0,3]) {
    const s=n?progress(create(),n):create();
    const w=rollForward(s.p,s.tasks,day(1));
    assert.deepEqual(w.planner.days.map(x=>x.target),[10,10,20-n]);
    assert.equal(w.planner.days[1].offset,n);
    const tasks=applyPlan(s.tasks,w);
    assert.equal(tasks.find(t=>t.startDate===day(1)).description,"第 "+(n+1)+"～"+(n+10)+" 页");
    assert.equal(rollForward(w.planner,tasks,day(1)),undefined);
    assert.equal(tasks.find(t=>t.startDate===date).plannedMinutes,30);
  }
});
test("休息日自愿完成，计入进度但不增加日计划或任务分母",()=>{
  const rest=progress(create({rest:[date]}),8);
  const extra=rest.tasks.find(t=>t.startDate===date);
  assert.equal(extra.plannedMinutes,0);
  assert.deepEqual(taskDay(extra,date,date,false),{planned:0,total:0,completed:0,minutes:0});
  assert.equal(sum(rest.p.days),22);
  assert.equal(amount(rest.p,rest.g),8);
  assert.equal(getBadgeStats(rest.tasks,[],[],date,date).completedTasks,0);
  const data={tasks:rest.tasks,exams:[],badges:[],ledger:[],today:date};
  const review=reviewDays(data,date,date).get(date);
  assert.equal(review.completed,0);
  assert.equal(review.work.length,0);
  assert.throws(()=>progress(create({rest:[date]}),0,true));
});
test("漏掉最后一项稀疏安排时，剩余学习日重新安排一次",()=>{
  const {p,tasks}=create({total:1,end:day(13)});
  const today=shiftDay(p.days[0].date,1);
  const w=rollForward(p,tasks,today);
  assert.equal(w.after.length,1);
  assert.equal(rollForward(w.planner,applyPlan(tasks,w),today),undefined);
});
test("提前完成移除未来作业，不会重复生成；不允许超量或跨日误报",()=>{
  const s=progress(create(),30);
  assert.equal(s.tasks.length,1);
  assert.equal(finished(s.p,s.g),true);
  assert.equal(rollForward(s.p,s.tasks,day(1)),undefined);
  assert.throws(()=>progress(s,1));
  assert.throws(()=>progress(create(),31));
  assert.throws(()=>progress(create(),-1));
  const {p,tasks,g}=create();
  assert.throws(()=>recordProgress(p,tasks,g,date,2,true,at(day(1))));
});
test("修改日历只更新未来，不会清除已有时间记录",()=>{
  const {g,p,tasks}=create();
  const update={...g,rest:[date,day(1)]};
  const change=()=>changePlan(p,tasks,{...p,goals:[update]},[update],date,"改期");
  const write=change();
  assert.deepEqual(write.planner.days.map(x=>x.target),[10,20]);
  assert.ok(!write.before.some(t=>t.startDate===date));
  tasks[1].status="running";
  assert.throws(change);
});
test("离线顺序重放与恢复备份，不重复创建，缺失关联则拒绝恢复",()=>{
  const initial=create();
  const final=progress(initial,10);
  const operations=[initial.w,final.w].map(plan=>({plan}));
  const backup=applyPending({tasks:[],settings:[],badges:[],rewards:[],exams:[]},operations);
  const again=applyPending(backup,operations);
  assert.equal(again.tasks.length,3);
  assert.equal(again.planner.entries.length,1);
  assert.equal(parseBackup(JSON.stringify(again)).planner.days[0].id,dayId(goal.id,date));
  assert.throws(()=>validatePlanner(again.planner,again.tasks.slice(1)));
  assert.throws(()=>parseBackup(JSON.stringify({...again,planner:undefined})));
});
