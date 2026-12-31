import { explicitMinutes } from "./estimate.ts";

export type OcrDraftTask = {
  title: string;
  category: string;
  assignmentType?: "课堂作业" | "课外作业";
  description?: string;
  plannedMinutes?: number;
  rewardPoints?: number;
  review?: string;
};

export type BaiduOcrConfig =
  | { mode: "proxy"; proxyUrl: string }
  | { mode: "local"; apiKey: string; secretKey: string };

export const DEFAULT_OCR_PROXY_URL = "https://ufxmtxyziymozszkoajw.supabase.co/functions/v1/baidu-ocr";

export type OcrMode = "deepseek" | "baidu" | "dual";
export type OcrPreferences = { mode: OcrMode; accessCode: string; proxyUrl: string; deviceToken?: string };
export const ocrLabels: Record<OcrMode, string> = { deepseek: "DeepSeek", baidu: "百度", dual: "双引擎" };
export const AI_OCR_URL = "https://ufxmtxyziymozszkoajw.supabase.co/functions/v1/homework-ocr";

export class OcrError extends Error {}

const oldStorageKey = "homework-web-local-ocr";
export const ocrStorageKey = (family: string) => oldStorageKey + ":" + family;

export function validDeviceToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function loadOcrPreferences(family: string): OcrPreferences {
  const defaults: OcrPreferences = { mode: "deepseek", accessCode: "", proxyUrl: DEFAULT_OCR_PROXY_URL };
  try {
    const saved = localStorage.getItem(ocrStorageKey(family));
    const data = JSON.parse(saved ?? localStorage.getItem(oldStorageKey) ?? "{}");
    const accessCode = saved && typeof data.accessCode === "string" && validAccessCode(data.accessCode) ? data.accessCode : "";
    return {
      mode: saved && (data.mode === "baidu" || data.mode === "dual") ? data.mode : "deepseek",
      accessCode,
      ...(saved && !accessCode && validDeviceToken(data.deviceToken) ? {deviceToken: data.deviceToken} : {}),
      proxyUrl: typeof data.proxyUrl === "string" && data.proxyUrl.trim() ? data.proxyUrl.trim() : DEFAULT_OCR_PROXY_URL,
    };
  } catch {
    return defaults;
  }
}

function validAccessCode(code: string) {
  return /^[!-~]{16,128}$/.test(code) && !/^sk[-_]/i.test(code);
}

function requireCode(code: string) {
  if (!validAccessCode(code)) {
    throw new OcrError("请填写 16–128 位的家庭识别码，不要填写 API Key。");
  }
}

function baiduProxy(value: string) {
  const proxyUrl = value.trim() || DEFAULT_OCR_PROXY_URL;
  try {
    const url = new URL(proxyUrl);
    if (url.protocol === "https:" && !url.username && !url.password) return proxyUrl;
  } catch { /* Handled below. */ }
  throw new OcrError("请在家长设置中填写有效的 HTTPS 百度代理地址。");
}

function persistPreferences(family: string, config: OcrPreferences) {
  try {
    localStorage.setItem(ocrStorageKey(family), JSON.stringify(config));
  } catch {
    throw new OcrError("浏览器无法保存本机设置，请检查存储空间或隐私设置。");
  }
  return config;
}

export function saveOcrPreferences(family: string, draft: OcrPreferences) {
  const config: OcrPreferences = { mode: draft.mode, accessCode: draft.accessCode.trim(), proxyUrl: draft.proxyUrl.trim() || DEFAULT_OCR_PROXY_URL };
  if (!config.accessCode && draft.deviceToken !== undefined) {
    if (!validDeviceToken(draft.deviceToken)) throw new OcrError("设备授权无效，请重新配对。");
    config.deviceToken = draft.deviceToken;
  } else if (config.accessCode || config.mode !== "baidu") requireCode(config.accessCode);
  if (config.mode === "baidu") baiduProxy(config.proxyUrl);
  return persistPreferences(family, config);
}

