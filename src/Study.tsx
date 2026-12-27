import { useEffect, useState } from "react";
import { ArrowRight, Camera, Check, ChevronRight, CircleCheck, Clock3, Coffee, ListChecks, Play, Plus, RefreshCcw, Timer, Trash2, X } from "lucide-react";
import { Notebook, NotebookViewer, type NotebookBook } from "./Notebook";
import { PlanetScene } from "./PlanetScene";
import { remainingMinutes, finishLabel } from "./estimate";
import { completionPoints, elapsedSeconds, formatClock, savedTime } from "./taskLogic";
import { intervalError, localClock, localDay, midnightAfter, runningStart, studyMinutesOn, suggestSplit } from "./studyLogic";
import { isTotalSession } from "./studyData";
import { creditedTasks } from "./timerCare";
import { openingPlan } from "./taskSchedule";
import type { Subject, Task } from "./types";
import type { StudyController } from "./useStudyController";
import "./study.css";

import { goalFor, isLong } from "./longPlan";
import { QuotaInfo } from "./LongPlans";

type Base = { book:NotebookBook; study: StudyController; pending: Task[]; history: Task[] };

function useClock(delay: number) {
  const [, update] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => update(n => n + 1), delay);
    return () => window.clearInterval(timer);
  }, [delay]);
  return Date.now();
}

