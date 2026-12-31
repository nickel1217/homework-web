// Shared only by Edge Functions. Client credentials never go to PostgREST.
export type Env = (name: string) => string | undefined;
export const allowedOrigin = (origin: string) =>
  origin === "https://nickel1217.github.io" || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);

export function accessCode(env: Env) {
  const code = env("OCR_ACCESS_CODE");
  return code && /^[!-~]{16,128}$/.test(code) && !/^sk[-_]/i.test(code) ? code : null;
}

export const isToken = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
export const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

async function fingerprint(kind: string, value: string) {
  const input = new TextEncoder().encode("homework-device-v1:" + kind + ":" + value);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", input)));
}

export async function readJson(message: Request | Response, maxBytes: number) {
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

type Action =
  | { action: "check" | "revoke"; device: string }
  | { action: "create" | "cancel" | "status"; family: string; ticket: string }
  | { action: "redeem"; family: string; ticket: string; device: string };

export async function deviceRpc(env: Env, fetcher: typeof fetch, signal: AbortSignal, code: string, args: Action) {
  const host = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!host || !key) return null;
  const body = {
    p_action: args.action,
    p_owner: await fingerprint("owner", code),
    p_family: "family" in args ? await fingerprint("family", args.family) : null,
    p_ticket: "ticket" in args ? await fingerprint("ticket", args.ticket) : null,
    p_device: "device" in args ? await fingerprint("device", args.device) : null,
  };
  const result = await fetcher(host + "/rest/v1/rpc/device_pairing", {
    method: "POST", redirect: "error", signal,
    headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
    body: JSON.stringify(body),
  });
  return result.ok ? readJson(result, 1024) : null;
}

// A paired device can authorize OCR, enable the buddy or see the usage report.
// It cannot issue new tickets. A supplied manual code must be valid on its own.
export async function authorized(request: Request, env: Env, fetcher: typeof fetch, code: string) {
  const direct = request.headers.get("X-OCR-Code");
  if (direct !== null) return direct === code;
  const device = request.headers.get("X-Device-Token");
  if (!isToken(device)) return false;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  const result = await deviceRpc(env, fetcher, signal, code, { action: "check", device });
  if (result?.ok === true) return true;
  if (result?.code === "unauthorized") return false;
  throw new Error("Device check unavailable");
}
