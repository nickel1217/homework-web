import { useEffect, useMemo, useRef, useState } from "react";
import { AlarmClockCheck, X } from "lucide-react";
import type { Task } from "./types";
import { localClock } from "./studyLogic";
import { shortenTimer, timerIssues, type TimerIssue } from "./timerCare";
import "./timerReview.css";

type Props = {
  tasks: Task[];
  today: string;
  familyCode: string;
  onFix: (task: Task, change: Partial<Task>) => Promise<void>;
};

function readIgnored(storageKey: string) {
  try {
    const values = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (Array.isArray(values)) return values as string[];
  } catch { /* A blocked store should not block studying. */ }
  return [];
}

export function TimerReview({ tasks, today, familyCode, onFix }: Props) {
  const storageKey = "homework-web-reviewed-timers:" + familyCode;
  const [ignored, setIgnored] = useState(() => readIgnored(storageKey));
  const candidates = useMemo(() => timerIssues(tasks, today), [tasks, today]);
  const issue = candidates.find(item => !ignored.includes(item.key));
  if (!issue) return null;

  function ignore(key: string) {
    const list = [key, ...ignored].slice(0, 80);
    setIgnored(list);
    try { localStorage.setItem(storageKey, JSON.stringify(list)); } catch { /* Memory-only dismissal. */ }
  }
  return <TimerNotice key={issue.key} issue={issue} onFix={onFix} dismiss={() => ignore(issue.key)} />;
}

function TimerNotice({ issue, onFix, dismiss }: { issue: TimerIssue; onFix: Props["onFix"]; dismiss: () => void }) {
  const { date, task, start, end, midnight } = issue;
  const ref = useRef<HTMLDialogElement>(null);
  const [clock, setClock] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const change = shortenTimer(task, clock);
  const label = Number(date.slice(5, 7)) + " 月 " + Number(date.slice(-2)) + " 日";
  const interval = localClock(start) + " – " + (midnight ? "24:00" : localClock(end));
  const close = () => { ref.current?.close(); setClock(""); setFailed(false); };
  useEffect(() => {
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);

  async function save() {
    if (saving || !change) return;
    setSaving(true);
    setFailed(false);
    try {
      await onFix(task, change);
      close();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return <section className="timer-review">
    <AlarmClockCheck size={22}/>
    <div><strong>{midnight ? "忘记停表了吗？" : "这段计时有点长"}</strong>
      <p>{label} · {task.title} · {interval}</p>
    </div>
    <div className="timer-review-actions">
      <button onClick={dismiss}>没记错</button>
      <button onClick={() => ref.current?.showModal()}>核对时间</button>
    </div>
    <dialog ref={ref} aria-labelledby="timer-review-title" onCancel={e => { e.preventDefault(); if (!saving) close(); }}>
      <header><h2 id="timer-review-title">核对结束时间</h2>
        <button aria-label="关闭时间核对" disabled={saving} onClick={close}><X size={20}/></button>
      </header>
      <p>{label} · {task.title}</p>
      <strong>最后一段：{interval}</strong>
      <label>实际结束时间
        <input className="input" type="time" value={clock} disabled={saving}
          onChange={e => { setClock(e.target.value); setFailed(false); }}/>
      </label>
      <p aria-live="polite">{change ? "总用时：" + task.actualMinutes + " → " + change.actualMinutes + " 分钟"
        : "请填这一段内更早的结束时间，至少缩短 1 分钟。"}</p>
      <p>只缩短最后一段并标为估算，不改之前的时间、作业状态和已有积分。</p>
      {failed && <p role="alert">还没保存成功，请检查网络和最新记录。</p>}
      <footer>
        <button className="secondary-button" disabled={saving} onClick={close}>取消</button>
        <button className="primary-button" disabled={saving || !change} onClick={save}>{saving ? "保存中…" : "确认修正"}</button>
      </footer>
    </dialog>
  </section>;
}
