import { loadOcrPreferences, saveOcrPreferences, validDeviceToken } from "./ocr.ts";

const endpoint = "https://ufxmtxyziymozszkoajw.supabase.co/functions/v1/device-pairing";
const unavailable = "配对服务暂时不可用，请检查网络后重试。";
const expired = "二维码已失效或已使用，请在原设备上重新生成。";
const prefix = "#pair=";

export function pairUrl(ticket:string) {
  if (!validDeviceToken(ticket)) throw new Error(expired);
  return window.location.origin + "/homework-web/" + prefix + ticket;
}

// Only the short-lived ticket belongs in the fragment, never a family or device credential.
export function readPairUrl(value:string) {
  const ticket = value.slice(-64);
  return validDeviceToken(ticket) && pairUrl(ticket) === value ? ticket : "";
}

export function takePairLink() {
  if (!window.location.hash.startsWith(prefix)) return "";
  const ticket = readPairUrl(window.location.href);
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  return ticket;
}

type PairRequest =
  | { action:"create"; family:string }
  | { action:"cancel"|"status"|"redeem"; family:string; ticket:string }
  | { action:"revoke" };

async function send(body:PairRequest, credential:string, signal?:AbortSignal) {
  const device=body.action==="redeem" || body.action==="revoke";
  if (device && !validDeviceToken(credential)) throw new Error("设备授权无效，请重新配对。");
  if (!device && (!/^[!-~]{16,128}$/.test(credential) || /^sk[-_]/i.test(credential))) throw new Error("请先保存有效的家庭识别码。");
  if ("ticket" in body && !validDeviceToken(body.ticket)) throw new Error(expired);
  let response:Response;
  signal?.throwIfAborted();
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),14000);
  const abort = () => controller.abort();
  signal?.addEventListener("abort",abort,{once:true});
  try {
    response = await fetch(endpoint, {
      method:"POST", redirect:"error", cache:"no-store", credentials:"omit", referrerPolicy:"no-referrer",
      headers:{"Content-Type":"application/json", [device ? "X-Device-Token":"X-OCR-Code"]:credential},
      body:JSON.stringify(body), signal:controller.signal, keepalive:body.action==="cancel",
    });
  } catch {
    throw new Error(unavailable);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort",abort);
  }
  const data = await response.json().catch(()=>null);
  if (!response.ok || data?.ok!==true) {
    if (data?.code==="wrong_family") throw new Error("两台设备的家庭不同，请先在「家庭数据源」使用相同的家庭同步码。");
    if (data?.code==="expired") throw new Error(expired);
    if (data?.code==="unauthorized") {
      if (body.action==="revoke") return;
      throw new Error("本机家庭识别码未通过验证，请检查拍照识别配置。");
    }
    throw new Error(unavailable);
  }
  return data;
}

export async function issuePair(family:string, code:string, signal:AbortSignal):Promise<string> {
  const data = await send({action:"create",family},code,signal);
  if (!validDeviceToken(data.ticket) || data.expiresIn!==300) throw new Error(unavailable);
  return data.ticket;
}

export async function pairStatus(family:string, code:string, ticket:string, signal:AbortSignal):Promise<"pending"|"used"|"expired"> {
  const data = await send({action:"status",family,ticket},code,signal);
  if (!["pending","used","expired"].includes(data.state)) throw new Error(unavailable);
  return data.state;
}

export async function cancelPair(family:string, code:string, ticket:string) {
  await send({action:"cancel",family,ticket},code);
}

export async function revokePair(device:string) {
  await send({action:"revoke"},device);
}

export async function redeemPair(family:string, ticket:string, signal:AbortSignal) {
  const current = loadOcrPreferences(family);
  if (current.accessCode || current.deviceToken) throw new Error("本机已有识别授权，无需重复配对。");
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,"0")).join("");
  await send({action:"redeem",family,ticket},token,signal);
  try {
    signal.throwIfAborted();
    const config = loadOcrPreferences(family);
    if (config.accessCode || config.deviceToken) throw new Error("本机已在其他窗口完成配置。");
    return saveOcrPreferences(family,{...config,deviceToken:token,mode:"deepseek"});
  } catch (error) {
    await revokePair(token).catch(()=>{});
    throw error;
  }
}
