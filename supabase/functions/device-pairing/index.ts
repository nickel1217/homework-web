import { accessCode, allowedOrigin, deviceRpc, hex, isToken, readJson, type Env } from "../_shared/device.ts";

// The QR contains a nonce, not the household code. A new device chooses its
// own independent credential; the RPC consumes the ticket in one transaction.
export async function handle(request: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const origin = request.headers.get("origin") || "";
  const headers = new Headers({
    "Cache-Control": "no-store", "Vary": "Origin",
    "Access-Control-Allow-Headers": "content-type,x-ocr-code,x-device-token",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  if (allowedOrigin(origin)) headers.set("Access-Control-Allow-Origin", origin);
  const send = (body: unknown, status = 200) => Response.json(body, { status, headers });
  const fail = (code: string, status = 400) => send({ code }, status);
  if (origin && !allowedOrigin(origin)) return fail("forbidden", 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return fail("invalid", 405);
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail("invalid");
  try {
    const code = accessCode(env);
    if (!code) return fail("not_configured", 503);
    const data = await readJson(request, 4096);
    const action = data?.action;
    const device = request.headers.get("X-Device-Token");
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
    if (action === "revoke") {
      if (!isToken(device)) return fail("unauthorized", 401);
      const result = await deviceRpc(env, fetcher, signal, code, { action, device });
      if (result?.ok === true) return send({ ok: true });
      return result?.code === "unauthorized" ? fail("unauthorized", 401) : fail("unavailable", 503);
    }
    if (!["create", "status", "cancel", "redeem"].includes(action)) return fail("invalid");
    if (action !== "redeem" && request.headers.get("X-OCR-Code") !== code) return fail("unauthorized", 401);
    const family = data.family;
    if (typeof family !== "string" || !family || family.length > 512 || family.trim() !== family) return fail("invalid");
    const ticket = action === "create" ? hex(crypto.getRandomValues(new Uint8Array(32))) : data.ticket;
    if (!isToken(ticket)) return fail("invalid");
    if (action === "redeem" && (!isToken(device) || device === ticket)) return fail("invalid");
    const result = await deviceRpc(env, fetcher, signal, code, action === "redeem"
      ? { action, family, ticket, device: device! }
      : { action, family, ticket });
    if (result?.ok !== true) {
      if (result?.code === "expired") return fail("expired", 410);
      if (result?.code === "wrong_family") return fail("wrong_family", 409);
      return fail("unavailable", 503);
    }
    if (action === "create") return send({ ok: true, ticket, expiresIn: 300 });
    if (action === "status") {
      if (!["pending", "used", "expired"].includes(result.state)) return fail("unavailable", 503);
      return send({ ok: true, state: result.state });
    }
    return send({ ok: true });
  } catch {
    return fail("unavailable", 503);
  }
}

type Runtime = { env: { get: Env }; serve: (callback: (req: Request) => Promise<Response>) => void };
const runtime = (globalThis as { Deno?: Runtime }).Deno;
if (runtime) runtime.serve(req => handle(req, name => runtime.env.get(name)));
