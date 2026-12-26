import { explicitMinutes } from "./estimate.ts";

export type OcrDraftTask = {
  title: string;
  category: string;
  assignmentType?: "课堂作业" | "课外作业";
  description?: string;
  plannedMinutes?: number;
  rewardPoints?: number;
};

export type BaiduOcrConfig =
  | { mode: "proxy"; proxyUrl: string }
  | { mode: "local"; apiKey: string; secretKey: string };

export const DEFAULT_OCR_PROXY_URL = "https://ufxmtxyziymozszkoajw.supabase.co/functions/v1/baidu-ocr";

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

export async function testBaiduOcrConfig(config: BaiduOcrConfig) {
  if (config.mode === "proxy") {
    const response = await fetch(config.proxyUrl, { method: "OPTIONS" });
    if (!response.ok && response.status !== 405) throw new Error("OCR 代理接口无法访问");
    return "OCR 代理接口可访问，浏览器不会再直连百度云。";
  }
  await getAccessToken(config.apiKey, config.secretKey);
  return "百度云 OCR 鉴权成功";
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
