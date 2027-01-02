import { useEffect, useId, useRef, useState } from "react";
import { Cloud, Download, GitMerge, MonitorSmartphone, ShieldCheck, X } from "lucide-react";
import type { SyncChoice, SyncConflict } from "./offline";
import { localDay, savedRanges } from "./studyLogic";
import { getTaskElapsedMinutes, savedTime } from "./taskLogic";
import { creditedTasks, recordedRuns } from "./timerCare";
import type { Task } from "./types";
import "./syncReview.css";

type Props = {
  items: SyncConflict[];
  busy: boolean;
  onResolve: (item: SyncConflict, choice: SyncChoice) => Promise<string | undefined>;
  onClose: () => void;
  onDownload: () => void;
};

const status = {pending:"未开始", running:"进行中", paused:"已暂停", completed:"已完成", expired:"已过期"};
const labels = {local:"保留本机", cloud:"采用云端", merge:"合并计时"};
const clock = (ms:number) => new Date(ms).toTimeString().slice(0,8);
const stamp = (value:string) => localDay(Date.parse(value))+" "+clock(Date.parse(value));
const minutes = (task:Task, now:number) => getTaskElapsedMinutes(creditedTasks([task])[0],now);
const repeat = (t:Task) => t.repeatType==="weekly"
  ? "每周"+(t.repeatDays ?? []).map(i=>"一二三四五六日"[i]).join("、")
  : t.repeatType==="daily" ? "每天" : "不重复";
const points = (t:Task) => t.autoComplete
  ? "完成 "+t.rewardPoints+" 分 · 逾期 "+t.overduePoints+" 分 · 未完成扣 "+t.penaltyPoints+" 分"
  : "不计分";

function Version({task, other, now}: {task:Task; other?:Task; now:number}) {
  const ranges = savedRanges(task);
  const runs = recordedRuns([task],localDay(now));
  const comparison = other && new Set(savedRanges(other).map(s=>Date.parse(s.start)+":"+Date.parse(s.end)));
  const legacy = task.segments ? savedTime(task).legacyMinutes : 0;
  return <>
    <div className="sync-total">
      <span>累计已学</span>
      <strong>{minutes(task,now)}</strong> 分钟
      <b>{status[task.status]}</b>
    </div>
    {other && task.title!==other.title && <strong>{task.title}</strong>}
    <p>{task.category} · {task.assignmentType ?? "课外作业"}{task.plannedMinutes!=null && " · 计划 "+task.plannedMinutes+" 分钟"}</p>
    <p>{task.startDate}{task.endDate && task.endDate!==task.startDate && " 至 "+task.endDate}</p>
    {other && repeat(task)!==repeat(other) && <p>{repeat(task)}</p>}
    {other && points(task)!==points(other) && <p>{points(task)}</p>}
    {other && task.description!==other.description && <p>备注：{task.description || "无"}</p>}
    {task.status==="completed" && task.endTime && <p>完成于 {stamp(task.endTime)}</p>}
    {task.status==="running" && task.startTime && <p>开始于 {stamp(task.startTime)}</p>}
    {task.totalSessionId && <p>已记入总时间</p>}
    {legacy>0 && <p>含 {legacy} 分钟无起止时间的记录</p>}
    {runs.length ? <ul className="sync-runs" aria-label="计时明细">
      {runs.map(run=>{
        const segment=ranges[run.index];
        const unique=comparison && !comparison.has(run.start+":"+run.end);
        return <li key={run.key}>
          <span>{run.date}{unique && <b>仅此版本</b>}</span>
          <span>{clock(run.start)} – {run.midnight ? "24:00:00" : clock(run.end)}</span>
          {run.pending ? <em>待核对，未计入</em> : segment.review==="confirmed" ? "已核对" : segment.estimated ? "估算" : null}
        </li>;
      })}
    </ul> : !task.totalSessionId && <p className="sync-no-runs">没有已保存的计时段</p>}
  </>;
}

function consequence(item:SyncConflict, choice:SyncChoice) {
  if (choice==="merge") return "保留云端计划，将合并后的计时同步到云端。";
  if (choice==="local") return "将用本机版本替换这份作业的云端记录。";
  if (item.plan) return "将放弃本机长期计划的 "+item.opIds.length+" 项操作，保留云端计划。";
  return "将放弃这份作业的 "+item.opIds.length+" 项本机操作。"+(!item.cloud ? "本机也将不再显示此作业。" : "");
}

