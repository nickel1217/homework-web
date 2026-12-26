import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../supabase/functions/homework-ocr/index.ts";

const origin = "https://nickel1217.github.io";
const config = {
  OCR_ACCESS_CODE: "demo-ocr-access-only",
  DEEPSEEK_API_KEY: "fake-deepseek",
  BAIDU_OCR_API_KEY: "fake-baidu",
  BAIDU_OCR_SECRET_KEY: "fake-secret",
};
const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 1);
const image = new File([png], "sample.png", { type: "image/png" });
const result = { category: "数学", title: "口算第32页", plannedMinutes: 12 };
const completion = (tasks, finish_reason = "stop") =>
  ({ choices: [{ finish_reason, message: { content: JSON.stringify({ tasks }) } }] });

async function run({ mode = "deepseek", file = image, check, method = "POST", headers, env, responses = [], signal } = {}) {
  const body = new FormData();
  body.set("mode", mode);
  if (check) body.set("check", "1");
  else if (file) body.set("image", file);
  const req = new Request("https://example.invalid/homework-ocr", {
    method, body: method === "POST" ? body : undefined, signal,
    headers: { Origin: origin, "X-OCR-Code": config.OCR_ACCESS_CODE, ...headers },
  });
  const calls = [];
  const response = await handle(req, name => ({ ...config, ...env })[name], async (url, init) => {
    calls.push({ url, ...init });
    init.signal.throwIfAborted();
    const data = responses[calls.length - 1];
    if (!data) throw new Error("unexpected request");
    return data instanceof Response ? data : Response.json(data);
  });
  const json = method === "OPTIONS" ? null : await response.json();
  return { calls, response, json };
}

