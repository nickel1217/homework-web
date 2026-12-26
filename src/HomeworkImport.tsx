import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Clock3, ImagePlus, ListChecks, Plus, ScanText, Trash2 } from "lucide-react";
import { explicitMinutes, historicalMinutes, predictMinutes } from "./estimate";
import { DEFAULT_OCR_PROXY_URL, parseHomeworkText, recognizeHomeworkWithBaidu, type OcrDraftTask } from "./ocr";
import type { AppSettings, Subject, Task } from "./types";
import "./homeworkImport.css";

type ImportProps = {
  date: string;
  subjects: Subject[];
  history: Task[];
  config: AppSettings["baiduOcr"];
  onSave: (drafts: Array<OcrDraftTask & { id: string }>) => Promise<void>;
  onClose: () => void;
};

type Row = { id: string; draft: OcrDraftTask; minutes?: string };

function keyFor(draft: OcrDraftTask) {
  return [draft.category, draft.title].map((part) =>
    part.normalize("NFKC").toLowerCase().replace(/\s/g, "").replace(/[。.!！]+$/, "")
  ).join("\n");
}

function isPlannedOn(task: Task, date: string) {
  if (task.id.startsWith("session:")) return false;
  if (task.startDate === date) return true;
  if (task.repeatType !== "none" || task.startDate > date || !task.endDate || task.endDate < date) return false;
  if (task.status !== "completed") return true;
  return Boolean(task.endTime && new Date(task.endTime) >= new Date(date + "T00:00:00"));
}

