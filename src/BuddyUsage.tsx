import { useCallback, useEffect, useRef, useState } from "react";
import { ChartNoAxesColumn, ChevronRight, RefreshCw } from "lucide-react";
import { fetchBuddyUsage, type BuddyUsageReport, type BuddyConfig } from "./buddy";
import "./buddyUsage.css";

type Props = { config?: BuddyConfig; code: string; deviceToken?: string; openSettings?: () => void };
type Totals = BuddyUsageReport["today"];
const count = (n: number) => n.toLocaleString("zh-CN");
const scopeLabel = (scope: BuddyUsageReport["scope"]) => scope === "all" ? "全部设备" : "本机";

// A missing usage measurement is not the same as a confirmed zero.
function tokens(row: Totals, value = row.input + row.output) {
  if (!row.input && !row.output && row.unknown > 0) return "—";
  return count(value);
}

function Period({ title, row }: { title: string; row: Totals }) {
  return <div className="usage-period">
    <p>{title}<span>调用 {count(row.calls)} 次</span></p>
    <strong>{tokens(row)} <small>{row.unknown ? "已知 Token" : "Token"}</small></strong>
    <div>输入 {tokens(row, row.input)} · 输出 {tokens(row, row.output)}</div>
    {row.unknown > 0 && <small>有 {count(row.unknown)} 次用量未知</small>}
  </div>;
}

function UsageDetails({report}: { report: BuddyUsageReport }) {
  return <>
    <div className="usage-periods">
      <Period title="今日" row={report.today}/>
      <Period title="本月" row={report.month}/>
    </div>
    <table>
      <caption>近 7 天 · Token 用量</caption>
      <thead>
        <tr><th scope="col">日期</th><th scope="col">输入</th><th scope="col">输出</th>
          <th scope="col">合计</th><th scope="col">调用次数</th></tr>
      </thead>
      <tbody>
        {report.days.map(row => <tr key={row.date}>
          <th scope="row"><time dateTime={row.date}>{row.date.slice(5).replace("-", "/")}</time></th>
          <td data-label="输入">{tokens(row, row.input)}</td>
          <td data-label="输出">{tokens(row, row.output)}</td>
          <td data-label="合计"><b>{tokens(row)}</b></td>
          <td data-label="调用次数">{count(row.calls)}
            {row.unknown > 0 && <small>未知 {count(row.unknown)} 次</small>}
          </td>
        </tr>)}
      </tbody>
    </table>
    {(report.month.unknown > 0 || report.days.some(day => day.unknown > 0)) &&
      <p className="usage-note">部分调用未返回用量，合计只包含已知的 Token。“—” 表示用量未知。</p>}
  </>;
}

export function BuddyUsage({config, code, deviceToken, openSettings}: Props) {
  const [report, setReport] = useState<BuddyUsageReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const request = useRef<AbortController | null>(null);
  const [temporary, setTemporary] = useState("");

  const query = useCallback(async (accessCode: string) => {
    request.current?.abort();
    setReport(undefined);
    setError("");
    if (!config && !accessCode && !deviceToken) {
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const result = await fetchBuddyUsage(config, accessCode, controller.signal, deviceToken);
      if (controller.signal.aborted) return;
      setTemporary(accessCode === code ? "" : accessCode);
      setDraft("");
      setReport(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "暂时查不到用量，请稍后重试。");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [config, code, deviceToken]);

  useEffect(() => {
    setTemporary("");
    setDraft("");
    void query(code);
    return () => request.current?.abort();
  }, [query, code]);

  if (openSettings) return <button type="button" className="buddy-usage-link" onClick={openSettings}>
    <span><ChartNoAxesColumn size={17} aria-hidden/>今日 Token{report && " · " + scopeLabel(report.scope)}
      <ChevronRight size={16} aria-hidden/></span>
    {report ? <>
      <strong>{tokens(report.today)} <small>· {count(report.today.calls)} 次调用</small></strong>
      <small>本月 {tokens(report.month)} Token</small>
      {report.month.unknown > 0 &&
        <small className="usage-partial">本月有 {count(report.month.unknown)} 次用量未知</small>}
    </> : <small>{busy ? "正在查询用量…" : error ? "用量暂不可用，点此查看详情" : "配对设备或输入家庭识别码查看用量"}</small>}
  </button>;

  return <section className="buddy-usage app-panel shadow-soft" aria-label="AI 伙伴用量">
    <div className="usage-head">
      <h3><ChartNoAxesColumn size={19} aria-hidden/>AI 用量{report && " · " + scopeLabel(report.scope)}</h3>
      {(config || code || deviceToken || temporary) && <button className="secondary-button" type="button" disabled={busy}
        onClick={() => void query(temporary || code)}><RefreshCw size={16} aria-hidden/>刷新</button>}
    </div>
    <p className="usage-note">从本版开始，按北京时间统计 AI 伙伴对话和记作业的模型调用。不含拍照识别，不代表 DeepSeek 账号的全部用量。只统计次数和 Token，不记录对话原文。</p>
    {busy && <p role="status" className="usage-note">正在查询用量…</p>}
    {error && <p role="alert" className="usage-error">{error}</p>}
    {temporary && (
      <button className="usage-end" type="button" disabled={busy} onClick={() => {
        setTemporary("");
        setDraft("");
        void query(code);
      }}>结束临时查询{config && !code && !deviceToken && "，返回本机"}</button>
    )}
    {((!code && !deviceToken && !temporary) || error) && <form className="usage-verify" onSubmit={event => {
      event.preventDefault();
      const value = draft.trim();
      if (!busy && value) void query(value);
    }}>
      <label>用家庭识别码查看全部设备（仅本次使用）
        <input className="input" aria-label="用量查询家庭识别码" type="password" maxLength={128}
          placeholder="与拍照识别相同，不是 API Key" autoComplete="off"
          value={draft} disabled={busy} onChange={e => setDraft(e.target.value)}/>
      </label>
      <button className="secondary-button" type="submit" disabled={busy || !draft.trim()}>查询全部设备</button>
    </form>}
    {report && <UsageDetails report={report}/>}
  </section>;
}
