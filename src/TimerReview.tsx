import { useEffect, useMemo, useRef, useState } from "react";
import { AlarmClockCheck, Check, History, Pencil, X } from "lucide-react";
import type { Task } from "./types";
import { localClock } from "./studyLogic";
import { correctRun, recordedRuns, type TimerIssue } from "./timerCare";
import "./timerReview.css";

type Props = {
  tasks: Task[];
  today: string;
  onFix: (task: Task, change: Partial<Task>) => Promise<void>;
};
type Run = ReturnType<typeof recordedRuns>[number];
const span = (run: TimerIssue) => localClock(run.start) + " 至 " + (run.midnight ? "24:00" : localClock(run.end));

export function TimerReview(props: Props) {
  const runs = useMemo(()=>recordedRuns(props.tasks,props.today).filter(r=>r.pending),[props.tasks,props.today]);
  const issue = runs[0];
  if (!issue) return null;
  return <section className="timer-review">
    <AlarmClockCheck size={22}/>
    <div><strong>有 {runs.length} 段计时待核对，暂未计入统计</strong>
      <p>{issue.date} · {issue.task.title} · {span(issue)}</p>
    </div>
    <div className="timer-review-actions">
      <RunEditor key={issue.key} {...props} run={issue} compact/>
    </div>
  </section>;
}

export function TimerHistory(props: Props) {
  const [day,setDay] = useState("");
  const [pending,setPending] = useState(false);
  const runs = useMemo(()=>recordedRuns(props.tasks,props.today),[props.tasks,props.today]);
  const flagged = runs.filter(r=>r.pending);
  const date = day || props.today;
  const rows = pending ? flagged : runs.filter(r=>r.date===date);
  return <details className="timer-history app-panel shadow-soft">
    <summary><History size={20}/>计时记录 <span>待核对 {flagged.length}</span></summary>
    <div className="timer-history-controls">
      <input className="input" type="date" aria-label="计时日期" max={props.today} value={date}
        onChange={e=>{setDay(e.target.value);setPending(false);}}/>
      <button className={pending?"primary-button":"secondary-button"} aria-pressed={pending}
        onClick={()=>setPending(!pending)}>全部待核对</button>
    </div>
    {!rows.length && <p className="py-4 text-center text-slate-500">{pending?"没有待核对记录":"当天没有已保存的计时"}</p>}
    {rows.map(run=><div className="timer-review" key={run.key} data-pending={run.pending}>
      <div><strong>{run.task.title} · {Math.floor((run.end-run.start)/60000)} 分钟</strong>
        <p>{run.date} · {span(run)} {run.pending?"· 待核对":run.task.segments?.[run.index]?.estimated?"· 估算":""}</p>
      </div>
      <div className="timer-review-actions"><RunEditor {...props} run={run}/></div>
    </div>)}
  </details>;
}

function RunEditor({tasks,run,onFix,compact}: Props & {run:Run;compact?:boolean}) {
  const {task,date} = run;
  const ref = useRef<HTMLDialogElement>(null);
  const [from,setFrom] = useState(localClock(run.start));
  const [to,setTo] = useState(localClock(run.end));
  const [saving,setSaving] = useState(false);
  const [failed,setFailed] = useState(false);
  const at = (value:string,original:number)=> value===localClock(original) ? original : Date.parse(date+"T"+value+":00");
  const start = at(from,run.start), end = at(to,run.end);
  const edited = start!==run.start || end!==run.end;
  const change = correctRun(tasks,run,start,end);
  const close = ()=>{ref.current?.close();setFailed(false);setFrom(localClock(run.start));setTo(localClock(run.end));};
  useEffect(()=>{
    const dialog = ref.current;
    return ()=>dialog?.close();
  },[]);
  async function save() {
    if (!change || saving) return;
    setSaving(true);
    try {
      await onFix(task,change);
      close();
    } catch { setFailed(true); }
    finally { setSaving(false); }
  }
  return <>
    <button aria-label={compact?"核对时间":(run.pending?"核对":"修改")+"计时："+task.title+" "+span(run)}
      onClick={()=>ref.current?.showModal()}><Pencil size={16}/>{compact?"核对时间":run.pending?"核对":"修改"}</button>
    <dialog ref={ref} aria-label="核对计时" onCancel={e=>{e.preventDefault();if(!saving)close();}}>
      <header><h2>核对计时</h2><button aria-label="关闭时间核对" disabled={saving} onClick={close}><X size={20}/></button></header>
      <p>{date} · {task.title}</p>
      <strong>原记录：{span(run)}</strong>
      <label>实际开始时间<input className="input" type="time" disabled={saving || compact} value={from}
        onChange={e=>{setFrom(e.target.value);setFailed(false);}}/></label>
      <label>实际结束时间{run.midnight && to==="00:00" && "（次日零点）"}
        <input className="input" type="time" value={to} disabled={saving}
          onChange={e=>{setTo(e.target.value);setFailed(false);}}/></label>
      <p aria-live="polite">{change ? "本段 "+Math.floor((end-start)/60000)+" 分钟 · 累计 "+change.actualMinutes+" 分钟"
        : "请检查起止时间，不能晚于现在或与其他计时重叠。"}</p>
      {failed && <p role="alert">还没保存成功，请检查最新记录。</p>}
      <footer>
        <button className="secondary-button" disabled={saving} onClick={close}>取消</button>
        <button className="primary-button" disabled={saving || !change || (!edited && !run.pending)} onClick={save}>
          <Check size={19}/>{saving?"正在保存":edited?"确认修正":"时间无误"}
        </button>
      </footer>
    </dialog>
  </>;
}
