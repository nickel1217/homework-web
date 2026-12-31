import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Clock3, ImagePlus, ListChecks, Loader2, Plus, ScanText, Trash2 } from "lucide-react";
import { explicitMinutes, historicalMinutes, predictMinutes } from "./estimate";
import {
  DEFAULT_OCR_PROXY_URL, OcrError, ocrLabels, parseHomeworkText, recognizeHomework,
  type OcrDraftTask, type OcrMode, type OcrPreferences,
} from "./ocr";
import type { Subject, Task } from "./types";
import "./homeworkImport.css";

type ImportProps = {
  date: string;
  subjects: Subject[];
  history: Task[];
  config: OcrPreferences;
  initialDrafts?: OcrDraftTask[];
  onSave: (drafts: Array<OcrDraftTask & { id: string }>) => Promise<void>;
  onClose: () => void;
};

type Photo = { image: File; mode: OcrMode; referenceText?: string };
type Row = { id: string; draft: OcrDraftTask; minutes?: string; photo?: Photo };

function PhotoReference({ photo }: { photo: Photo }) {
  const [open, setOpen] = useState(false);
  const preview = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!open || !preview.current) return;
    const source = URL.createObjectURL(photo.image);
    preview.current.src = source;
    return () => URL.revokeObjectURL(source);
  }, [open, photo.image]);
  return (
    <details className="import-reference" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>查看原图{photo.referenceText && "和百度原文"} · {ocrLabels[photo.mode]}</summary>
      {open && <img ref={preview} alt="本次识别的作业原图" />}
      {photo.referenceText && <p><strong>百度识别原文</strong>{"\n"}{photo.referenceText}</p>}
    </details>
  );
}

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

