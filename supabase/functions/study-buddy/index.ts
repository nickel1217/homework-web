import { messagesFor, parseInput, preflight, safeReply, type BuddyInput, type BuddyRules } from "./policy.ts";

type Env = (name: string) => string | undefined;
const allowedOrigin = (s: string) => s === "https://nickel1217.github.io" || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(s);
const tokenPattern = /^[0-9a-f]{64}$/;
const dailyLimits = [5, 10, 20, 30];
const sessionLimits = [5, 10, 15];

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

async function fingerprint(token: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
}

// The only database call in the assistant. Neither model output nor messages
// participate in table/function selection, authentication or quota decisions.
async function gate(env: Env, fetcher: typeof fetch, signal: AbortSignal, action: string, token: string, settings: unknown) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const host = env("SUPABASE_URL");
  if (!key || !host) return null;
  const result = await fetcher(host + "/rest/v1/rpc/study_buddy_gate", {
    method: "POST", signal, redirect: "error",
    headers: {"Content-Type":"application/json", apikey:key, Authorization:"Bearer "+key},
    body: JSON.stringify({p_action:action,p_token:await fingerprint(token),p_rules:settings}),
  });
  return result.ok ? readJson(result,4096) : null;
}

async function answer(fetcher: typeof fetch, signal: AbortSignal, key: string, input: BuddyInput, settings: BuddyRules) {
  const blocked = preflight(input, settings);
  if (blocked) return blocked;
  const result = await fetcher("https://api.deepseek.com/chat/completions", {
    method:"POST", signal, redirect:"error",
    headers: {"Content-Type":"application/json", Authorization:"Bearer "+key},
    body: JSON.stringify({
      model:"deepseek-flash", thinking:{type:"disabled"}, response_format:{type:"json_object"},
      max_tokens:320, temperature:0.55, messages:messagesFor(input,settings),
    }),
  });
  if (!result.ok) return null;
  const data = await readJson(result,64*1024);
  const first = data?.choices?.[0];
  if (first?.finish_reason!=="stop" || first.message?.tool_calls || typeof first.message?.content!=="string") return null;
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
  if (!tokenPattern.test(token)) return fail("disabled",401);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(24000)]);
  try {
    const data = await readJson(request,12288);
    const action = data?.action;
    if (action!=="enable" && action!=="use" && action!=="disable") return fail("invalid");
    let settings = null;
    if (action==="enable") {
      const code = env("OCR_ACCESS_CODE");
      if (!code || !/^[!-~]{16,128}$/.test(code) || /^sk[-_]/i.test(code)) return fail("not_configured",503);
      if (request.headers.get("x-ocr-code")!==code) return fail("unauthorized",401);
      const policy = rules(data.rules);
      if (!policy || !dailyLimits.includes(data.rules.daily) || !sessionLimits.includes(data.rules.minutes)) return fail("invalid");
      settings = {...policy,daily:data.rules.daily,minutes:data.rules.minutes};
    }
    const input = action==="use" ? parseInput(data) : null;
    if (action==="use" && !input) return fail("invalid");
    const key = env("DEEPSEEK_API_KEY")?.trim();
    if (!key && action!=="disable") return fail("not_configured",503);
    const auth = await gate(env,fetcher,signal,action,token,settings);
    if (auth?.ok!==true) {
      if (auth?.code==="disabled") return fail("disabled",403);
      if (["daily_limit","rest","slow_down"].includes(auth?.code)) return fail(auth.code,429);
      return fail("unavailable",503);
    }
    if (!input || !key) return send({ok:true});
    const policy = rules(auth);
    if (!policy || !Number.isSafeInteger(auth.remaining) || auth.remaining<0 || auth.remaining>=30 ||
        !Number.isSafeInteger(auth.seconds) || auth.seconds<1 || auth.seconds>900) return fail("unavailable",503);
    const reply = await answer(fetcher,signal,key,input,policy);
    if (!reply) return fail("unavailable",502);
    return send({text:reply.text,mood:reply.mood,remaining:auth.remaining,seconds:auth.seconds});
  } catch {
    return fail(signal.aborted?"timeout":"unavailable",signal.aborted?504:503);
  }
}

type Runtime = {env:{get:Env};serve:(cb:(req:Request)=>Promise<Response>)=>void};
const runtime = (globalThis as {Deno?:Runtime}).Deno;
if (runtime) runtime.serve(req=>handle(req, name=>runtime.env.get(name)));