export function ChildHome({ book, study, goal, pending, tasks, history, name, subjects, onPhoto, onManual, onPlans }: Base & {
  goal: React.ReactNode;
  tasks: Task[]; subjects: Subject[]; name: string; onPhoto: () => void; onManual: () => void; onPlans: () => void;
}) {
  const now = useClock(15000);
  const [mode,setMode] = useState<"notebook"|"total"|"tasks">();
  const notebook = !study.running && (mode ? mode==="notebook" : book.ready);
  const preferTotal = notebook || (mode ? mode==="total" : !!study.total);
  const active = study.running;
  const combined = active ? isTotalSession(active) : preferTotal;
  const first = active ?? (combined ? study.total : pending[0]);
  const done = tasks.length - pending.length;
  const allDone = done > 0 && !pending.length && !first && !combined;
  const minutes = Math.max(0, remainingMinutes(creditedTasks(pending), history, now) - (combined && study.total ? Math.floor(elapsedSeconds(creditedTasks([study.total])[0], now) / 60) : 0));
  const studied = history.reduce((sum,t) => sum + studyMinutesOn(t, localDay(now), now), 0);
  const start = () => {
    if (active) study.open(active.id);
    else if (!combined && !first) onPhoto();
    else void study.start(first);
  };
  const label = active ? "回到计时" : first?.status === "paused" ? "继续学习" : combined ? "开始总计时" : pending.length ? "开始写作业" : "拍照加作业";
  return (
    <div className="kid-home">
      <section className="kid-hero">
        <div className="kid-message">
          <p>{name || "小朋友"}，{pending.length ? "还有 " + pending.length + " 项作业" : done ? "今天的作业都完成了！" : "今天想怎么开始？"}</p>
          <h2>{pending.length && minutes > 0 ? <>预计 <strong>{finishLabel(minutes, now)}</strong> 写完</> :
            pending.length ? "按自己的节奏来" : studied > 0 ? <>已学习 <strong>{studied}</strong> 分钟</> : done ? "休息一下吧！" : "拍一下，免抄写"}</h2>
          <div className="kid-caption">
            {pending.length ? <><Clock3 size={18} />{minutes ? "还需约 " + minutes + " 分钟" : "已到预计时间"} · 已完成 {done}/{tasks.length} 项</>
              : done ? "今天又积累了一点进步" : "也可以不录作业，直接记总时间"}
          </div>
        </div>
        <PlanetScene className="kid-planet" />
      </section>
      <section className="kid-control app-panel shadow-soft">
        {!active && <div className="study-modes" role="group" aria-label="计时模式">
          <button aria-pressed={!combined} onClick={() => setMode("tasks")}><ListChecks size={20} />连续学习</button>
          <button aria-pressed={notebook} onClick={()=>setMode("notebook")}><Camera size={19}/>作业本</button>
          <button aria-pressed={combined && !notebook} onClick={() => setMode("total")}><Timer size={20} />只记总时间</button>
        </div>}
        {notebook ? <Notebook book={book} disabled={study.busy} onStart={()=>void study.start()}/> : allDone ? <div className="kid-start">
          <div><h3>今天的 {done} 项作业都打勾啦！</h3><span>可以收拾书包，享受自己的时间了。</span></div>
          <CircleCheck className="text-green-600" size={44} aria-hidden />
        </div> : <div className="kid-start">
          <div>
            <p>{active ? "正在学习" : first?.status === "paused" ? "上次暂停" : combined ? "只记总时间" : pending.length ? "先做这一项" : "作业本准备好了吗？"}</p>
            <h3>{first?.title ?? (combined ? "写完一起打勾" : "拍照或粘贴作业")}</h3>
            {first && isLong(first) && <p>{first.description}</p>}
            {active ? <StudyClock task={active} /> : <span>{combined ? "不分科目，休息时点暂停" : pending.length ? "做完点一下，接着做下一项" : "自动分科，检查后一次添加"}</span>}
          </div>
          <button className="primary-button" onClick={start} disabled={study.busy}>
            {label === "拍照加作业" ? <Camera /> : <Play size={20} fill="currentColor" />}{label}
          </button>
        </div>}
        <div className="kid-shortcuts">
          <button onClick={onPhoto}><Camera size={18} />拍照录入</button>
          <button onClick={onManual}><Plus size={19} />手动添加</button>
          <button disabled={study.busy} onClick={() => {
            if (active) study.open(active.id);
            study.setSheetOpen(true);
          }}><RefreshCcw size={16} />补记时间</button>
        </div>
      </section>
      {goal}
      {tasks.length > 0 && <section className="kid-list app-panel shadow-soft">
        <div className="home-heading">
          <h2>今日作业</h2>
          <button onClick={onPlans}>全部计划<ChevronRight size={17} /></button>
        </div>
        {[...pending, ...tasks.filter(t => t.status === "completed")].map(t => (
          <div key={t.id} className="today-line">
            <span className="today-subject" style={{ "--subject": subjects.find(s => s.name === t.category)?.color ?? "var(--theme-primary)" } as React.CSSProperties}>{t.category}</span>
            <div><h3>{t.title}</h3><p>{isLong(t) && t.description+" · "}{t.status === "completed" ? "已完成" : t.status === "running" ? "进行中" : "计划 " + openingPlan(creditedTasks([t])[0],localDay(now)) + " 分钟"}</p>
              {isLong(t) && <QuotaInfo planner={study.planner} task={t}/>}</div>
            {t.status === "completed" ? <CircleCheck className="text-green-600" /> : !combined &&
              <button className="secondary-button" disabled={study.busy} onClick={() => void study.start(t)}>
                {t.status === "running" ? "查看" : t.status === "paused" ? "继续" : "先做这个"}
              </button>}
          </div>
        ))}
      </section>}
    </div>
  );
}

function StudyClock({task, large = false}: {task:Task; large?:boolean}) {
  const now = useClock(1000);
  const [verified] = creditedTasks([task]);
  const seconds = elapsedSeconds(verified, now);
  const left = Math.max(0, Math.ceil((task.plannedMinutes ?? 0) - seconds / 60));
  return <div className={large ? "study-clock" : "inline-clock"}>
    <span role="timer">{formatClock(seconds)}</span>
    {large && verified!==task && <p>待核对时长未计入</p>}
    {large && <p>{task.status === "paused" ? "休息中 · 已暂停计时" : task.plannedMinutes ?
      left ? "预计还需 " + left + " 分钟" : "已到预计时间，慢慢来" : "只记学习总时间"}</p>}
  </div>;
}

