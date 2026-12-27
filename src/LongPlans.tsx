import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, Check, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import { shiftDay, mondayOffset } from "./reviewLogic";
import { localDay } from "./studyLogic";
import {
  amount, changePlan, checkCalendar, checkGoal, closedDay, dayId, distribute, finished, goalFor, learningDays,
  newGoal, pageLabel, projectedOffset, recordProgress,
  type Calendar, type Goal, type Holiday, type Planner, type PlanWrite, type Quota,
} from "./longPlan";
import type { AssignmentType, Subject, Task } from "./types";
import type { StudyController } from "./useStudyController";
import "./longPlans.css";

type Shared = { planner:Planner; tasks:Task[]; save:(write:PlanWrite)=>Promise<void>; study:StudyController };
type Props = Shared & { subjects:Subject[]; today:string; parent:boolean };
const week=["一","二","三","四","五","六","日"];
const calendar=({start,end,weekdays,rest,buffer}:Calendar):Calendar=>({start,end,weekdays,rest,buffer});
const defaultCalendar=(today:string)=>({start:today,end:shiftDay(today,29),weekdays:[0,1,2,3,4],rest:[],buffer:0});
const message=(e:unknown)=>e instanceof Error?e.message:"暂时无法保存，请稍后重试。";

function Modal({title,children,close,submit,action="保存",busy}:{
  title:string; children:ReactNode; close:()=>void; submit:()=>Promise<void>; action?:string; busy:boolean;
}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="lp-modal" aria-label={title}
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <form onSubmit={async e=>{
      e.preventDefault();
      if (busy) return;
      setError("");
      try { await submit(); close(); } catch (err) { setError(message(err)); }
    }}>
      <header><h2>{title}</h2><button type="button" className="icon-button" disabled={busy} onClick={close} aria-label="关闭"><X size={20}/></button></header>
      <div className="lp-body">{children}</div>
      {error && <p className="lp-warning" role="alert">{error}</p>}
      <footer><button className="secondary-button" type="button" disabled={busy} onClick={close}>取消</button>
        <button className="primary-button" disabled={busy}><Check size={18}/>{busy?"保存中":action}</button></footer>
    </form>
  </dialog>;
}

function Num({label,value,set,min=0,max=100000,step=1,disabled=false}:{
  label:string;value:number;set:(n:number)=>void;min?:number;max?:number;step?:number;disabled?:boolean;
}) {
  return <label>{label}<input type="number" required disabled={disabled} step={step} min={min} max={max}
    value={Number.isFinite(value)?value:""} onChange={e=>set(e.target.valueAsNumber)}/></label>;
}

function CalendarFields({value:c,update}:{value:Calendar;update:(change:Partial<Calendar>)=>void}) {
  return <>
    <div className="lp-pair">
      <label>开始日期<input type="date" required value={c.start} onChange={e=>update({start:e.target.value})}/></label>
      <label>截止日期<input type="date" required min={c.start} value={c.end} onChange={e=>update({end:e.target.value})}/></label>
    </div>
    <fieldset><legend>每周学习日</legend>
      <div className="lp-week">{week.map((label,i)=><button type="button" key={label} aria-label={"周"+label}
        aria-pressed={c.weekdays.includes(i)} onClick={()=>update({weekdays:c.weekdays.includes(i)?c.weekdays.filter(n=>n!==i):[...c.weekdays,i]})}>{label}</button>)}</div>
    </fieldset>
    <div className="lp-pair">
      <Num label="提前完成（天）" value={c.buffer} max={365} set={buffer=>update({buffer})}/>
      <label>添加休息日<input type="date" min={c.start} max={c.end} value="" onChange={e=>{
        const d=e.target.value;
        if (d && !c.rest.includes(d)) update({rest:[...c.rest,d].sort()});
      }}/></label>
    </div>
    {!!c.rest.length && <div className="lp-actions">{c.rest.map(d=>
      <button type="button" className="pill status-pending" key={d} onClick={()=>update({rest:c.rest.filter(x=>x!==d)})}>
        {d}<X size={14}/></button>)}</div>}
  </>;
}