export function clearDeviceAuthorization(family: string) {
  const config = loadOcrPreferences(family);
  if (!config.deviceToken) return config;
  delete config.deviceToken;
  return persistPreferences(family, config);
}

// The original stays on this device for review. Re-encoding removes camera
// metadata (including location) and keeps large phone photos within the limit.
async function preparePhoto(file: File, signal?: AbortSignal) {
  if (!file.size || file.size > 32 * 1024 * 1024) throw new OcrError("请选择 32 MB 以内的作业照片。");
  if (file.type && !/^image\/(jpe?g|png|gif|webp|heic|heif)$/i.test(file.type)) {
    throw new OcrError("请使用手机拍照，或选择 JPG、PNG、WebP 图片。");
  }
  const url = URL.createObjectURL(file);
  const photo = new Image();
  const canvas = document.createElement("canvas");
  try {
    photo.src = url;
    await photo.decode();
    signal?.throwIfAborted();
    const scale = Math.min(1, 2560 / Math.max(photo.naturalWidth, photo.naturalHeight));
    canvas.width = Math.max(1, Math.round(photo.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(photo.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.92, 0.78]) {
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      signal?.throwIfAborted();
      if (jpeg && jpeg.size < 3 * 1024 * 1024) return new File([jpeg], "homework.jpg", { type: "image/jpeg" });
    }
  } catch {
    signal?.throwIfAborted();
    throw new OcrError("无法读取这张照片，请重拍或改用 JPG、PNG 截图。");
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
  throw new OcrError("照片太大，请裁剪到只含作业的部分。");
}

const errors: Record<string, string> = {
  not_configured: "请家长在 Supabase 设置独立的 OCR_ACCESS_CODE（16–128 位，不以 sk- 或 sk_ 开头）。",
  unauthorized: "家庭识别码不匹配，请家长检查本机设置。",
  deepseek_not_configured: "请家长在 Supabase 中设置 DEEPSEEK_API_KEY。",
  baidu_not_configured: "双引擎需要在 Supabase 配好百度的两项密钥。",
  unsupported_image: "图片格式不支持，请改用 JPG 或 PNG。",
  image_too_large: "图片太大了，请裁剪作业区域再试。",
  baidu_failed: "百度未能完成识别，可切换到 DeepSeek 后重试。",
  deepseek_failed: "DeepSeek 请求失败，请稍后重试或检查 API Key 和余额。",
  timeout: "识别超时，请裁剪照片后重试。",
  invalid_result: "没有读到完整的作业清单，请拍清楚一些再试。",
  forbidden: "此网站没有调用识别服务的权限。",
};

function aiHeaders(config: OcrPreferences): Record<string, string> {
  const code = config.accessCode.trim();
  if (!code && validDeviceToken(config.deviceToken)) return { "X-Device-Token": config.deviceToken };
  requireCode(code);
  return { "X-OCR-Code": code };
}

// Neither credential may reach a user-provided Baidu proxy, even on redirects.
async function requestAI(mode: Exclude<OcrMode, "baidu">, headers: Record<string, string>, image?: File, signal?: AbortSignal) {
  const body = new FormData();
  body.set("mode", mode);
  if (image) body.set("image", image);
  else body.set("check", "1");
  const response = await fetch(AI_OCR_URL, {
    method: "POST", redirect: "error", credentials: "omit", headers, body, signal,
  });
  if (response.status === 404) throw new OcrError("尚未部署 homework-ocr 云函数，请家长查看设置。");
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) {
    if (headers["X-Device-Token"] && data?.code === "unauthorized") throw new OcrError("设备授权已失效，请家长重新配对。");
    if (typeof data?.code === "string" && Object.hasOwn(errors, data.code)) throw new OcrError(errors[data.code]);
    if (response.status === 401) throw new OcrError("请检查家庭识别码和 homework-ocr 的 JWT 设置。");
    throw new OcrError("识别服务暂时不可用，请稍后再试。");
  }
  if (data?.mode !== mode) throw new OcrError(errors.invalid_result);
  return data;
}

export async function checkOcr(config: OcrPreferences, signal: AbortSignal) {
  if (config.mode === "baidu") {
    const response = await fetch(baiduProxy(config.proxyUrl), { method: "OPTIONS", signal });
    if (!response.ok) throw new OcrError("百度识别代理暂时不可用。");
    return "百度代理可访问。此检查不上传照片，也不验证百度密钥。";
  }
  const headers = aiHeaders(config);
  const result = await requestAI(config.mode, headers, undefined, signal);
  if (result.ready !== true) throw new OcrError("识别服务尚未就绪。");
  const method = headers["X-Device-Token"] ? "设备授权" : "识别码";
  return ocrLabels[config.mode] + " 的" + method + "已通过，云端已设置密钥。未调用付费接口，请拍一张作业试试。";
}

type OcrResult = { tasks: OcrDraftTask[]; referenceText?: string };

export async function recognizeHomework(
  file: File, mode: OcrMode, config: OcrPreferences, subjectNames: string[], signal?: AbortSignal,
): Promise<OcrResult> {
  const headers = mode !== "baidu" ? aiHeaders(config) : undefined;
  const image = await preparePhoto(file, signal);
  signal?.throwIfAborted();
  if (mode === "baidu") {
    const proxyUrl = baiduProxy(config.proxyUrl);
    const tasks = await recognizeHomeworkWithBaidu(image, { mode: "proxy", proxyUrl }, subjectNames, signal);
    return { tasks };
  }
  const result = await requestAI(mode, headers!, image, signal);
  const referenceText = mode === "dual" ? result.referenceText : undefined;
  if (!Array.isArray(result.tasks) || result.tasks.length > 40 ||
      (mode === "dual" && (typeof referenceText !== "string" || !referenceText.trim() || referenceText.length > 6000))) {
    throw new OcrError(errors.invalid_result);
  }
  const tasks = result.tasks.map((item: Partial<OcrDraftTask>): OcrDraftTask => {
    if (typeof item?.title !== "string" || !item.title.trim() || item.title.length > 240 ||
        typeof item.category !== "string" || !item.category.trim() || item.category.length > 24 ||
        (item.review !== undefined && (typeof item.review !== "string" || item.review.length > 120))) {
      throw new OcrError(errors.invalid_result);
    }
    const title = item.title.trim();
    const category = item.category.trim();
    const suggested = item.plannedMinutes;
    return {
      title, category: Object.hasOwn(aliases, category) ? aliases[category] : category, assignmentType: "课堂作业",
      plannedMinutes: explicitMinutes(title) ?? (suggested && Number.isInteger(suggested) && suggested > 0 && suggested <= 1440
        ? suggested : inferMinutes(title)),
      review: item.review?.trim() || (/[?？]/.test(title) ? "有些字没看清，请对照照片核对。" : undefined),
    };
  });
  return { tasks, referenceText };
}

type BaiduTokenResponse = {
  access_token?: string;
  error?: string;
  error_description?: string;
};

type BaiduOcrResponse = {
  words_result?: Array<{ words: string }>;
  error_code?: number;
  error_msg?: string;
};

export async function recognizeHomeworkWithBaidu(
  file: File,
  config: BaiduOcrConfig,
  subjectNames: string[] = [],
  signal?: AbortSignal,
): Promise<OcrDraftTask[]> {
  if (config.mode === "proxy") {
    return recognizeViaProxy(file, config.proxyUrl, subjectNames, signal);
  }

  const token = await getAccessToken(config.apiKey, config.secretKey, signal);
  const image = await fileToBase64(file);
  const body = new URLSearchParams({
    image,
    language_type: "CHN_ENG",
    detect_direction: "true",
    paragraph: "false",
  });
  const response = await fetch(`https://aip.baidubce.com/rest/2.0/ocr/v1/handwriting?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal,
  });
  const data = (await response.json()) as BaiduOcrResponse;
  if (!response.ok || data.error_code) {
    throw new Error(data.error_msg ?? "百度云 OCR 识别失败");
  }

  return parseHomeworkText((data.words_result ?? []).map((item) => item.words).join("\n"), subjectNames);
}

const aliases: Record<string, string> = { 语: "语文", 数: "数学", 英: "英语" };
const commonSubjects = ["语文", "数学", "英语", "科学", "阅读", "体育", "音乐", "美术", "道德与法治", "劳动", "其他"];
const listMarker = /[①-⑳]|(?<![第)）])[（(]\s*\d{1,2}\s*[)）](?!题)|(?<![第pP(（\d])\d{1,2}\s*[.．、)）](?!\s*[pP]?\d)|(?<!第)[一二三四五六七八九十]+[.．、](?![一二三四五六七八九十])/g;
const newAction = /[，,、]\s*(?=完成|预习|复习|订正|改错|背诵|阅读|听写|默写|抄写|朗读|跟读|练习|口算|写作|写一篇|跳绳)/g;
const summary = /^(?:今日|今天|本周|周末|家庭|课后|假期|暑假|寒假)?作业(?:清单|安排|内容)?[:：]?$/;
const dateHeading = /^(?:(?:(?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}日?|(?:星期|周)[一二三四五六日天])\s*){1,2}(?:(?:今日|家庭|课后)?作业)?[:：]?$/;

// Handwriting OCR often gives page ranges, a final instruction or a duration its own line.
function continues(previous: string, next: string) {
  return /[，、（(《：:至\-~～]$|^(?:完成|背诵|默写|抄写|预习|复习|订正|朗读|熟读|听写)$/.test(previous)
    || /^(?:[（(]|第?[一二两三四五六七八九十\d]+(?:\s*[-~～至、]\s*\d+)*\s*(?:页|题|遍|次|段|行|篇|分钟|小时)|[pP]\.?\s*\d|各|每个|并|家长签字|要求[:：])/.test(next);
}

export function parseHomeworkText(text: string, subjectNames: string[] = []): OcrDraftTask[] {
  const names = [...new Set([...commonSubjects, ...subjectNames, ...Object.keys(aliases)])]
    .filter(Boolean).sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"));
  // Bare headings require a word boundary or a list marker. Don't split words
  // such as “词语：” or “字数：” at a one-character subject abbreviation.
  const label = new RegExp("(?:【|\\[)?(" + names.join("|") + ") *(?:作业)?(?:[】\\]] *[:：]?|[:：])", "g");
  const bareNames = names.filter((name) => name !== "阅读" && name !== "劳动");
  const bareLabel = new RegExp("(?:^| )(" + bareNames.join("|") + ")(?:作业)?(?: +(?=[^:：\\n])|(?=[①-⑳]|\\d{1,2}[.．、)） ]))", "gm");
  const heading = new RegExp("^(" + names.join("|") + ")(?:作业)?(?:[:：]|$)");
  const lines = text.replace(/[０-９]/g, (n) => String(n.charCodeAt(0) - 0xff10))
    .replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ")
    .replace(/语 文|数 学|英 语|科 学/g, (name) => name.replace(" ", ""))
    .replace(label, (matched, name, offset, whole) => {
      if (name.length === 1 && /\p{Script=Han}/u.test(whole[offset - 1])) return matched;
      return "\n" + name + "：";
    })
    .replace(bareLabel, "\n$1：").split("\n");
  const entries: { title: string; category?: string }[] = [];
  let category: string | undefined;
  let previous: (typeof entries)[number] | undefined;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || summary.test(line) || dateHeading.test(line)) continue;
    // Keep the leading separator as a signal that this isn't a continuation.
    const parts = line.replace(listMarker, ";").replace(newAction, ";")
      .replace(/(^|[:：;； ])\d{1,2} +(?=完成|订正|写|读|听|背|抄|练习|预习|复习|默写|朗读|阅读|口算|跳绳)/g, ";")
      .replace(/^[-*•·●✓□✔]\s*/, ";").split(/[;；。|]/);
    for (const [index, part] of parts.entries()) {
      let title = part.trim().replace(/[，,、]$/, "").trim();
      const match = (category || index > 0) && (title === "阅读" || title === "劳动") ? null : title.match(heading);
      if (match) {
        category = Object.hasOwn(aliases, match[1]) ? aliases[match[1]] : match[1];
        previous = undefined;
        title = title.slice(match[0].length).trim();
      }
      if (!title || /^(?:无|没有|无作业|没有作业|完成了|[:：])$/.test(title) || summary.test(title)) continue;
      if (index === 0 && previous && continues(previous.title, title)) {
        previous.title += " " + title;
      } else {
        previous = { title, category };
        entries.push(previous);
      }
    }
  }
  return entries.map(({ title, category }) => {
    const plannedMinutes = explicitMinutes(title) ?? inferMinutes(title);
    return {
      title, category: category ?? inferCategory(title), assignmentType: "课堂作业",
      plannedMinutes, rewardPoints: inferPoints(plannedMinutes),
    };
  });
}

function inferCategory(line: string) {
  if (/英语|英文|单词|听力|跟读|课文录音|字母|unit\s*\d/i.test(line)) return "英语";
  if (/数学|口算|计算|应用题|竖式|方程|几何|算式/.test(line)) return "数学";
  if (/科学|实验|观察|自然/.test(line)) return "科学";
  if (/体育|跳绳|跑步|仰卧起坐/.test(line)) return "体育";
  if (/语文|作文|阅读理解|生字|词语|课文|背诵|默写|日记|古诗/.test(line)) return "语文";
  if (/阅读|读书|课外书/.test(line)) return "阅读";
  return "其他";
}

function inferMinutes(line: string) {
  if (/作文|日记|阅读理解|试卷/.test(line)) return 45;
  if (/背诵|听写|默写|单词|口算/.test(line)) return 20;
  if (/阅读|课外书|预习|复习/.test(line)) return 30;
  if (/练习册|应用题|计算|数学/.test(line)) return 35;
  return 25;
}

function inferPoints(minutes: number) {
  if (minutes >= 45) return 15;
  if (minutes >= 30) return 10;
  return 8;
}

async function getAccessToken(apiKey: string, secretKey: string, signal?: AbortSignal) {
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: apiKey,
    client_secret: secretKey,
  });
  const response = await fetch("https://aip.baidubce.com/oauth/2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal,
  });
  const data = (await response.json()) as BaiduTokenResponse;
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description ?? data.error ?? "百度云 access_token 获取失败");
  }
  return data.access_token;
}

async function recognizeViaProxy(file: File, proxyUrl: string, subjectNames: string[], signal?: AbortSignal) {
  const formData = new FormData();
  formData.append("image", file);
  const response = await fetch(proxyUrl, { method: "POST", body: formData, signal });
  const data = (await response.json()) as { tasks?: OcrDraftTask[]; text?: string; error?: string };
  if (!response.ok || data.error) {
    throw new Error(data.error ?? "OCR 代理识别失败");
  }
  if (Array.isArray(data.tasks) && data.tasks.length) {
    const drafts = data.tasks.filter((task) => typeof task?.title === "string" && task.title.trim());
    if (drafts.length) return drafts.map((task) => ({
      ...task,
      category: typeof task.category === "string" && task.category.trim() ? task.category : inferCategory(task.title),
    }));
  }
  return parseHomeworkText(data.text ?? "", subjectNames);
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.replace(/^data:.*?;base64,/, ""));
    };
    reader.readAsDataURL(file);
  });
}