export function HomeworkImport({ date, subjects, history, config, onSave, onClose }: ImportProps) {
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const names = subjects.map((subject) => subject.name);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  const preview = useMemo(() => {
    const existing = new Set(history.filter((task) => isPlannedOn(task, date)).map(keyFor));
    const seen = new Set<string>();
    return rows.map(({ id, draft, minutes }) => {
      const key = keyFor(draft);
      const warning = !draft.title.trim() ? "" : existing.has(key) ? "当天已有这项作业" : seen.has(key) ? "与上面的作业重复" : "";
      seen.add(key);
      const explicit = explicitMinutes(draft.title);
      const historical = explicit ? undefined : historicalMinutes(draft, history);
      const estimate = explicit ?? historical ?? predictMinutes(draft, []);
      const value = minutes ?? String(estimate);
      const planned = Number(value);
      const valid = Number.isInteger(planned) && planned >= 1 && planned <= 1440;
      const source = explicit ? "原文" : historical ? "历史预测" : "建议";
      return { id, draft, warning, value, valid, planned, estimate, source };
    });
  }, [rows, history, date]);
  const total = preview.reduce((sum, row) => sum + (row.valid ? row.planned : 0), 0);
  const duplicates = preview.filter((row) => row.warning).length;
  const incomplete = preview.some((row) => !row.draft.title.trim() || !row.valid);
  const busy = reading || saving;
  const canSave = preview.length > 0 && !busy && !text.trim() && !incomplete && (!duplicates || allowDuplicates);

  function append(drafts: OcrDraftTask[]) {
    // A retry must use the same row IDs even if a successful response was lost.
    const extra = drafts.map((draft) => ({ id: crypto.randomUUID(), draft }));
    setRows((items) => [...items, ...extra]);
    setAllowDuplicates(false);
    setSaveError("");
    setError("");
    setStatus(`新增 ${extra.length} 项草稿，请在下方核对。`);
  }

  function edit(id: string, changes: Partial<OcrDraftTask>) {
    setRows((items) => items.map((row) => row.id === id ? { ...row, draft: { ...row.draft, ...changes } } : row));
    setAllowDuplicates(false);
  }

  function remove(id: string) {
    setRows((items) => items.filter((row) => row.id !== id));
    setStatus("");
    setAllowDuplicates(false);
    setSaveError("");
  }

  function splitText() {
    const drafts = parseHomeworkText(text, names);
    if (!drafts.length) {
      setStatus("");
      setError("没找到作业内容，请在科目后写上要做的事。");
      return;
    }
    append(drafts);
    setText("");
  }

  async function readImage(image?: File) {
    if (!image || busy || request.current) return;
    setStatus("");
    if (image.type && !image.type.startsWith("image/")) {
      setError("请选择一张作业照片。");
      return;
    }
    setError("");
    setReading(true);
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 45000);
    try {
      const proxyUrl = (config?.mode === "proxy" && config.proxyUrl?.trim()) || DEFAULT_OCR_PROXY_URL;
      const drafts = await recognizeHomeworkWithBaidu(image, { mode: "proxy", proxyUrl }, names, controller.signal);
      if (request.current !== controller) return;
      if (!drafts.length) setError("没看清作业，请靠近一些重新拍照，或粘贴文字。");
      else append(drafts);
    } catch {
      if (request.current === controller) {
        setError(controller.signal.aborted ? "识别超时，请重试或直接粘贴文字。" : "照片识别失败，请检查网络后重试，也可以粘贴文字。");
      }
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setReading(false);
      }
    }
  }

  function chooseImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    void readImage(file);
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);
    setSaveError("");
    try {
      await onSave(preview.map(({ id, draft, planned }) => ({
        ...draft, id, title: draft.title.trim(), plannedMinutes: planned,
      })));
    } catch {
      setSaveError("添加失败，草稿已保留。请检查网络后重试。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="homework-import">
      <div className="app-panel import-panel">
        <header className="import-heading">
          <h2>录入作业</h2>
          <time dateTime={date}>{date}</time>
          <button disabled={saving} onClick={onClose}>取消</button>
        </header>
        <div className="import-sources">
          <div className="import-photos">
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chooseImage} />
            <input ref={album} type="file" accept="image/*" hidden onChange={chooseImage} />
            <button className="primary-button" disabled={busy} onClick={() => camera.current?.click()}>
              <Camera size={23} /> 拍照识别
            </button>
            <button className="secondary-button" disabled={busy} onClick={() => album.current?.click()}>
              <ImagePlus size={22} /> 从相册选择
            </button>
            <p>照片会发给百度识别，请只拍作业内容。</p>
          </div>
          <div className="import-text">
            <textarea className="input" aria-label="粘贴作业文字或截图" rows={3}
              placeholder={"在这里粘贴文字或截图，例如：\n语文：背诵古诗；阅读 20 分钟\n数学：完成练习册第 8 页"}
              value={text} disabled={saving} onChange={(event) => setText(event.target.value)}
              onPaste={(event) => {
                const file = Array.from(event.clipboardData.files).find((item) => item.type.startsWith("image/"));
                if (file) {
                  event.preventDefault();
                  void readImage(file);
                }
              }} />
            <button className="secondary-button" disabled={busy || !text.trim()} onClick={splitText}>
              <ScanText size={20} /> 拆分文字
            </button>
          </div>
        </div>
        <div role="status" className="import-message">{reading ? "正在识别照片，请稍等…" : status}</div>
        {error && <p className="import-warning" role="alert">{error}</p>}
      </div>

      <div className="app-panel import-panel">
        <header className="import-heading">
          <h3><ListChecks size={22} />核对作业{rows.length > 0 && ` · ${rows.length} 项`}</h3>
          <button disabled={busy} onClick={() => append([{ title: "", category: names[0] || "其他", assignmentType: "课堂作业" }])}>
            <Plus size={18} />补一项
          </button>
        </header>
        {!rows.length && <p className="import-empty">识别后可以逐项修改，确认后才会加入计划。</p>}
        <fieldset disabled={saving}>
          {preview.map(({ id, draft, warning, value, valid, estimate, source }, index) => (
            <div key={id} className="import-row">
              <div className="import-fields">
                <span className="import-index">{index + 1}</span>
                <input className="input import-name" aria-label={`第 ${index + 1} 项作业名称`} placeholder="填写作业名称"
                  value={draft.title} onChange={(event) => edit(id, { title: event.target.value })} />
                <select className="input import-subject" aria-label={`第 ${index + 1} 项科目`} value={draft.category}
                  onChange={(event) => edit(id, { category: event.target.value })}>
                  {!names.includes(draft.category) && <option>{draft.category}</option>}
                  {names.map((name) => <option key={name}>{name}</option>)}
                </select>
                <select className="input import-type" aria-label={`第 ${index + 1} 项作业类型`} value={draft.assignmentType ?? "课堂作业"}
                  onChange={(event) => edit(id, { assignmentType: event.target.value as Task["assignmentType"] })}>
                  <option>课堂作业</option>
                  <option>课外作业</option>
                </select>
                <label className="input import-duration">
                  <input type="number" inputMode="numeric" min={1} max={1440} aria-invalid={!valid}
                    aria-label={`第 ${index + 1} 项预计分钟数`} value={value}
                    onChange={(event) => {
                      const minutes = event.target.value;
                      setRows((items) => items.map((row) => row.id === id ? { ...row, minutes } : row));
                    }} />
                  分钟
                </label>
                <button className="import-remove" aria-label={`移除第 ${index + 1} 项作业`} onClick={() => remove(id)}>
                  <Trash2 size={19} />
                </button>
              </div>
              <div className="import-hints">
                {warning && <strong>{warning}</strong>}
                {!valid && <strong>请填 1 至 1440 的整数</strong>}
                <span>{source} {estimate} 分钟</span>
              </div>
            </div>
          ))}
        </fieldset>
        {duplicates > 0 && (
          <label className="import-warning">
            <input type="checkbox" disabled={saving} checked={allowDuplicates} onChange={(event) => setAllowDuplicates(event.target.checked)} />
            确认保留 {duplicates} 项可能重复的作业
          </label>
        )}
        {rows.length > 0 && (
          <>
            {text.trim() && <p className="import-warning">上方还有文字没拆分，请先拆分或清空。</p>}
            {incomplete && <p className="import-warning">请填好每项作业的名称和预计用时。</p>}
            {saveError && <p className="import-warning" role="alert">{saveError}</p>}
            <footer className="import-footer">
              <span><Clock3 size={19} />预计共 {total} 分钟</span>
              <button className="primary-button" disabled={!canSave} onClick={save}>
                <Check size={19} />{saving ? "添加中…" : "全部添加"}
              </button>
            </footer>
          </>
        )}
      </div>
    </section>
  );
}