function CalendarEditor({plan,props,close,select}:{plan:Holiday;props:Props;close:()=>void;select:(id:string)=>void}) {
  const {planner:p,today,tasks,save,study}=props;
  const [c,set]=useState(plan);
  const [version]=useState(p.revision);
  const linked=p.goals.filter(g=>g.planId===c.id);
  const existing=p.plans.some(x=>x.id===c.id);
  let count=0;
  try { count=learningDays(c,today).length; } catch { /* Validated on submit. */ }
  return <Modal title={existing?"修改假期计划":"新建假期计划"} close={close} busy={study.busy} submit={async()=>{
    if (version!==p.revision) throw Error("计划已在其他设备更新，请重新打开。");
    checkCalendar(c);
    if (!c.name.trim() || (!count && !existing)) throw Error("请填写计划名称并至少留出一个学习日。");
    const revised=linked.map(g=>({...g,...calendar(c)}));
    const next={...p,plans:[...p.plans.filter(x=>x.id!==c.id),{...c,name:c.name.trim()}],
      goals:p.goals.map(g=>revised.find(x=>x.id===g.id)??g)};
    await save(changePlan(p,tasks,next,revised,today,c.name));
    select(c.id);
  }}>
    <label>计划名称<input required maxLength={64} placeholder="例如：寒假计划" value={c.name} onChange={e=>set({...c,name:e.target.value})}/></label>
    <CalendarFields value={c} update={f=>set({...c,...f})}/>
    <Num label="每日建议学习时长（分钟）" value={c.budget} min={1} max={1440} set={budget=>set({...c,budget})}/>
    <p className="lp-note">剩余 {count} 个学习日{linked.length>0?" · 将重排 "+linked.length+" 项长期作业，保留今天及历史安排。":""}</p>
  </Modal>;
}

function Schedule({days,goal,planner}:{days:Quota[];goal:Goal;planner?:Planner}) {
  return <div className="lp-dates">{days.map(q=><div key={q.id}>
    <span>{q.date.slice(5)} 周{week[mondayOffset(q.date)]}</span>
    <b>{pageLabel(goal,q)}</b>
    <span>{planner?amount(planner,goal,q.date)+(q.target?"/"+q.target:"")+" "+goal.unit:Math.ceil(q.target*goal.perUnit)+" 分钟"}</span>
  </div>)}</div>;
}