export function SyncReview({items, busy, onResolve, onClose, onDownload}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const preview=useRef<HTMLDetailsElement>(null);
  const heading=useId();
  const [key,setKey]=useState(items[0]?.key);
  const [decision,setDecision]=useState<{version:string; choice:SyncChoice}>();
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const item=items.find(i=>i.key===key) ?? items[0];
  // A refresh can replace either version while the parent is comparing them.
  // Never carry an earlier confirmation over to a changed pair.
  const version=JSON.stringify(item);
  const choice=decision && decision.version===version ? decision.choice : undefined;
  const open=!!item;
  useEffect(()=>{
    const node=dialog.current;
    if (!node) return;
    node.showModal();
    return ()=>node.close();
  },[open]);
  useEffect(()=>{
    setDecision(undefined);
    setError("");
  },[item?.key]);
  useEffect(()=>{
    if (choice==="merge" && preview.current) {
      preview.current.open=true;
      preview.current.scrollIntoView({block:"start"});
    }
  },[choice]);

  async function confirm() {
    if (busy || saving || !choice) return;
    setSaving(true);
    setError("");
    try {
      setError(await onResolve(item,choice) ?? "");
    } catch {
      setError("暂时无法确认结果，请重新同步后核对。");
    } finally {
      setSaving(false);
      setDecision(undefined);
    }
  }

  if (!item) return null;
  const {local,cloud,merged,plan,localBlocked,mergeBlocked}=item;
  const now=Date.now();
  const difference=local && cloud ? minutes(local,now)-minutes(cloud,now) : 0;
  const options:SyncChoice[]=plan ? ["cloud"] : merged ? ["local","cloud","merge"] : ["local","cloud"];
  return <dialog ref={dialog} className="sync-review" aria-labelledby={heading}
    onCancel={event=>{event.preventDefault();if (!saving) onClose();}}>
    <header>
      <h2 id={heading}>核对同步记录</h2>
      {items.length>1 && <span>{items.length} 项待核对</span>}
      <button disabled={saving} onClick={onClose} aria-label="关闭核对窗口"><X size={22}/></button>
    </header>
    <div className="sync-scroll" key={item.key}>
      {items.length>1 && <select className="input" value={item.key} aria-label="切换待核对记录"
        disabled={saving} onChange={event=>setKey(event.target.value)}>
        {items.map((entry,i)=><option value={entry.key} key={entry.key}>{i+1}. {entry.title}</option>)}
      </select>}
      <div className="sync-task-heading">
        <h3>{item.title}</h3>
        {!!difference && <span>本机比云端{difference>0?"多":"少"} {Math.abs(difference)} 分钟</span>}
      </div>
      {plan ? <p>{localBlocked || "长期计划已在其他设备上更改，不能直接覆盖或合并。请先下载本机副本，方便稍后重新填写。"}</p>
        : <>
          <div className="sync-versions">
            <section data-selected={choice==="local"}>
              <h4><MonitorSmartphone size={18}/>本机</h4>
              {local ? <Version task={local} other={cloud} now={now}/> : <p>本机暂无记录</p>}
            </section>
            <section data-selected={choice==="cloud"}>
              <h4><Cloud size={19}/>云端</h4>
              {cloud ? <Version task={cloud} other={local} now={now}/> : <p>云端已无此作业</p>}
            </section>
          </div>
          {merged && <details className="sync-preview" data-selected={choice==="merge"} ref={preview}>
            <summary><GitMerge size={17}/>合并预览 · {status[merged.status]} · {minutes(merged,now)} 分钟</summary>
            <p>保留云端计划，相同的计时段只算一次。</p>
            <Version task={merged} now={now}/>
          </details>}
          {localBlocked && <p className="sync-reason">{localBlocked}</p>}
          {!merged && cloud && !localBlocked && <p className="sync-reason">{mergeBlocked || "为避免重复计时或覆盖已修改的记录，这两份记录不能合并。请核对后选择一份。"}</p>}
        </>}
      <div className="sync-backup">
        <p><ShieldCheck size={18}/>处理前自动备份到本机，可在设置中下载。</p>
        <button onClick={onDownload} disabled={saving}><Download size={16}/>下载本机副本</button>
      </div>
    </div>
    <footer>
      <fieldset disabled={saving || busy} className="sync-options">
        <legend className="sr-only">选择处理方式</legend>
        {options.map(value=><label key={value}>
          <input type="radio" name={heading} value={value} checked={choice===value}
            disabled={value==="local" && (!!localBlocked || !local)}
            onChange={()=>{setDecision({version,choice:value});setError("");}}/>
          {labels[value]}
        </label>)}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {!saving && decision && !choice && <p role="alert">记录有更新，请重新核对并选择。</p>}
      <div className="sync-confirm">
        <p aria-live="polite">{choice ? consequence(item,choice) : "请选择要保留的记录。"}</p>
        <button className="primary-button" onClick={confirm} disabled={busy || saving || !choice}>
          {saving ? "处理中…" : "确认"+(choice ? labels[choice] : "处理")}
        </button>
      </div>
    </footer>
  </dialog>;
}