export function TotalHistory({tasks,date,study,onRemove}: {
  tasks:Task[]; date:string; study:StudyController; onRemove?:(t:Task)=>void
}) {
  const sessions = tasks.filter(t=> isTotalSession(t) && t.startDate === date);
  if (!sessions.length) return null;
  return <section className="total-list app-panel shadow-soft">
    {sessions.map(t => {
      const related = tasks.filter(item=>item.totalSessionId === t.id);
      const from = t.segments?.[0]?.start ?? t.startTime;
      const to = t.endTime ?? t.segments?.at(-1)?.end;
      return <div className="today-line" key={t.id}>
        <Timer size={23} />
        <div>
          <h3>总计时 · {studyMinutesOn(creditedTasks([t])[0],date)} 分钟{t.estimated && "（估算）"}</h3>
          <p>{from && localClock(Date.parse(from))} – {t.status === "running" ? "进行中" : to && localClock(Date.parse(to))}
            {related.length > 0 && " · " + related.map(item=>item.title).join("、")}</p>
        </div>
        {t.status !== "completed" ? <button className="secondary-button" onClick={()=>study.open(t.id)}>查看</button>
          : onRemove && !related.length && <button aria-label="删除总计时" className="icon-button" onClick={()=>onRemove(t)}><Trash2 size={18}/></button>}
      </div>;
    })}
  </section>;
}

export function StudyDialog(props: Base) {
  const {study} = props;
  if (!study.focus && !study.sheetOpen) return null;
  return <StudyPanel key={study.focus?.id ?? "new"} {...props} />;
}

function StudyPanel({book,study,pending,history}:Base) {
  const {focus:task, busy, reminder} = study;
  const total = !!task && isTotalSession(task);
  const [choosing, setChoosing] = useState(false);
  const [editTime, setEditTime] = useState(study.sheetOpen);
  const next = pending.filter(t => t.id !== task?.id);
  const [nextId, setNextId] = useState("");
  const upcoming = next.find(t=>t.id===nextId) ?? next[0];
  const pause = task?.status === "paused";
  const goal=task && goalFor(study.planner,task);
  const autoNext = !!task && !goal && !total && !pause && task.status === "running" && pending.some(t=>t.id===task.id) && !!upcoming;
  const points = task ? completionPoints(task,localDay(Date.now())) : 0;
  const close = study.close;
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy && !study.progress) close(); };
    window.addEventListener("keydown",onEscape);
    return () => window.removeEventListener("keydown",onEscape);
  }, [busy,close,study.progress]);
  const record = () => { study.dismiss(); setEditTime(true); study.setSheetOpen(true); };
  const back = () => { if (!task) close(); else {study.setSheetOpen(false); setChoosing(false);} };
  return <div className="study-modal">
    <section className="focus-card shadow-soft" role="dialog" aria-modal="true" aria-label="学习计时">
      <button autoFocus className="focus-close" aria-label="收起专注窗口" onClick={close} disabled={busy}><X size={19}/>收起</button>
      {study.sheetOpen ? <RecordSheet book={book} study={study} pending={pending.filter(t=>!isLong(t))} history={history} back={back} editTime={editTime}/> :
        choosing ? <>
          <h2>想先做哪一项？</h2>
          <div className="switch-list">
            {next.map(t=><button key={t.id} disabled={busy} onClick={()=>void study.start(t,undefined,true)}>{t.title}<ArrowRight size={18}/></button>)}
          </div>
          <button className="secondary-button" onClick={back}>返回</button>
        </> : task && <>
          <p>{total ? "只记总时间" : task.category}{!!points && " · 完成 " + (points > 0 ? "+" : "") + points + " 积分"}</p>
          <h2>{task.title}</h2>
          {goal && <QuotaInfo planner={study.planner} task={task}/>}
          {task.description && <div className="mt-2 whitespace-pre-wrap text-slate-600">{task.description}</div>}
          {reminder && <div className="gentle-check" role="alert">
            <strong>{total ? "今天写得怎么样了？" : "这项作业已经写完了吗？"}</strong>
            {task.remindAt && <p>未回应将在 {localClock(Math.min(midnightAfter(runningStart(task)),Date.parse(task.remindAt)+600000))} 自动暂停</p>}
            <div><button disabled={busy} onClick={study.stillStudying}>还在写</button><button onClick={record}>早就写完了</button></div>
          </div>}
          {total && book.ready && <NotebookViewer book={book}/>}
          <StudyClock large task={task}/>
          {autoNext && <label className="next-pick">下一项
            <select value={upcoming.id} onChange={e=>setNextId(e.target.value)} aria-label="选择下一项">
              {next.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </label>}
          <div className="study-main-actions">
            {task.status === "running" ? <button className="secondary-button" disabled={busy} onClick={()=>study.pause(task)}><Coffee size={20}/>休息</button>
              : <button className="primary-button" disabled={busy} onClick={()=>study.start(task)}><Play size={18}/>{pause?"继续":"开始"}</button>}
            {total ? <button className="primary-button" disabled={busy} onClick={() => {
              study.dismiss(); setEditTime(false); study.setSheetOpen(true);
            }}><Check size={20}/>结束学习</button>
              : <button className="success-button" disabled={busy} onClick={()=>study.complete(task,autoNext ? upcoming : undefined)}>
                <Check size={20}/>{goal?"今日完成":autoNext?"完成，下一项":"完成"}
              </button>}
          </div>
          <div className="kid-shortcuts">
            {goal && <button disabled={busy} onClick={()=>study.log(goal)}>记录进度</button>}
            {!total && next.length > 0 && <button disabled={busy} onClick={()=>{study.dismiss();setChoosing(true);}}>换一个</button>}
            {!pause && <button disabled={busy} onClick={record}>{total ? "调整时间" : "补记时间"}</button>}
            {autoNext && <button disabled={busy} onClick={()=>study.complete(task)}>完成后停下</button>}
          </div>
        </>}
    </section>
  </div>;
}

