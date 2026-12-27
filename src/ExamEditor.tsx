import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, Loader2, Trash2, X } from "lucide-react";
import { automaticName, examTypes, grades, readExam, semesters, unset, type examDraft } from "./examBook";
import type { ExamRecord, Subject } from "./types";
import "./examEditor.css";

type Draft = ReturnType<typeof examDraft>;
type Props = {
  draft: Draft;
  editing: boolean;
  subjects: Subject[];
  offline: boolean;
  onSave: (exam: ExamRecord) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
};

// Imported records can contain a value not in the current preset list.
const options = (choices: string[], current: string) =>
  [...new Set([...choices, current])].map(value => <option key={value}>{value}</option>);

export function ExamEditor({ draft: initial, editing, subjects, offline, onSave, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const score = useRef<HTMLInputElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);
  const heading = useId();
  const [draft, setDraft] = useState(initial);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = subjects.map(({ name, color }) => ({ name, color }));
  if (editing && !subjects.some(s => s.name === initial.subject)) {
    choices.push({ name: initial.subject, color: "#64748b" });
  }
  const missingSubject = !choices.some(s => s.name === draft.subject);
  const problem = offline ? "请联网并完成同步后再操作。"
    : initial.id !== draft.id ? "成绩已更新，请关闭后重新打开。"
    : !confirm && missingSubject ? "科目已变更，请重新选择。" : error;

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    if (window.matchMedia("(pointer:fine)").matches) score.current?.select();
    return () => node.close();
  }, []);

  useEffect(() => {
    if (confirm) cancelDelete.current?.focus();
  }, [confirm]);

  function change(field: keyof Omit<Draft, "rewardPoints" | "id">, value: string) {
    setDraft(prev => ({ ...prev, [field]: value }));
    setError("");
  }

  function dismiss() {
    if (lock.current) return;
    if (!confirm) return onClose();
    setError("");
    setConfirm(false);
    requestAnimationFrame(() => remove.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || offline || initial.id !== draft.id || (!confirm && missingSubject)) return;
    const result = confirm ? null : readExam(draft);
    if (result && "error" in result) {
      setError(result.error);
      const core = readExam({ ...draft, averageScore: "", classRank: "", gradeRank: "" });
      if ("exam" in core && more.current) {
        more.current.open = true;
        more.current.scrollIntoView({ block: "nearest" });
      } else if (!draft.score.trim()) score.current?.focus();
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (result) await onSave(result.exam);
      else if (editing) await onDelete();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作未完成，请检查网络后重试。");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="exam-editor" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <form onSubmit={submit} noValidate autoComplete="off" aria-busy={busy}>
      <header>
        <h2 id={heading}>{confirm ? "删除这条成绩？" : editing ? "修改成绩" : "记成绩"}</h2>
        <button className="ee-close" type="button" aria-label={confirm ? "返回修改" : "关闭成绩编辑"}
          disabled={busy} onClick={dismiss}><X size={21}/></button>
      </header>
      {confirm ? <div className="ee-confirm">
        <strong>{initial.subject} · {initial.examName}</strong>
        <p>{initial.examDate}　{initial.score} / {initial.totalScore} 分</p>
        <p>删除后无法恢复，确定要删除吗？</p>
      </div> : <fieldset className="ee-body" disabled={busy}>
        <div className="ee-subjects" role="group" aria-label="科目">
          {choices.map(({ name, color }) => <button key={name} type="button"
            aria-pressed={draft.subject === name} onClick={() => change("subject", name)}>
            <i style={{ backgroundColor: color }} aria-hidden/>{name}
          </button>)}
        </div>
        <div className="ee-scores">
          <label>得分
            <input ref={score} required className="input" inputMode="decimal" placeholder="填分数"
              value={draft.score} onChange={e => change("score", e.target.value)}/>
          </label>
          <span aria-hidden>/</span>
          <label>满分
            <input className="input" inputMode="decimal" required value={draft.totalScore}
              onChange={e => change("totalScore", e.target.value)}/>
          </label>
        </div>
        <div className="ee-pair">
          <label>考试日期
            <input type="date" className="input" required value={draft.examDate}
              onChange={e => change("examDate", e.target.value)}/>
          </label>
          <label>考试类型
            <select className="input" value={draft.examType} onChange={e => change("examType", e.target.value)}>
              {options(examTypes, draft.examType)}
            </select>
          </label>
        </div>
        <details ref={more} onToggle={e => {
          if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: "nearest" });
        }}>
          <summary>更多信息<small>选填</small><ChevronDown size={18} aria-hidden/></summary>
          <div className="ee-extra">
            <label>考试名称
              <input className="input" placeholder={"自动命名：" + automaticName(draft)} value={draft.examName}
                onChange={e => change("examName", e.target.value)}/>
            </label>
            <div className="ee-pair">
              <label>年级
                <select className="input" value={draft.grade} onChange={e => change("grade", e.target.value)}>
                  {options([unset, ...grades], draft.grade)}
                </select>
              </label>
              <label>学期
                <select className="input" value={draft.semester} onChange={e => change("semester", e.target.value)}>
                  {options([unset, ...semesters], draft.semester)}
                </select>
              </label>
            </div>
            <div className="ee-ranks">
              <label>平均分
                <input className="input" inputMode="decimal" value={draft.averageScore}
                  onChange={e => change("averageScore", e.target.value)}/>
              </label>
              <label>班级名次
                <input className="input" inputMode="numeric" value={draft.classRank}
                  onChange={e => change("classRank", e.target.value)}/>
              </label>
              <label>年级名次
                <input className="input" inputMode="numeric" value={draft.gradeRank}
                  onChange={e => change("gradeRank", e.target.value)}/>
              </label>
            </div>
          </div>
        </details>
      </fieldset>}
      <footer>
        {problem && <p role="alert">{problem}</p>}
        <div className="ee-actions">
          {confirm ? <button type="button" ref={cancelDelete} disabled={busy} className="secondary-button"
            onClick={dismiss}>取消</button>
            : editing && <button className="ee-remove" type="button" ref={remove}
              disabled={busy || offline} onClick={() => { setError(""); setConfirm(true); }}>
              <Trash2 size={17}/>删除成绩
            </button>}
          <button className={confirm ? "ee-danger" : "primary-button"} type="submit"
            disabled={busy || offline || initial.id !== draft.id || (!confirm && missingSubject)}>
            {busy ? <Loader2 className="animate-spin" size={19}/> : confirm ? <Trash2 size={18}/> : <Check size={20}/>}
            {confirm ? "确认删除" : editing ? "保存修改" : "保存成绩"}
          </button>
        </div>
      </footer>
    </form>
  </dialog>;
}
