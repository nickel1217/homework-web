import { draftBlock, draftMessages, parseDrafts } from "./drafts.ts";
import { messagesFor, parseInput, preflight, safeReply, type BuddyInput, type BuddyRules } from "./policy.ts";

type Env = (name: string) => string | undefined;
const allowedOrigin = (s: string) => s === "https://nickel1217.github.io" || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(s);
const tokenPattern = /^[0-9a-f]{64}$/;
const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const dailyLimits = [5,10,20,30,50,80,100,150,200];
const sessionLimits = [5,10,15,20,30];

function rules(value: unknown): BuddyRules | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { tutor, fun } = value as BuddyRules;
  if (!["off", "hint", "step", "explain"].includes(tutor) || typeof fun !== "boolean") return null;
  return {tutor, fun};
}

async function readJson(message: Request | Response, maxBytes: number) {
  if (!message.body || Number(message.headers.get("content-length")) > maxBytes) return null;
  let size = 0;
  const bytes = message.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > maxBytes) controller.error(new Error("oversized"));
      else controller.enqueue(chunk);
    },
  }));
  return new Response(bytes).json().catch(()=>null);
}

function usageCounts(row:Record<string,number>) {
  const {calls,input,output,unknown}=row;
  if (![calls,input,output,unknown].every(n=>Number.isSafeInteger(n) && n>=0) || unknown>calls) throw new Error();
  return {calls,input,output,unknown};
}

async function fingerprint(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
}

// Only quota and metering RPCs are available. Neither prompts nor generated
// content are ever written to them. Never use a request-provided service URL.
async function rpc(env: Env, fetcher: typeof fetch, signal: AbortSignal, name:"gate"|"meter", params:object) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const host = env("SUPABASE_URL");
  if (!key || !host) return null;
  const result = await fetcher(host + "/rest/v1/rpc/study_buddy_" + name, {
    method: "POST", signal, redirect: "error",
    headers: {"Content-Type":"application/json", apikey:key, Authorization:"Bearer "+key},
    body: JSON.stringify(params),
  });
  return result.ok ? readJson(result,4096) : null;
}

type Meter = (params:object,signal?:AbortSignal)=>ReturnType<typeof rpc>;

async function answer(fetcher: typeof fetch, signal: AbortSignal, key: string, input: BuddyInput, settings: BuddyRules,
  draft:boolean, meter:Meter) {
  const blocked = draft ? draftBlock(input) : preflight(input, settings);
  if (blocked) return blocked;
  if ((await meter({p_action:"begin",p_kind:draft?"draft":"chat"}))?.ok!==true) return null;
  const result = await fetcher("https://api.deepseek.com/chat/completions", {
    method:"POST", signal, redirect:"error",
    headers: {"Content-Type":"application/json", Authorization:"Bearer "+key},
    body: JSON.stringify({
      model:"deepseek-flash", thinking:{type:"disabled"}, response_format:{type:"json_object"},
      max_tokens:draft?900:320, temperature:draft?0:0.55, messages:draft?draftMessages(input):messagesFor(input,settings),
    }),
  });
  if (!result.ok) return null;
  const data = await readJson(result,64*1024);
  const {prompt_tokens:prompt,completion_tokens:completion} = data?.usage ?? {};
  // Account for paid output even when it is incomplete or rejected. If the
  // provider omits usage or the update fails, the parent sees “未确认”.
  if ([prompt,completion].every(n=>Number.isSafeInteger(n) && n>=0 && n<=10000000)) {
    for (let attempt=0;attempt<2;attempt++) {
      const saved=await meter({p_action:"finish",p_input:prompt,p_output:completion},AbortSignal.timeout(1900)).catch(()=>null);
      if (saved?.ok) break;
    }
  }
  const first = data?.choices?.[0];
  if (first?.finish_reason!=="stop" || first.message?.tool_calls || typeof first.message?.content!=="string") return null;
  if (draft) {
    const tasks=parseDrafts(first.message.content,input.message);
    return tasks.length
      ? {tasks,text:"整理了 "+tasks.length+" 项作业。请核对，确认后才会加入计划。",mood:"smile"}
      : {text:"没能整理出可靠的作业清单，请按「数学口算20题，语文读课文10分钟」这样的格式再试一次。",mood:"think"};
  }
  return safeReply(first.message.content,input,settings);
}

