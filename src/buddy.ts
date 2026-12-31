import type { CompanionSpecies } from "./companionLogic";

export type BuddyRules = {
  daily:number; minutes:number; tutor:"off"|"hint"|"step"|"explain"; fun:boolean;
};
export type BuddyConfig = BuddyRules & { token:string };
export type BuddyLine = {role:"user"|"assistant";text:string};
export type BuddyReply = {tasks?:BuddyDraft[];text:string;mood:"smile"|"cheer"|"calm"|"think";remaining:number;seconds:number};
export type BuddyContext = {
  minutes:number; done:number; pending:number; days:number; focus:boolean;
  subjects:{name:string;minutes:number}[]; points:number; wishGap?:number;
};

export const dailyChoices=[5,10,20,30,50,80,100,150,200];
export const minuteChoices=[5,10,15,20,30];
export const tutorChoices={off:"关闭作业辅导",hint:"只给思路",step:"分步引导",explain:"讲原理和例题"};
export const defaultBuddy:BuddyRules = {daily:80, minutes:15, tutor:"step", fun:true};
const endpoint="https://ufxmtxyziymozszkoajw.supabase.co/functions/v1/study-buddy";
const tokenPattern=/^[0-9a-f]{64}$/;
export const buddyKey=(family:string)=>"homework-buddy-v1:"+family;

function isValid(config:BuddyConfig) {
  return config && typeof config.token==="string" && typeof config.tutor==="string" && tokenPattern.test(config.token) && dailyChoices.includes(config.daily)
    && minuteChoices.includes(config.minutes) && Object.hasOwn(tutorChoices,config.tutor) && typeof config.fun==="boolean";
}

export function loadBuddy(family:string):BuddyConfig|undefined {
  try {
    const value=JSON.parse(localStorage.getItem(buddyKey(family)) || "null");
    if (isValid(value)) return value;
  } catch { /* Disabled by default, including when storage is unavailable. */ }
}

// Do not send custom subject names, task descriptions, user-chosen names, dates,
// photos, scores, settings, or any raw domain object in an assistant request.
const subjects=["语文","数学","英语","科学","美术","音乐","阅读","体育"];
export function buddySubjects(tasks:{category:string;minutes:number}[]) {
  const totals=new Map<string,number>();
  for (const {category,minutes} of tasks) {
    const name=subjects.includes(category)?category:"其他";
    totals.set(name,(totals.get(name)??0)+Math.max(0,Math.round(minutes)||0));
  }
  return Array.from(totals,([name,minutes])=>({name,minutes}));
}

const errors:Record<string,string> = {
  unauthorized:"家庭识别码不正确，请核对后再试。",
  egg:"伙伴还没破壳，或成长记录已更新。请回首页同步后再试。",
  disabled:"这台设备尚未开启 AI 伙伴，请家长检查设置。",
  not_configured:"AI 服务尚未配置好，请家长检查 Supabase 设置。",
  daily_limit:"今天的聊天次数用完啦，明天再来吧！",
  rest:"聊天时间到了，休息 5 分钟再来吧。",
  slow_down:"先想一想，等两秒再问我吧。",
  invalid:"问题有点长或格式不对，试着换句话问吧。",
  timeout:"等得有点久了，待会儿再试吧。",
};
function checkParentAuth(code:string,deviceToken?:string) {
  if (code) {
    if (!/^[!-~]{16,128}$/.test(code) || /^sk[-_]/i.test(code)) throw new Error("请使用拍照识别的家庭识别码，不要输入 API Key。");
  } else if (typeof deviceToken!=="string" || !tokenPattern.test(deviceToken)) {
    throw new Error("请先配对设备或使用拍照识别的家庭识别码。");
  }
}

async function request(token:string, body:object, signal:AbortSignal, code?:string,deviceToken?:string) {
  const timeout=AbortSignal.timeout(28000);
  const failed="暂时连不上 AI 伙伴，请稍后再试。";
  try {
    const headers=new Headers({"Content-Type":"application/json"});
    if (token) headers.set("X-Buddy-Token",token);
    if (code) headers.set("X-OCR-Code",code);
    else if (deviceToken) headers.set("X-Device-Token",deviceToken);
    const result=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify(body),
      credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.any([signal,timeout])});
    const data=await result.json();
    if (!result.ok) {
      if (!code && deviceToken && data?.code==="unauthorized") throw new BuddyError("设备授权已失效，请重新配对。");
      const message=typeof data?.code==="string" && Object.hasOwn(errors,data.code) ? errors[data.code] : failed;
      throw new BuddyError(message);
    }
    return data;
  } catch (e) {
    if (e instanceof BuddyError) throw e;
    throw new BuddyError(timeout.aborted?errors.timeout:failed);
  }
}
class BuddyError extends Error {}

