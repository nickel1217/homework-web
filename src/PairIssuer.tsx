import { useEffect, useState } from "react";
import { CircleCheck, Clock3, Loader2, RefreshCw, ScanLine } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { cancelPair, issuePair, pairStatus, pairUrl } from "./pairing";
import "./pairIssuer.css";

type Props = { family: string; code: string; onDone: () => void };
type State = { phase: "issuing" | "used" | "expired" | "failed" } |
  { phase: "pending"; ticket: string };

const lifetime = 5 * 60;
const countdown = (seconds: number) =>
  String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");

export function PairIssuer({family, code, onDone}: Props) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({phase: "issuing"});
  const [remaining, setRemaining] = useState(lifetime);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    let pending: string | undefined;
    let clock: number;
    let poll: number;
    let ends = 0;
    setState({phase: "issuing"});
    setRetrying(false);

    function cancel(ticket: string) {
      // The server also expires every ticket, even if this tab loses connectivity.
      void cancelPair(family, code, ticket).catch(() => {});
    }

    function stop(phase: "used" | "expired") {
      window.clearInterval(clock);
      window.clearTimeout(poll);
      pending = undefined;
      setState({phase});
    }

    function tick() {
      if (!pending || signal.aborted) return;
      const seconds = Math.ceil((ends - Date.now()) / 1000);
      if (seconds <= 0) {
        cancel(pending);
        stop("expired");
      } else setRemaining(Math.min(seconds, lifetime));
    }

    async function check() {
      if (!pending || signal.aborted) return;
      try {
        const result = await pairStatus(family, code, pending, signal);
        if (!pending || signal.aborted) return;
        if (result !== "pending") return stop(result);
        setRetrying(false);
      } catch {
        if (!pending || signal.aborted) return;
        setRetrying(true);
      }
      poll = window.setTimeout(check, 4000);
    }

    async function issue() {
      ends = Date.now() + lifetime * 1000;
      try {
        const ticket = await issuePair(family, code, signal);
        if (signal.aborted) return cancel(ticket);
        pending = ticket;
        setState({phase:"pending", ticket});
        clock = window.setInterval(tick, 1000);
        poll = window.setTimeout(check, 4000);
        tick();
      } catch {
        if (!signal.aborted) setState({phase:"failed"});
      }
    }

    // React StrictMode cleans up its first effect before this task runs.
    const start = window.setTimeout(issue, 0);
    document.addEventListener("visibilitychange", tick);
    return () => {
      controller.abort();
      window.clearTimeout(start);
      window.clearInterval(clock);
      window.clearTimeout(poll);
      document.removeEventListener("visibilitychange", tick);
      if (pending) cancel(pending);
    };
  }, [family, code, attempt]);

  const showCode = state.phase === "pending";
  const done = state.phase === "used";
  const loading = state.phase === "issuing";
  return <div className="pair-issuer">
    {showCode ? <>
      <div className="pair-issuer-qr">
        <QRCodeSVG value={pairUrl(state.ticket)} level="M" marginSize={4} size={240}
          title="一次性设备配对二维码" role="img"/>
      </div>
      <p className="pair-issuer-clock" role="timer">
        <Clock3 size={17} aria-hidden/>仅限一台设备 · <b>{countdown(remaining)}</b> 后失效
      </p>
      <div className="pair-issuer-guide">
        <strong>在 iPad 上扫码</strong>
        <p>打开「家长 → 设置 → 拍照识别」，选择扫码配对，拍下这个二维码。</p>
        <p>也可用系统相机扫码，打开链接后由家长确认。请勿转发二维码。</p>
      </div>
      {retrying && <p role="status">暂时无法查询配对结果，正在重试…</p>}
    </> : <div role="status" className="pair-issuer-result">
      {loading ? <Loader2 className="animate-spin" size={32} aria-hidden/> :
        done ? <CircleCheck size={44} aria-hidden/> : <ScanLine size={40} aria-hidden/>}
      <strong>{loading ? "正在生成二维码…" : done ? "配对成功" :
        state.phase === "expired" ? "二维码已失效" : "未能生成二维码"}</strong>
      {!loading && <p>{done ? "新设备已获得拍照识别授权。开启 AI 伙伴时无需再填识别码。" :
        state.phase === "expired" ? "如还没完成配对，请重新生成后再扫码。" : "请检查网络与本机家庭识别码，再试一次。"}</p>}
    </div>}
    <div className="pair-issuer-buttons">
      <button className={done ? "primary-button" : "secondary-button"} type="button"
        onClick={onDone}>{done ? "完成" : "取消配对"}</button>
      {!done && !loading && <button className="primary-button" type="button" onClick={() => setAttempt(n => n+1)}>
        <RefreshCw size={17} aria-hidden/>重新生成
      </button>}
    </div>
  </div>;
}