function RecordSheet({study,pending,history,back,editTime}: Base & {back:()=>void;editTime:boolean}) {
  const { focus:current, busy } = study;
  const [opened] = useState(Date.now);
  const live = current?.status === "running";
  const paused = current?.status === "paused";
  const [combined, setCombined] = useState(current ? isTotalSession(current) : pending.length === 0);
  const primary = current && !isTotalSession(current) ? current : undefined;
  const choices = primary ? [primary, ...pending.filter(t=>!isLong(primary) && t.id!==primary.id)] : pending;
  const [ids,setIds] = useState<string[]>(primary ? [primary.id] : !combined && pending.length ? [pending[0].id] : []);
  const selected = ids.map(id=>choices.find(t=>t.id===id)).filter((t):t is Task=>!!t);
  const from = live ? runningStart(current) : opened - 15 * 60000;
  const [start,setStart] = useState(from);
  const [end,setEnd] = useState(opened);
  const [custom,setCustom] = useState<number[]>();
  const [timeEdit, setTimeEdit] = useState(!combined || !current || editTime);
  const duration = Math.max(0,Math.floor((end - start) / 60000));
  const allocation = custom ?? suggestSplit(selected, duration);
  const split = !combined && selected.length > 1;
  const minutes = Math.floor(((current ? savedTime(creditedTasks([current])[0]).milliseconds : 0) + (paused ? 0 : Math.max(0, end-start))) / 60000);
  const missing = !combined && selected.length === 0;
  const error = paused ? "" : intervalError(history,start,end,Date.now(),current?.id);
  const changed = !live || from!==start || end!==opened;
  const setClock = (value:string, first:boolean) => {
    const at = Date.parse(localDay(opened) + "T" + value + ":00");
    if (!Number.isFinite(at)) return;
    if (first) setStart(at); else setEnd(at);
    setCustom(undefined);
  };
  const invalidSum = split && (allocation.length !== selected.length || allocation.some(n=>n<1 || !Number.isInteger(n))
    || allocation.reduce((a,b)=>a+b,0) !== duration);
  const save = () => {
    if (localDay(Date.now()) !== localDay(opened)) return back();
    if (current && isLong(current)) {
      const goal=goalFor(study.planner,current);
      if (goal && !paused) void study.recordLongTime(current,start,end)?.then(ok=>{if (ok) {study.setSheetOpen(false); study.log(goal,true);}});
      else if (goal) study.log(goal,true);
      return;
    }
    void study.record({start,end,current: live || paused ? current : undefined,total:combined,selected,allocation:split?allocation:undefined,estimated: !paused && changed});
  };

  return <div className="record-sheet">
    <h2>{combined && current ? "结束学习" : "补记时间"}</h2>
    {!current && pending.length>0 && <div className="study-modes">
      <button aria-pressed={!combined} onClick={()=>{setCombined(false); setIds([pending[0].id]);setCustom(undefined);}}>分给作业</button>
      <button aria-pressed={combined} onClick={()=>{setCombined(true);setIds([]);}}>只记总时间</button>
    </div>}
    {combined && current && <p className="total-recap">已学 <strong>{minutes}</strong> 分钟
      {!paused && <button onClick={()=>setTimeEdit(!timeEdit)}>调整时间</button>}</p>}
    {timeEdit && !paused && <>
      <div className="time-pair">
        <label>开始时间<input type="time" value={localClock(start)} onChange={e=>setClock(e.target.value,true)}/></label>
        <label>结束时间<input type="time" value={localClock(end)} onChange={e=>setClock(e.target.value,false)}/></label>
      </div>
      <div className="quick-times">
        <span>{live ? "已写完" : "开始于"}</span>
        {[5,10,15].map(m=><button key={m} onClick={()=>{
          if(live) setEnd(opened-m*60000); else setStart(opened-m*60000);
          setCustom(undefined);
        }}>{m} 分钟前</button>)}
      </div>
      {error && <p className="record-error" role="alert">{error}</p>}
      {!combined && !error && <p className="record-note">本段共 {duration} 分钟 · 补录会标为估算</p>}
    </>}
    {!!choices.length && !(current && isLong(current)) && <>
      <h3>{combined ? "哪些做完了？（可不选）" : "这段时间完成了哪些作业？"}</h3>
      <div className="record-options">
        {choices.map(t=>{
          const i=ids.indexOf(t.id);
          return <div className="record-line" key={t.id}>
            <label><input type="checkbox" checked={i!==-1} disabled={t.id===primary?.id} onChange={()=>{
              setIds(i===-1?[...ids,t.id]:ids.filter(id=>id!==t.id));setCustom(undefined);
            }}/>{t.title}</label>
            {split && i!==-1 && <label><input type="number" min="1" aria-label={t.title + "分配分钟"} value={allocation[i] ?? 0}
              onChange={e=>{
                const next=selected.map((_,j)=>allocation[j]??0);
                next[i]=Number(e.target.value);setCustom(next);
              }}/>分</label>}
          </div>;
        })}
      </div>
    </>}
    {invalidSum && <p className="record-error">每项至少 1 分钟，合计应为 {duration} 分钟。</p>}
    {combined && <p className="record-note">只计入「未分科」，不分摊给每一项。</p>}
    <div className="study-main-actions">
      <button className="secondary-button" disabled={busy} onClick={back}>返回</button>
      <button className="primary-button" disabled={busy || !!error || invalidSum || missing} onClick={save}>
        {busy ? "正在保存…" : combined ? "保存总时间" : current && isLong(current) ? "保存用时并核对进度" : "确认完成"}
      </button>
    </div>
    {!live && !paused && (combined || selected.length===1) && (
      <button className="back-start" disabled={busy || !!error} onClick={()=>study.start(combined ? undefined : selected[0],start)}>
        还在写，从 {localClock(start)} 开始计时
      </button>
    )}
    {live && <button className="back-start" disabled={busy || !!error} onClick={async()=>{
      if (await study.pause(current,end,true,start)) back();
    }}>从 {localClock(end)} 开始休息</button>}
  </div>;
}