test("preflight only allows the deployed site and local testing; no credentials or network needed", async () => {
  for (const value of [origin, "http://localhost:5173", "http://127.0.0.1:4193"]) {
    const { response, calls } = await run({ method: "OPTIONS", headers: { Origin: value, "X-OCR-Code": "" }, env: { OCR_ACCESS_CODE: "" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), value);
    assert.match(response.headers.get("access-control-allow-headers"), /x-ocr-code/i);
    assert.equal(calls.length, 0);
  }
  const { response } = await run({ method: "OPTIONS", headers: { Origin: origin + ".invalid" } });
  assert.equal(response.status, 403);
  assert.equal(response.headers.has("access-control-allow-origin"), false);
});

test("configuration probe checks mode, family access and relevant secrets without provider calls", async () => {
  for (const mode of ["deepseek", "dual"]) {
    const { calls, json } = await run({ check: true, mode, env: mode === "deepseek" ? { BAIDU_OCR_API_KEY: "" } : {} });
    assert.deepEqual(json, { ready: true, mode });
    assert.equal(calls.length, 0);
  }
  for (const [options, code] of [
    [{ method: "GET" }, "method_not_allowed"],
    [{ env: { OCR_ACCESS_CODE: "short" } }, "not_configured"],
    [{ env: { OCR_ACCESS_CODE: "access code has spaces" } }, "not_configured"],
    [{ env: { OCR_ACCESS_CODE: "sk-not-an-access-code" } }, "not_configured"],
    [{ env: { OCR_ACCESS_CODE: "SK_not_an_access_code" } }, "not_configured"],
    [{ headers: { "X-OCR-Code": "" } }, "unauthorized"],
    [{ headers: { "X-OCR-Code": "wrong-code" } }, "unauthorized"],
    [{ env: { DEEPSEEK_API_KEY: "" } }, "deepseek_not_configured"],
    [{ mode: "dual", env: { BAIDU_OCR_SECRET_KEY: "" } }, "baidu_not_configured"],
    [{ mode: "baidu" }, "bad_request"],
  ]) {
    const { calls, json, response } = await run({ check: true, ...options });
    assert.equal(json.code, code);
    assert.equal(response.ok, false);
    assert.equal(calls.length, 0);
  }
});

test("reject empty, disguised or oversized files before any paid call", async () => {
  for (const [file, code] of [
    [null, "bad_request"],
    [new File(["not a photo"], "image.gif", { type: "image/gif" }), "unsupported_image"],
    [new File([png], "image.jpg", { type: "image/jpeg" }), "unsupported_image"],
    [new File([new Uint8Array(6 * 1024 * 1024 + 1)], "large.jpg"), "image_too_large"],
    [new File([new Uint8Array(7 * 1024 * 1024)], "large.jpg"), "image_too_large"],
  ]) {
    const headers = file ? { "Content-Length": String(file.size + 256) } : {};
    const { calls, json } = await run({ file, headers });
    assert.equal(json.code, code);
    assert.equal(calls.length, 0);
  }
});

test("DeepSeek-only mode sends just the picture, whitelists drafts and preserves uncertainty", async () => {
  const expected = { ...result, review: "核对页码" };
  const { calls, json, response } = await run({
    responses: [completion([{ ...expected, rewardPoints: 999, id: "overwrite", status: "completed" }])],
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(json, { mode: "deepseek", tasks: [expected] });
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.equal(call.url, "https://api.deepseek.com/chat/completions");
  assert.equal(call.headers.Authorization, "Bearer fake-deepseek");
  assert.doesNotMatch(call.body, /sample.png|fake-|demo-ocr/);
  assert.equal(call.redirect, "error");
  const body = JSON.parse(call.body);
  assert.equal(body.model, "deepseek-flash");
  assert.equal(body.response_format.type, "json_object");
  assert.equal(body.messages[1].content[1].image_url.url, "data:image/png;base64," + Buffer.from(png).toString("base64"));
  assert.equal(body.messages[1].content[1].image_url.detail, "high");
});

const baidu = [{ access_token: "fake-token" }, { words_result: [{ words: "数学" }, { words: "口算第３３页" }] }];

test("dual mode compares handwriting against the actual photo; uncorroborated numbers request review", async () => {
  const { calls, json } = await run({ mode: "dual", responses: [...baidu, completion([result, { ...result, title: "订正第33页" }])] });
  assert.equal(calls.length, 3);
  assert.match(calls[0].url, /baidubce.com\/oauth/);
  assert.match(calls[1].url, /handwriting/);
  assert.equal(calls[1].body.get("image"), Buffer.from(png).toString("base64"));
  assert.match(calls[2].body, /image\/png/);
  assert.doesNotMatch(calls[2].body, /fake-|demo-ocr/);
  assert.match(JSON.parse(calls[2].body).messages[1].content[0].text, /口算第３３页/);
  assert.equal(json.mode, "dual");
  assert.equal(json.referenceText, "数学\n口算第３３页");
  assert.match(json.tasks[0].review, /数字/);
  assert.equal(json.tasks[1].review, undefined);
});

test("no fallback to a different mode, provider error disclosures, or incomplete responses", async () => {
  const failure = () => new Response("private provider response", { status: 429 });
  for (const [mode, responses, code] of [
    ["deepseek", [failure()], "deepseek_failed"],
    ["deepseek", [completion([result], "length")], "invalid_result"],
    ["deepseek", [completion([{ ...result, plannedMinutes: -1 }])], "invalid_result"],
    ["deepseek", [completion([result, { title: "" }])], "invalid_result"],
    ["deepseek", [completion(Array(41).fill(result))], "invalid_result"],
    ["deepseek", [{ choices: [{ finish_reason: "stop", message: { content: " " } }] }], "invalid_result"],
    ["dual", [failure()], "baidu_failed"],
    ["dual", [baidu[0], { words_result: [] }], "baidu_failed"],
    ["dual", [...baidu, failure()], "deepseek_failed"],
  ]) {
    const { response, json, calls } = await run({ mode, responses });
    assert.equal(calls.length, responses.length);
    assert.equal(response.ok, false);
    assert.equal(json.code, code);
    assert.deepEqual(Object.keys(json).sort(), ["code", "error"]);
    assert.doesNotMatch(json.error, /fake-|demo-ocr|private provider response/);
  }
  const { json } = await run({ signal: AbortSignal.abort() });
  assert.equal(json.code, "timeout");
});
