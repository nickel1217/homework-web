import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_OCR_URL, DEFAULT_OCR_PROXY_URL, checkOcr, loadOcrPreferences, saveOcrPreferences, recognizeHomework,
} from "../src/ocr.ts";

const accessCode = "test-only-family-code";
const config = { mode: "deepseek", accessCode, proxyUrl: "https://example.invalid/baidu" };

test("start in DeepSeek, migrate only the legacy proxy address and isolate local access by family", t => {
  const old = JSON.stringify({ mode: "proxy", proxyUrl: config.proxyUrl, apiKey: "discard" });
  const storage = new Map([["homework-web-local-ocr", old]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  assert.deepEqual(loadOcrPreferences("home"), { ...config, accessCode: "" });
  saveOcrPreferences("home", { ...config, mode: "dual", apiKey: "ignore" });
  assert.deepEqual(loadOcrPreferences("home"), { ...config, mode: "dual" });
  assert.equal(loadOcrPreferences("other").accessCode, "");
  assert.throws(() => saveOcrPreferences("home", { ...config, accessCode: "sk-" + accessCode }), /API Key/);
  assert.equal(saveOcrPreferences("other", { mode: "baidu", accessCode: "", proxyUrl: "" }).proxyUrl, DEFAULT_OCR_PROXY_URL);
  assert.equal(loadOcrPreferences("other").mode, "baidu");
});

test("check-only never includes an image, never follows AI redirects or shares the code with Baidu", async t => {
  const { signal } = new AbortController();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url, ...init });
    return Response.json({ mode: "deepseek", ready: true });
  });
  await checkOcr(config, signal);
  await checkOcr({ ...config, mode: "baidu" }, signal);
  await assert.rejects(checkOcr({ ...config, accessCode: "" }, signal), /识别码/);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, AI_OCR_URL);
  assert.equal(calls[0].redirect, "error");
  assert.equal(calls[0].headers["X-OCR-Code"], accessCode);
  assert.deepEqual([...calls[0].body], [["mode", "deepseek"], ["check", "1"]]);
  assert.deepEqual(calls[1], { url: config.proxyUrl, method: "OPTIONS", signal });
});

test("a failed AI check does not leak provider errors, switch providers or start an upload", async t => {
  const fetcher = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ code: "deepseek_failed", error: "private information" }, { status: 502 }));
  await assert.rejects(checkOcr(config, new AbortController().signal), error =>
    /DeepSeek/.test(error.message) && !error.message.includes("private"));
  await assert.rejects(recognizeHomework(new File(["x"], "x.jpg"), "dual", { ...config, accessCode: "" }), /识别码/);
  assert.equal(fetcher.mock.callCount(), 1);
});
