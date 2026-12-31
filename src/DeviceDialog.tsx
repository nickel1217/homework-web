import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Camera, CheckCircle2, Copy, Loader2, ShieldCheck, X } from "lucide-react";
import { disableBuddy, type BuddyConfig } from "./buddy";
import { clearDeviceAuthorization, loadOcrPreferences, type OcrPreferences } from "./ocr";
import { PairIssuer } from "./PairIssuer";
import { readPairUrl, redeemPair, revokePair } from "./pairing";
import "./deviceDialog.css";

export type DeviceAction = {type:"issue"|"view"|"scan"|"revoke"} | {type:"redeem";ticket:string};
type Props = {
  family:string; config:OcrPreferences; buddy?:BuddyConfig; action:DeviceAction;
  isParent:boolean; offline:boolean;
  verify:(password:string)=>boolean;
  onClose:()=>void;
  onSave:(config:OcrPreferences)=>void;
  onDisable:()=>void;
  onAI:()=>void;
};

const titles = {view:"家庭识别码",issue:"授权新设备",scan:"扫码配对",redeem:"确认配对",revoke:"解除本机配对"};

async function readPhoto(file:File) {
  if (file.size > 32 * 1024 * 1024) throw new Error("图片太大，请重新拍摄二维码。");
  const objectUrl=URL.createObjectURL(file);
  const image=new Image();
  try {
    image.src=objectUrl;
    const [, {default:decode}]=await Promise.all([image.decode(),import("jsqr")]);
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,1500/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.round(image.naturalWidth*scale);
    canvas.height=Math.round(image.naturalHeight*scale);
    const ctx=canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    return readPairUrl(decode(pixels.data,pixels.width,pixels.height,{inversionAttempts:"dontInvert"})?.data ?? "");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function CodeView({code,close}:{code:string;close:()=>void}) {
  const [message,setMessage]=useState("");
  useEffect(()=>{
    const timeout=window.setTimeout(close,30000);
    const hide=()=>{ if (document.hidden) close(); };
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange",hide);
    };
  },[]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setMessage("已复制，请勿分享给他人。");
    } catch {
      setMessage("浏览器未允许复制，请长按识别码手动复制。");
    }
  }
  return <>
    <p>这是本机已保存的识别码，30 秒后自动隐藏。添加新设备建议使用配对码。</p>
    <code className="device-secret">{code}</code>
    {message && <p role="status">{message}</p>}
    <button className="primary-button" type="button" onClick={copy}><Copy size={18}/>复制识别码</button>
  </>;
}

export function DeviceDialog({action, family, config, buddy, offline, isParent, verify, onClose, onSave, onDisable, onAI}: Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const request=useRef<AbortController|null>(null);
  const [ticket,setTicket]=useState(action.type==="redeem"?action.ticket:"");
  const [authorized,setAuthorized]=useState(false);
  const [done,setDone]=useState(false);
  const [password,setPassword]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const title=useId();
  const receive=action.type==="scan" || action.type==="redeem";
  const configured=!!(config.accessCode || config.deviceToken);
  const viewing=action.type==="view";
  const parentAction=action.type==="issue" || viewing;
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>{
      request.current?.abort();
      node.close();
    };
  },[]);

  async function scan(file:File) {
    setError("");
    setBusy(true);
    try {
      const result=await readPhoto(file);
      if (result) setTicket(result);
      else setError("没有识别到成长星球的配对码，请对准完整的二维码再拍一次。");
    } catch {
      setError("照片读取失败，请重新拍摄，或用系统相机扫码。");
    } finally { setBusy(false); }
  }

  async function confirm(event:FormEvent) {
    event.preventDefault();
    if (busy || request.current || (!viewing && offline)) return;
    setPassword("");
    if (!verify(password)) return setError("家长密码不正确，请重试。");
    setError("");
    if (parentAction) {
      setAuthorized(true);
      return;
    }
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);
    try {
      if (receive) {
        const paired=await redeemPair(family,ticket,controller.signal);
        onSave(paired);
      } else if (action.type==="revoke" && config.deviceToken) {
        if (buddy) {
          await disableBuddy(family,buddy,controller.signal);
          onDisable();
        }
        await revokePair(config.deviceToken);
        if (loadOcrPreferences(family).deviceToken===config.deviceToken) onSave(clearDeviceAuthorization(family));
      }
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "暂时无法操作，请重新尝试。");
    } finally {
      setBusy(false);
      request.current=null;
    }
  }

  return <dialog ref={dialog} className="device-dialog" aria-labelledby={title}
    onCancel={e=>{e.preventDefault(); if (!busy) onClose();}}>
    <header>
      <h2 id={title}><ShieldCheck size={22} aria-hidden/>{done ? receive ? "配对成功" : "已解除配对" : titles[action.type]}</h2>
      <button type="button" aria-label="关闭设备授权" disabled={busy} onClick={onClose}><X size={20}/></button>
    </header>
    {done ? <>
      <CheckCircle2 className="device-ok" size={42} aria-hidden/>
      <p role="status">{!receive ? "本机不再使用该设备授权，其他设备不受影响。" :
        "本机已可使用 DeepSeek 拍照识别。"+(buddy ? "AI 伙伴设置保持不变。" :
        "要开启 AI 伙伴，请在家长设置里确认，无需再输入识别码。")}</p>
      {receive && isParent && !buddy && <button className="primary-button" type="button" onClick={onAI}>设置 AI 伙伴</button>}
      <button type="button" className="secondary-button" onClick={onClose}>完成</button>
    </> : receive && configured ? <>
      <p>本机已配置拍照识别，本次没有使用配对码。</p>
      <button type="button" className="secondary-button" onClick={onClose}>知道了</button>
    </> : receive && !ticket ? <>
      <p>请在电脑的「拍照识别」里点「生成配对码」，再拍下完整的二维码。照片只在本机读取。</p>
      <label className="primary-button device-camera">
        {busy ? <><Loader2 className="animate-spin" size={18}/>识别中…</> : <><Camera size={20}/>拍摄配对码</>}
        <input type="file" accept="image/*" capture="environment" disabled={busy}
          onChange={event=>{
            const file=event.target.files?.[0];
            event.target.value="";
            if (file) void scan(file);
          }}/>
      </label>
    </> : parentAction && authorized ? viewing ? <CodeView code={config.accessCode} close={onClose}/> :
      <PairIssuer family={family} code={config.accessCode} onDone={onClose}/>
    : <form onSubmit={confirm}>
      <p>{receive ? "仅在您刚刚用自己的电脑生成配对码时确认。配对后本机可使用拍照识别，家长可开启 AI 伙伴并查看用量。" :
        parentAction ? "请再次验证家长身份。" :
        "将停止本机的 AI 聊天并解除拍照识别授权。其他设备不受影响。"}</p>
      <label>家长密码
        <input type="password" className="input" required autoComplete="off" placeholder="不是家庭识别码"
          value={password} disabled={busy} onChange={e=>{setPassword(e.target.value);setError("");}}/>
      </label>
      {offline && !viewing && <p role="alert">请联网并同步后再操作。</p>}
      <button className="primary-button" disabled={!password.trim() || busy || (offline && !viewing)} type="submit">
        {busy ? "处理中…" : receive ? "确认授权本机" : parentAction ? "验证家长身份" : "确认解除"}
      </button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