export async function handle(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const origin = request.headers.get("origin") || "";
  const headers = new Headers({
    "Cache-Control":"no-store","Vary":"Origin",
    "Access-Control-Allow-Headers":"content-type,x-ocr-code,x-buddy-token",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
  });
  if (allowedOrigin(origin)) headers.set("Access-Control-Allow-Origin",origin);
  const send = (body:unknown,status=200)=>Response.json(body,{status,headers});
  const fail = (code:string,status=400)=>send({code},status);
  if (origin && !allowedOrigin(origin)) return fail("forbidden",403);
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  if (request.method!=="POST") return fail("invalid",405);
  if (request.headers.get("content-type")?.split(";")[0].trim()!=="application/json") return fail("invalid");
  const token = request.headers.get("x-buddy-token") || "";
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(24000)]);
  try {
    const data = await readJson(request,12288);
    const action = data?.action;
    const all = action==="usage" && data.scope==="all";
    if (!all && !tokenPattern.test(token)) return fail("disabled",401);
    if (!["enable","use","disable","usage","draft"].includes(action)) return fail("invalid");
    if (action==="enable" || all) {
      const code = env("OCR_ACCESS_CODE");
      if (!code || !/^[!-~]{16,128}$/.test(code) || /^sk[-_]/i.test(code)) return fail("not_configured",503);
      if (request.headers.get("x-ocr-code")!==code) return fail("unauthorized",401);
    }
    const hash=all ? null : await fingerprint(token);
    if (action==="usage") {
      if (!all && data.scope!=="device") return fail("invalid");
      const usage=await rpc(env,fetcher,signal,"meter",{p_action:"usage",p_token:hash});
      if (usage?.code==="disabled") return fail("disabled",403);
      if (usage?.ok!==true || usage.scope!==data.scope || !Array.isArray(usage.days) || usage.days.length!==7) return fail("unavailable",503);
      const days=usage.days.map((item:{date:string}&Record<string,number>)=>{
        if (typeof item.date!=="string" || !/^\d{4}-\d\d-\d\d$/.test(item.date)) throw new Error();
        return {...usageCounts(item),date:item.date};
      });
      return send({ok:true,scope:usage.scope,today:usageCounts(usage.today),month:usageCounts(usage.month),days});
    }
    let settings = null;
    if (action==="enable") {
      const policy = rules(data.rules);
      if (!policy || !dailyLimits.includes(data.rules.daily) || !sessionLimits.includes(data.rules.minutes)) return fail("invalid");
      settings = {...policy,daily:data.rules.daily,minutes:data.rules.minutes};
    }
    const use=action==="use" || action==="draft";
    const input=use?parseInput(data):null;
    if (use && !input) return fail("invalid");
    if (input) {
      if (input.context.days<7 || typeof data.revision!=="string" ||
          !uuid.test(data.revision)) return fail("egg",403);
      settings={revision:data.revision};
    }
    const key = env("DEEPSEEK_API_KEY")?.trim();
    if (!key && action!=="disable") return fail("not_configured",503);
    const auth = await rpc(env,fetcher,signal,"gate",{p_action:use?"use":action,p_token:hash,p_rules:settings});
    if (auth?.ok!==true) {
      if (auth?.code==="disabled" || auth?.code==="egg") return fail(auth.code,403);
      if (["daily_limit","rest","slow_down"].includes(auth?.code)) return fail(auth.code,429);
      return fail("unavailable",503);
    }
    if (!input || !key) return send({ok:true});
    const policy = rules(auth);
    if (!policy || !Number.isSafeInteger(auth.remaining) || auth.remaining<0 || auth.remaining>=200 ||
        !Number.isSafeInteger(auth.seconds) || auth.seconds<1 || auth.seconds>1800 ||
        typeof auth.requestId!=="string" || !uuid.test(auth.requestId)) return fail("unavailable",503);
    const meter:Meter=(params,timeout=signal)=>rpc(env,fetcher,timeout,"meter",{p_token:hash,p_request:auth.requestId,...params});
    const reply = await answer(fetcher,signal,key,input,policy,action==="draft",meter);
    if (!reply) return fail("unavailable",502);
    return send({...reply,remaining:auth.remaining,seconds:auth.seconds});
  } catch {
    return fail(signal.aborted?"timeout":"unavailable",signal.aborted?504:503);
  }
}

type Runtime = {env:{get:Env};serve:(cb:(req:Request)=>Promise<Response>)=>void};
const runtime = (globalThis as {Deno?:Runtime}).Deno;
if (runtime) runtime.serve(req=>handle(req, name=>runtime.env.get(name)));