export function HomeworkImport({ date, subjects, history, config, onSave, onClose, initialDrafts }: ImportProps) {
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [mode, setMode] = useState<OcrMode>(config.mode);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>(() => (initialDrafts ?? []).map(draft=>({
    id:crypto.randomUUID(),draft,minutes:draft.plannedMinutes?.toString(),
  })));
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const names = subjects.map((subject) => subject.name);

  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);

  const preview = useMemo(() => {
    const existing = new Set(history.filter((task) => isPlannedOn(task, date)).map(keyFor));
    const seen = new Set<string>();
    return rows.map(({ id, draft, minutes, photo }, index) => {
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
      const reference = photo !== rows[index - 1]?.photo ? photo : undefined;
      return { id, draft, warning, value, valid, planned, estimate, source, reference };
    });
  }, [rows, history, date]);
  const total = preview.reduce((sum, row) => sum + (row.valid ? row.planned : 0), 0);
  const duplicates = preview.filter((row) => row.warning).length;
  const flagged = preview.filter((row) => row.draft.review).length;
  const incomplete = preview.some((row) => !row.draft.title.trim() || !row.valid);
  const busy = reading || saving;
  const needsCode = mode !== "baidu" && !config.accessCode.trim() && !config.deviceToken;
  const canSave = preview.length > 0 && !busy && !text.trim() && !incomplete
    && (!duplicates || allowDuplicates) && (!flagged || reviewed);

  function append(drafts: OcrDraftTask[], photo?: Photo) {
    // A retry must use the same row IDs even if a successful response was lost.
    const extra = drafts.map((draft) => ({ id: crypto.randomUUID(), draft, photo }));
    setRows((items) => [...items, ...extra]);
    setAllowDuplicates(false);
    if (drafts.some(draft => draft.review)) setReviewed(false);
    setSaveError("");
    setError("");
    setStatus(`新增 ${extra.length} 项草稿，请在下方核对。`);
  }

  function edit(id: string, changes: Partial<OcrDraftTask>) {
    setRows((items) => items.map((row) => row.id === id ? { ...row, draft: { ...row.draft, ...changes } } : row));
    if (rows.find(row => row.id === id)?.draft.review) setReviewed(false);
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

  function selectMode(next: OcrMode) {
    setMode(next);
    setStatus("");
    setError("");
  }

  function stopReading() {
    request.current?.abort();
    request.current = null;
    setReading(false);
    setStatus("已停止等待，已有草稿会保留。");
  }

  async function readImage(image?: File) {
    if (!image || busy || request.current) return;
    setStatus("");
    if (needsCode) {
      setError("这张图还没发送。请家长先授权这台设备，或选择百度，再粘贴截图。");
      return;
    }
    if (image.type && !image.type.startsWith("image/")) {
      setError("请选择一张作业照片。");
      return;
    }
    setError("");
    setReading(true);
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 55000);
    try {
      const { tasks, referenceText } = await recognizeHomework(image, mode, config, names, controller.signal);
      if (request.current !== controller) return;
      if (!tasks.length) setError("没看清作业，请靠近一些重新拍照，或粘贴文字。");
      else append(tasks, { image, mode, referenceText });
    } catch (reason) {
      if (request.current === controller) {
        setError(controller.signal.aborted ? "识别超时，请重试或直接粘贴文字。"
          : reason instanceof OcrError ? reason.message : "照片识别失败，请检查网络后重试，也可以粘贴文字。");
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
      await onSave(preview.map(({ id, draft: { review: _review, ...draft }, planned }) => ({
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
          <h2>{initialDrafts ? "伙伴整理的作业" : "录入作业"}</h2>
          <time dateTime={date}>{date}</time>
          <button disabled={saving} onClick={onClose}>取消</button>
        </header>
        {initialDrafts ? <p className="mt-3 text-sm text-slate-600">还没有写入计划。请检查有没有遗漏、科目和预计用时是否正确，再点击“全部添加”。</p> : <>
        <div className="import-mode">
          <div className="import-switch" role="group" aria-label="本次照片识别方式">
            {(["deepseek", "baidu", "dual"] as const).map(option => (
              <button key={option} disabled={busy} aria-pressed={mode === option} onClick={() => selectMode(option)}>
                {mode === option && <Check size={17} />}{ocrLabels[option]}
              </button>
            ))}
          </div>
          <p>
            {mode === "dual" ? "照片和截图会发给百度和 DeepSeek，交叉核对。"
              : mode === "baidu" && config.proxyUrl && config.proxyUrl !== DEFAULT_OCR_PROXY_URL
                ? "照片和截图会发给家长设置的百度代理。"
                : `照片和截图会发给 ${ocrLabels[mode]}。`}
            请裁掉姓名和班级。历史用时不发给识别服务。
          </p>
        </div>
        {needsCode && (
          <div className="import-warning import-setup">
            <span>请家长在「设置 → 拍照识别」授权这台设备。也可以先用百度，或粘贴文字。</span>
            <button disabled={busy} onClick={() => selectMode("baidu")}>改用百度</button>
          </div>
        )}
        <div className="import-sources">
          <div className="import-photos">
            <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chooseImage} />
            <input ref={album} type="file" accept="image/*" hidden onChange={chooseImage} />
            <button className="primary-button" disabled={busy || needsCode} onClick={() => camera.current?.click()}>
              <Camera size={23} /> 拍照识别
            </button>
            <button className="secondary-button" disabled={busy || needsCode} onClick={() => album.current?.click()}>
              <ImagePlus size={22} /> 从相册选择
            </button>
          </div>
          <div className="import-text">
            <textarea className="input" aria-label="粘贴作业文字或截图" rows={3}
              placeholder={"粘贴文字或截图，例如：\n语文：背诵古诗；阅读 20 分钟\n数学：完成练习册第 8 页"}
              value={text} disabled={saving} onChange={(event) => setText(event.target.value)}
              onPaste={(event) => {
                // Some apps put an image copy on the clipboard alongside plain text.
                if (event.clipboardData.getData("text/plain").trim()) return;
                const file = Array.from(event.clipboardData.files).find((item) => item.type.startsWith("image/"));
                if (file) {
                  event.preventDefault();
                  void readImage(file);
                }
              }} />
            <div className="import-text-action">
              <span>纯文字在本机拆分</span>
              <button className="secondary-button" disabled={busy || !text.trim()} onClick={splitText}>
                <ScanText size={20} /> 拆分文字
              </button>
            </div>
          </div>
        </div>
        <div className="import-message">
          <span role="status">{reading ? <><Loader2 size={19} className="animate-spin" />{ocrLabels[mode]} 正在识别…</> : status}</span>
          {reading && <button onClick={stopReading}>停止识别</button>}
        </div>
        {error && <p className="import-warning" role="alert">{error}</p>}
        </>}
      </div>

      <div className="app-panel import-panel">
        <header className="import-heading">
          <h3><ListChecks size={22} />核对作业{rows.length > 0 && ` · ${rows.length} 项`}</h3>
          <button disabled={busy} onClick={() => append([{ title: "", category: names[0] || "其他", assignmentType: "课堂作业" }])}>
            <Plus size={18} />补一项
          </button>
        </header>
        {!rows.length && <p className="import-empty">{initialDrafts ? "草稿已清空，可以手动补一项或取消。" : "识别后可以逐项修改，确认后才会加入计划。"}</p>}
        <fieldset disabled={saving}>
          {preview.map(({ id, draft, warning, value, valid, estimate, source, reference }, index) => (
            <div key={id} className="import-row">
              {reference && <PhotoReference photo={reference} />}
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
                      if (draft.review) setReviewed(false);
                      setRows((items) => items.map((row) => row.id === id ? { ...row, minutes } : row));
                    }} />
                  分钟
                </label>
                <button className="import-remove" aria-label={`移除第 ${index + 1} 项作业`} onClick={() => remove(id)}>
                  <Trash2 size={19} />
                </button>
              </div>
              {draft.review && (
                <div className="import-review">
                  <p><strong>请核对：</strong>{draft.review}</p>
                  <input className="input" aria-label={`第 ${index + 1} 项作业备注`}
                    placeholder="补充作业备注（选填）" value={draft.description ?? ""}
                    onChange={event => edit(id, { description: event.target.value })} />
                </div>
              )}
              <div className="import-hints">
                {warning && <strong>{warning}</strong>}
                {!valid && <strong>请填 1 至 1440 的整数</strong>}
                <span>{draft.plannedMinutes && initialDrafts ? "你填写的用时 " + draft.plannedMinutes : source+" "+estimate} 分钟</span>
              </div>
            </div>
          ))}
        </fieldset>
        {flagged > 0 && (
          <label className="import-warning">
            <input type="checkbox" disabled={busy} checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
            已核对 {flagged} 项提醒，确认作业内容正确
          </label>
        )}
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