export async function saveBuddy(family:string, rules:BuddyRules, code:string, signal:AbortSignal,deviceToken?:string) {
  code=code.trim();
  checkParentAuth(code,deviceToken);
  const token=loadBuddy(family)?.token ?? Array.from(crypto.getRandomValues(new Uint8Array(32)),
    b=>b.toString(16).padStart(2,"0")).join("");
  const {daily,minutes,tutor,fun}=rules;
  const config={daily,minutes,tutor,fun,token};
  if (!isValid(config)) throw new Error("请检查所选的限制。");
  const data=await request(token,{action:"enable",rules:{daily,minutes,tutor,fun}},signal,code,deviceToken);
  if (data?.ok!==true) throw new Error("没有收到设置确认，请重试。");
  try { localStorage.setItem(buddyKey(family),JSON.stringify(config)); }
  catch { throw new Error("本机无法保存设置，请检查浏览器存储空间。"); }
  return config;
}

export async function disableBuddy(family:string, config:BuddyConfig, signal:AbortSignal) {
  const data=await request(config.token,{action:"disable"},signal);
  if (data?.ok!==true) throw new Error("关闭未确认，请重试。");
  localStorage.removeItem(buddyKey(family));
}

export type BuddyDraft = {category:string;title:string;plannedMinutes?:number};
type UsageCount = {calls:number;input:number;output:number;unknown:number};
export type BuddyUsageReport = {
  scope:"device"|"all"; today:UsageCount; month:UsageCount; days:(UsageCount & {date:string})[];
};

export async function fetchBuddyUsage(config:BuddyConfig|undefined,code:string,signal:AbortSignal,deviceToken?:string):Promise<BuddyUsageReport> {
  code=code.trim();
  const scope=code || deviceToken ? "all" : "device";
  if (scope==="all") checkParentAuth(code,deviceToken);
  else if (!config || !isValid(config)) throw new Error("请配对设备或用家庭识别码查看全部设备的用量。");
  const report=await request(scope==="all"?"":config!.token,{action:"usage",scope},signal,code,deviceToken);
  const valid=(row:UsageCount)=>row && [row.calls,row.input,row.output,row.unknown].every(n=>Number.isSafeInteger(n)&&n>=0)
    && row.unknown<=row.calls;
  if (report?.ok!==true || report.scope!==scope || !valid(report.today) || !valid(report.month) ||
    !Array.isArray(report.days) || report.days.length!==7 ||
    report.days.some((row:BuddyUsageReport["days"][number])=>!valid(row)||!/^\d{4}-\d\d-\d\d$/.test(row.date))) {
    throw new Error("暂时无法确认用量，请稍后刷新。");
  }
  const counts=({calls,input,output,unknown}:UsageCount)=>({calls,input,output,unknown});
  return {scope,today:counts(report.today),month:counts(report.month),
    days:report.days.map((row:BuddyUsageReport["days"][number])=>({...counts(row),date:row.date}))};
}

function pickDrafts(value:unknown):BuddyDraft[] {
  if (!Array.isArray(value) || value.length>8) throw new Error("没有识别出可靠的作业，请重新描述。");
  return value.map(item=>{
    const {title,category,plannedMinutes}=item??{};
    if (typeof title!=="string" || !title.trim() || [...title].length>100 || !(subjects.includes(category)||category==="其他") ||
      (plannedMinutes!==undefined && (!Number.isInteger(plannedMinutes)||plannedMinutes<1||plannedMinutes>1440))) {
      throw new Error("请核对科目、内容和分钟数，再试一次。");
    }
    return {title:title.trim(),category,plannedMinutes};
  });
}

export async function askBuddy(config:BuddyConfig,species:CompanionSpecies,ctx:BuddyContext,message:string,
  history:BuddyLine[], signal:AbortSignal, revision:string|undefined, draft=false):Promise<BuddyReply> {
  if (!revision || ctx.days<7) throw new Error(errors.egg);
  if (!isValid(config)) throw new Error(errors.disabled);
  if (!message.trim() || [...message].length>200) throw new Error(errors.invalid);
  const {minutes,done,pending,points,days,subjects,focus,wishGap}=ctx;
  const data=await request(config.token,{
    action:draft?"draft":"use",revision,species,message:message.trim(),
    history:draft?[]:history.slice(-4).map(({role,text})=>({role,text})),
    context:{minutes,done,pending,points,days,subjects:buddySubjects(subjects.map(({name,minutes})=>({category:name,minutes}))),focus,wishGap}
  },signal);
  if (typeof data?.text!=="string" || !data.text.trim() || [...data.text].length>150 ||
    !["smile","cheer","calm","think"].includes(data.mood) || !Number.isSafeInteger(data.remaining) ||
    !Number.isSafeInteger(data.seconds) || data.remaining<0 || data.seconds<0) {
    throw new Error("没有收到合适的回答，换个问题试试吧。");
  }
  const {text,mood,remaining,seconds}=data;
  if (draft && data.tasks) return {text,mood,remaining,seconds,tasks:pickDrafts(data.tasks)};
  return {text,mood,remaining,seconds};
}
