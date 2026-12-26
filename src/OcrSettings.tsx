import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Save } from "lucide-react";
import { checkOcr, DEFAULT_OCR_PROXY_URL, OcrError, ocrLabels, saveOcrPreferences, type OcrPreferences } from "./ocr";

const modes = [
  ["deepseek", "直接看图，按科目整理作业"],
  ["baidu", "手写识别，本机拆分文字"],
  ["dual", "两家都看图，标出需要核对的地方"],
] as const;

export function OcrSettings({ current, familyCode, onSave }: {
  current: OcrPreferences; familyCode: string; onSave: (config: OcrPreferences) => void;
}) {
  const [draft, setDraft] = useState(current);
  const [status, setStatus] = useState("");
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function change(patch: Partial<OcrPreferences>) {
    setStatus("");
    setDraft({ ...draft, ...patch });
  }

  function save() {
    try {
      const next = saveOcrPreferences(familyCode, draft);
      setDraft(next);
      onSave(next);
      setStatus("已保存到本机，默认使用" + ocrLabels[next.mode] + "识别。");
    } catch (error) {
      setStatus(error instanceof OcrError ? error.message : "本机保存失败。");
    }
  }

  async function test() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    setStatus("");
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      setStatus(await checkOcr(draft, controller.signal));
    } catch (error) {
      setStatus(error instanceof OcrError ? error.message : "未能连接识别服务，请检查网络和云函数配置。");
    } finally {
      window.clearTimeout(timer);
      pending.current = null;
      setChecking(false);
    }
  }

  return <fieldset className="min-w-0 space-y-4" disabled={checking}>
    <legend className="text-sm font-bold text-slate-600">本机默认模式 · 拍照时也能临时切换</legend>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {modes.map(([mode, description]) => (
        <button type="button" key={mode} aria-pressed={draft.mode === mode} onClick={() => change({ mode })}
          className={"rounded-2xl border-2 p-3 text-left " + (draft.mode === mode
            ? "border-[var(--theme-primary)] bg-[var(--theme-soft)] text-[var(--theme-ink)]" : "border-slate-100 text-slate-700")}>
          <strong className="flex items-center gap-1">{ocrLabels[mode]}{draft.mode === mode && <Check size={18}/>}</strong>
          <span className="text-sm">{description}</span>
        </button>
      ))}
    </div>
    {draft.mode === "baidu" ? <label className="block font-bold">
      百度识别代理地址
      <input className="input mt-2 w-full" type="url" placeholder={DEFAULT_OCR_PROXY_URL} value={draft.proxyUrl}
        onChange={e => change({ proxyUrl: e.target.value })} />
      <span className="mt-1 block text-sm font-normal text-slate-600">仅百度模式使用。照片会发往该地址，请只填写信任的服务，留空使用原代理。</span>
    </label> : <>
      <label className="block font-bold">
        家庭识别码
        <input className="input mt-2 w-full" type="password" autoComplete="off" spellCheck={false}
          placeholder="只填 OCR_ACCESS_CODE" value={draft.accessCode}
          onChange={e => change({ accessCode: e.target.value })} />
      </label>
      <p className="text-sm leading-relaxed text-slate-600">
        在 <a className="font-bold underline" href="https://supabase.com/dashboard/project/ufxmtxyziymozszkoajw/functions/secrets"
          target="_blank" rel="noopener noreferrer">Supabase Secrets</a> 设置 DEEPSEEK_API_KEY，再单独创建 OCR_ACCESS_CODE（16–128 位随机字母和数字）。
        这里只填家庭识别码，不要填 API Key。识别码仅保存在本机，不随备份导出。
      </p>
    </>}
    <div className="flex flex-wrap gap-3">
      <button type="button" className="primary-button" onClick={save}><Save size={19}/>保存识别设置</button>
      <button type="button" className="secondary-button" onClick={test}>
        {checking && <Loader2 className="animate-spin" size={19}/>}{checking ? "检查中…" : "检查配置"}
      </button>
    </div>
    {status && <p role="status" className="rounded-2xl theme-secondary-surface p-4">{status}</p>}
  </fieldset>;
}