function GoalEditor({goal,props,close,select}:{goal:Goal;props:Props;close:()=>void;select:(id:string)=>void}) {
  const {planner:p,tasks,save,today,subjects,study}=props;
  const existing=p.goals.some(g=>g.id===goal.id);
  const [g,set]=useState(goal);
  const [version]=useState(p.revision);
  const [adjust,setAdjust]=useState("");
  const [fixed,setFixed]=useState(!!g.fixed);
  const [page,setPage]=useState(!!g.first);
  const [last,setLast]=useState(g.first+g.total-1);
  const update=(f:Partial<Goal>)=>set({...g,...f});
  const group=p.plans.find(x=>x.id===g.planId);
  const from=existing?shiftDay(today,1):today;
  const draft={...g,title:g.title.trim(),unit:g.unit.trim(),total:page?last-g.first+1:g.total};
  const offset=projectedOffset(p,draft,today);
  let days:Quota[]=[],error="";
  try {
    days=distribute({...draft,title:draft.title||"预览"},from,offset);
  } catch (e) { error=message(e); }
  const missing=draft.total-offset-days.reduce((n,q)=>n+q.target,0);
  const overrides=Object.entries(g.overrides).filter(([d])=>d>=from).sort();
  const peak=Math.max(0,...days.map(q=>Math.ceil(q.target*g.perUnit)));
  return <Modal title={existing?"修改长期作业":"添加长期作业"} close={close} busy={study.busy} submit={async()=>{
    if (version!==p.revision) throw Error("计划已在其他设备更新，请重新打开。");
    checkGoal(draft);
    if (draft.total<=amount(p,draft))
      throw Error("目标总量必须大于累计完成量。");
    if (overrides.some(([d])=>!learningDays(draft,from).includes(d))) throw Error("有单日安排不在学习日内，请先移除。");
    const item=existing?draft:newGoal(draft,today);
    const next={...p,goals:existing?p.goals.map(x=>x.id===g.id?item:x):[...p.goals,item]};
    await save(changePlan(p,tasks,next,[item],today,item.title));
    select(g.planId||"solo");
  }}>
    <label>作业名称<input required maxLength={100} placeholder="例如：寒假数学练习册" value={g.title} onChange={e=>update({title:e.target.value})}/></label>
    <div className="lp-pair">
      <label>科目<select value={g.category} onChange={e=>update({category:e.target.value})}>
        {[...new Set([...subjects.map(s=>s.name),g.category])].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>类别<select value={g.assignmentType} onChange={e=>update({assignmentType:e.target.value as AssignmentType})}>
        <option>课堂作业</option><option>课外作业</option></select></label>
    </div>
    <label>所属计划<select value={g.planId} onChange={e=>{
      const plan=p.plans.find(x=>x.id===e.target.value);
      update({planId:plan?.id??"",...(plan?calendar(plan):{})});
    }}><option value="">独立安排</option>{p.plans.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    {group?<p className="lp-note">{g.start} 至 {g.end} · 沿用假期学习日</p>:
      <CalendarFields value={g} update={update}/>}
    <div className="lp-pair">
      <label>任务单位<input required list="lp-units" maxLength={10} disabled={existing} value={g.unit}
        onChange={e=>{const unit=e.target.value;setPage(unit==="页");update({unit,first:unit==="页"?1:0});}}/>
        <datalist id="lp-units">{["页","篇","题","课","章","本","次","分钟"].map(u=><option key={u}>{u}</option>)}</datalist></label>
      <Num label="每单位用时（分钟）" min={0.1} step={0.1} max={1440} value={g.perUnit} set={perUnit=>update({perUnit})}/>
    </div>
    {page?<div className="lp-pair">
      <Num label="起始页" min={1} disabled={existing} value={g.first} set={first=>update({first})}/>
      <Num label="结束页" min={g.first||1} value={last} set={setLast}/>
    </div>:<Num label="总任务量" min={1} value={g.total} set={total=>update({total})}/>}
    <div className="lp-pair">
      <Num label="开始前已完成" disabled={existing} value={g.initial} set={initial=>update({initial})}/>
      <label>分配方式<select value={fixed?"fixed":"auto"} onChange={e=>{
        const yes=e.target.value==="fixed"; setFixed(yes);update({fixed:yes?1:0});
      }}><option value="auto">自动均分</option><option value="fixed">每天固定量</option></select></label>
    </div>
    {fixed && <Num label={"每天（"+g.unit+"）"} min={1} value={g.fixed} set={n=>update({fixed:n})}/>}
    <details><summary>单日调整{overrides.length>0?" · "+overrides.length+" 天":""}</summary>
      <label>调整日期<input type="date" min={from>g.start?from:g.start} max={g.end} value={adjust} onChange={e=>setAdjust(e.target.value)}/></label>
      {adjust && <Num label="当日任务量（0 为休息）" value={g.overrides[adjust]??days.find(q=>q.date===adjust)?.target??0}
        set={n=>update({overrides:{...g.overrides,[adjust]:n}})}/>}
      <div className="lp-actions">{overrides.map(([d,n])=><button type="button" key={d} className="pill status-pending"
        onClick={()=>update({overrides:Object.fromEntries(Object.entries(g.overrides).filter(([date])=>date!==d))})}>{d} · {n}{g.unit}<X size={14}/></button>)}</div>
    </details>
    <section className="lp-preview">
      {existing && <p>今天和历史安排不变，以下为明天起的新安排。</p>}
      {error?<p className="lp-warning">{error}</p>:<>
        <b>共 {draft.total} {g.unit} · 排期 {days.length} 天 · 每天最多 {peak} 分钟</b>
        {missing>0 && <p className="lp-warning">按当前安排还有 {missing} {g.unit} 无法排入，请增加任务量或学习日。</p>}
        {group && peak>group.budget && <p className="lp-warning">单日用时超出建议的 {group.budget} 分钟。</p>}
        <Schedule days={days} goal={draft}/>
      </>}
    </section>
  </Modal>;
}

export function QuotaInfo({planner:p,task}:{planner:Planner;task:Task}) {
  const g=goalFor(p,task);
  const q=p.days.find(x=>x.id===task.id);
  if (!g || !q) return null;
  const done=amount(p,g);
  return <div className="lp-info">
    当日 {amount(p,g,q.date)}{q.target?"/"+q.target:""} {g.unit} · 累计 {done}/{g.total} {g.unit}
    <progress aria-label={g.title+"总进度"} value={done} max={g.total}/>
  </div>;
}

export function ProgressDialog({planner:p,tasks,study,save}:Shared) {
  const {goal:g,date,finish,revision}=study.progress!;
  const done=amount(p,g),todayDone=amount(p,g,date);
  const q=p.days.find(x=>x.id===dayId(g.id,date));
  const remaining=g.total-done;
  const due=Math.min(remaining,Math.max(0,(q?.target??0)-todayDone));
  const [add,setAdd]=useState(finish?due:1);
  const [byPage,setPage]=useState(false);
  const before=g.first+done-1;
  const [stop,setStop]=useState(finish);
  const met=add>=due && add>0;
  return <Modal title={finish?"今日完成":"记录进度"} busy={study.busy} close={()=>study.setProgress(null)}
    action={met?"确认完成":stop?"保存并暂停":"保存进度"} submit={async()=>{
      if (revision!==p.revision || date!==localDay(Date.now())) throw Error("进度或日期已更新，请关闭后重新核对。");
      const write=recordProgress(p,tasks,g,date,add,stop);
      await save(write);
      if ((met || stop) && study.focus?.id===dayId(g.id,date)) study.close();
    }}>
    <h3>{g.title}</h3>
    <p>{q?.target?"今日已完成 "+todayDone+" / "+q.target+" "+g.unit:"今天自主学习"} · 总计还剩 {remaining} {g.unit}</p>
    {g.first>0 && <div className="lp-tabs">
      <button type="button" aria-pressed={!byPage} onClick={()=>setPage(false)}>按数量</button>
      <button type="button" aria-pressed={byPage} onClick={()=>setPage(true)}>按页码</button>
    </div>}
    <div className="lp-step">
      <button type="button" className="secondary-button" aria-label="减少" disabled={!add} onClick={()=>setAdd(add-1)}><Minus size={20}/></button>
      <Num label={byPage?"已做到第几页":"本次新增（"+g.unit+"）"} value={byPage?before+add:add}
        min={(byPage?before:0)+(stop && due && !closedDay(p,g,date)?0:1)} max={remaining+(byPage?before:0)}
        set={n=>setAdd(byPage?n-before:n)}/>
      <button type="button" className="secondary-button" aria-label="增加" disabled={add>=remaining} onClick={()=>setAdd((add||0)+1)}><Plus size={20}/></button>
    </div>
    {!!due && <button type="button" className="secondary-button" onClick={()=>setAdd(due)}>补足今日目标 · +{due} {g.unit}</button>}
    {Number.isInteger(add) && add>=0 && add<=remaining &&
      <div className="lp-preview">本次 +{add} {g.unit} · 累计 {done+add}/{g.total} {g.unit}
        {done+add===g.total?<p>长期目标完成，后续安排将取消。</p>:met?<p>今日达标，后续安排自动更新。</p>:
          <label className="lp-check"><input type="checkbox" checked={stop} onChange={e=>setStop(e.target.checked)}/>
            今天先到这里，暂停并重新分配剩余任务</label>}
      </div>}
  </Modal>;
}

export function LongPlans(props:Props) {
  const {planner:p,parent,today,study,save,tasks}=props;
  const [selected,select]=useState("");
  const [editing,setEditing]=useState<Goal|Holiday>();
  const [archived,setArchived]=useState(false);
  const [error,setError]=useState("");
  const linked=p.plans.find(x=>x.id===selected);
  const goals=p.goals.filter(x=>(!selected || (x.planId||"solo")===selected) && !!x.archived===archived);
  const close=()=>setEditing(undefined);
  const choose=(id:string)=>{select(id);setArchived(false);};
  const create=()=>setEditing({id:crypto.randomUUID(),title:"",planId:linked?.id??"",
    category:props.subjects[0]?.name??"语文",assignmentType:"课堂作业",unit:"页",first:1,total:30,
    initial:0,perUnit:5,fixed:0,overrides:{},baseline:{},...calendar(linked??defaultCalendar(today))});
  async function toggle(g:Goal) {
    if (!g.archived && !window.confirm("归档「"+g.title+"」？保留已有进度和用时，取消后续安排。")) return;
    const item={...g,archived:!g.archived};
    try {
      setError("");
      const current=tasks.find(t=>t.id===dayId(g.id,today));
      if (current?.status==="running") throw Error("请先暂停正在计时的作业。");
      const write=changePlan(p,tasks,{...p,goals:p.goals.map(x=>x.id===item.id?item:x)},[item],today,g.title);
      if (item.archived && current && current.status==="pending" && !current.actualMinutes &&
          !current.segments?.length && !p.entries.some(e=>e.goal===g.id && e.date===today)) {
        write.before.push(current);
        write.planner.days=write.planner.days.filter(d=>d.id!==current.id);
      }
      await save(write);
    } catch(e) { setError(message(e)); }
  }
  return <section className="lp-page">
    <div className="plan-heading"><h2>长期作业</h2>
      {parent && <div>
        <button className="secondary-button" onClick={()=>setEditing({id:crypto.randomUUID(),name:"",budget:120,...defaultCalendar(today)})}>
          <CalendarDays size={18}/>新建假期计划</button>
        <button className="primary-button" onClick={create}><Plus size={18}/>添加长期作业</button>
      </div>}
    </div>
    <div className="lp-actions">
      <select aria-label="筛选假期" value={selected} onChange={e=>choose(e.target.value)}>
        <option value="">全部计划</option>{p.plans.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}<option value="solo">独立安排</option>
      </select>
      {linked && <>
        <span>{linked.start} 至 {linked.end} · 每日建议 {linked.budget} 分钟</span>
        {parent && <button className="secondary-button" onClick={()=>setEditing(linked)}><Pencil size={16}/>修改计划</button>}
        {parent && !p.goals.some(g=>g.planId===linked.id) && <button className="icon-button" title="删除空计划" aria-label="删除空计划" onClick={async()=>{
          if (!window.confirm("删除「"+linked.name+"」？")) return;
          try {
            await save(changePlan(p,tasks,{...p,plans:p.plans.filter(c=>c.id!==linked.id)},[],today,linked.name));
            choose("");
          } catch(e) {setError(message(e));}
        }}><Trash2 size={18}/></button>}
      </>}
      {parent && p.goals.some(g=>g.archived) && <button className="secondary-button" onClick={()=>setArchived(!archived)}>{archived?"返回进行中":"查看归档"}</button>}
    </div>
    {error && <p className="lp-warning" role="alert">{error}</p>}
    {!goals.length && <p className="lp-empty">{archived?"暂无归档":linked?"这份假期计划还没有作业。":"暂无长期作业"}</p>}
    {goals.map(g=>{
      const days=p.days.filter(q=>q.goal===g.id).sort((a,b)=>a.date.localeCompare(b.date));
      const q=days.find(x=>x.date===today);
      const done=amount(p,g),allDone=finished(p,g);
      const todayDone=amount(p,g,today);
      const plan=p.plans.find(c=>c.id===g.planId);
      const future=days.filter(x=>x.date>today);
      const gap=g.total-projectedOffset(p,g,today)-future.reduce((n,x)=>n+x.target,0);
      const todayTask=tasks.find(t=>t.id===q?.id);
      const active=!!q?.target && todayTask && todayTask.status!=="completed";
      return <article key={g.id} className="lp-goal">
        <div className="lp-actions">
          <span className="pill" style={{color:props.subjects.find(x=>x.name===g.category)?.color}}>{g.category}</span>
          <span>{plan?.name??"独立安排"}</span>
          <span>{g.start} 至 {g.end}</span>
          {allDone?<b>已完成</b>:g.end<today && <b className="lp-warning">已逾期</b>}
        </div>
        <h3>{g.title}</h3>
        <div className="lp-meter"><progress max={g.total} value={done} aria-label="总进度"/><b>{done}/{g.total} {g.unit}</b></div>
        {!archived && !allDone && <>
          <p>{q?.target?"今天 · "+pageLabel(g,q)+" · 已完成 "+todayDone+"/"+q.target+" "+g.unit:
            today<g.start?"尚未开始":todayDone?"今天自主完成 "+todayDone+" "+g.unit:"今天没有安排"}
            {future.length>0 && " · 下次 "+future[0].date.slice(5)+" "+pageLabel(g,future[0])}</p>
          {gap>0 && <p className="lp-warning">还有 {gap} {g.unit} 未排入学习日</p>}
        </>}
        <div className="lp-actions">
          {!archived && !allDone && (today>=g.start || q) && <>
            {active && <button disabled={study.busy} className="secondary-button" onClick={()=>study.start(todayTask)}>
              {todayTask.status==="running"?"回到计时":todayTask.status==="paused"?"继续":"开始"}</button>}
            <button className="secondary-button" disabled={study.busy} onClick={()=>study.log(g)}>记录进度</button>
            {active && <button className="success-button" disabled={study.busy} onClick={()=>study.log(g,true)}>今日完成</button>}
          </>}
          {parent && !archived && !allDone && <button className="secondary-button" onClick={()=>setEditing(g)}><Pencil size={16}/>修改安排</button>}
          {parent && <button className="lp-subtle" disabled={study.busy} onClick={()=>toggle(g)}>{archived?"恢复":"归档"}</button>}
        </div>
        <details><summary>每日安排与进度 · {days.length} 天</summary>
          <Schedule days={days} goal={g} planner={p}/>
        </details>
      </article>;
    })}
    {editing && parent && ("title" in editing?<GoalEditor goal={editing} props={props} close={close} select={choose}/>:
      <CalendarEditor plan={editing} props={props} close={close} select={choose}/>)}
  </section>;
}
