import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_OCR_URL, DEFAULT_OCR_PROXY_URL, checkOcr, loadOcrPreferences, saveOcrPreferences, recognizeHomework,
  clearDeviceAuthorization, ocrStorageKey,
} from "../src/ocr.ts";

const accessCode = "test-only-family-code";
const config = { mode: "deepseek", accessCode, proxyUrl: "https://example.invalid/baidu" };
const deviceToken = "5f".repeat(32);
const paired = { ...config, accessCode: "", deviceToken };

function localPreferences(t) {
  const storage = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  return storage;
}

test("start in DeepSeek, migrate only the legacy proxy address and isolate local access by family", t => {
  const storage = localPreferences(t);
  storage.set("homework-web-local-ocr", JSON.stringify({ mode: "proxy", proxyUrl: config.proxyUrl, apiKey: "discard", deviceToken }));
  assert.deepEqual(loadOcrPreferences("home"), { ...config, accessCode: "" });
  saveOcrPreferences("home", { ...config, mode: "dual", apiKey: "ignore" });
  assert.deepEqual(loadOcrPreferences("home"), { ...config, mode: "dual" });
  assert.equal(loadOcrPreferences("other").accessCode, "");
  assert.throws(() => saveOcrPreferences("home", { ...config, accessCode: "sk-" + accessCode }), /API Key/);
  assert.equal(saveOcrPreferences("other", { mode: "baidu", accessCode: "", proxyUrl: "" }).proxyUrl, DEFAULT_OCR_PROXY_URL);
  assert.equal(loadOcrPreferences("other").mode, "baidu");
});

test("paired authorization stays local to its family, survives mode changes, and clears independently", t => {
  const storage = localPreferences(t);
  const saved = saveOcrPreferences("tablet", paired);
  assert.deepEqual(saved, paired);
  assert.deepEqual(loadOcrPreferences("tablet"), paired);
  assert.equal(loadOcrPreferences("different").deviceToken, undefined);
  for (const mode of ["baidu", "dual"]) {
    saveOcrPreferences("tablet", { ...saved, mode });
    assert.deepEqual(loadOcrPreferences("tablet"), { ...paired, mode });
  }
  const cleared = { ...config, mode: "dual", accessCode: "" };
  assert.deepEqual(clearDeviceAuthorization("tablet"), cleared);
  assert.deepEqual(loadOcrPreferences("tablet"), cleared);
  assert.equal(storage.get(ocrStorageKey("tablet")).includes(deviceToken), false);
  assert.deepEqual(saveOcrPreferences("desktop", { ...config, deviceToken }), config);
  assert.deepEqual(clearDeviceAuthorization("desktop"), config);
  assert.equal(storage.get(ocrStorageKey("desktop")).includes(deviceToken), false);
  for (const invalid of ["bad", "5f".repeat(31), deviceToken.toUpperCase(), [deviceToken]]) {
    storage.set(ocrStorageKey("tablet"), JSON.stringify({ ...paired, deviceToken: invalid }));
    assert.equal(loadOcrPreferences("tablet").deviceToken, undefined);
    assert.throws(() => saveOcrPreferences("tablet", { ...paired, deviceToken: invalid }), /配对/);
  }
});

test("paired checks use only the fixed edge, manual code takes priority, and invalid authorization is not forwarded", async t => {
  const signal = new AbortController().signal;
  const fetcher = t.mock.method(globalThis, "fetch", async (_, init) =>
    Response.json({ mode: init.body?.get("mode"), ready: true }));
  await checkOcr(paired, signal);
  await checkOcr({ ...paired, mode: "dual" }, signal);
  for (const call of fetcher.mock.calls) {
    const [url, init] = call.arguments;
    assert.equal(url, AI_OCR_URL);
    assert.deepEqual(init.headers, { "X-Device-Token": deviceToken });
    assert.equal(init.redirect, "error");
    assert.deepEqual([...init.body.keys()], ["mode", "check"]);
  }
  await checkOcr({ ...config, deviceToken }, signal);
  assert.deepEqual(fetcher.mock.calls.at(-1).arguments[1].headers, { "X-OCR-Code": accessCode });
  await checkOcr({ ...paired, mode: "baidu" }, signal);
  assert.deepEqual(fetcher.mock.calls.at(-1).arguments, [config.proxyUrl, {method: "OPTIONS", signal}]);
  await assert.rejects(checkOcr({ ...paired, accessCode: "sk-" + accessCode }, signal), /API Key/);
  await assert.rejects(checkOcr({ ...paired, deviceToken: "short" }, signal), /识别码|授权/);
  assert.equal(fetcher.mock.callCount(), 4);
  fetcher.mock.mockImplementationOnce(async () => Response.json({code:"unauthorized"}, {status:401}));
  await assert.rejects(checkOcr(paired, signal), /重新配对/);
});

test("uploads send paired credentials only for DeepSeek and dual, never through the custom proxy", async t => {
  const image = new File(["image"], "source.jpg", {type: "image/jpeg"});
  const canvas = {
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob: fn => fn(new Blob(["rendered"])),
  };
  for (const [key, value] of Object.entries({
    Image: class { naturalWidth = 5; naturalHeight = 5; async decode() {} },
    document: {createElement: () => canvas},
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {configurable: true, value});
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const fetcher = t.mock.method(globalThis, "fetch", async (_, init) =>
    Response.json({mode:init.body.get("mode"), tasks:[{title:"口算", category:"数学"}], referenceText:"口算"}));
  for (const mode of ["dual", "deepseek", "baidu"]) {
    await recognizeHomework(image, mode, paired, []);
    const [url, init] = fetcher.mock.calls.at(-1).arguments;
    if (mode === "baidu") {
      assert.equal(url, config.proxyUrl);
      assert.equal(init.headers, undefined);
      assert.deepEqual([...init.body.keys()], ["image"]);
    } else {
      assert.equal(url, AI_OCR_URL);
      assert.deepEqual(init.headers, {"X-Device-Token": deviceToken});
      assert.deepEqual([...init.body.keys()], ["mode", "image"]);
      assert.equal(init.redirect, "error");
    }
  }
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
