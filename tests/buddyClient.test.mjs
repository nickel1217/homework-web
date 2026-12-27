import test from "node:test";
import assert from "node:assert/strict";
import {
  askBuddy, buddyKey, buddySubjects, defaultBuddy, disableBuddy, loadBuddy, saveBuddy,
} from "../src/buddy.ts";

const code = "test-family-code-123";
const sample = { ...defaultBuddy, token: "a".repeat(64) };
const context = {
  minutes: 27, done: 2, pending: 1, days: 30, focus: true, points: 35, wishGap: 15,
  subjects: [{ name: "数学", minutes: 15 }],
};
const reply = { text: "可以先圈出已知条件。", mood: "think", seconds: 598, remaining: 19 };
const signal = new AbortController().signal;

// No real storage or network, including on the failure paths.
function setup(t) {
  const store = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  return { store, fetch };
}

test("AI chat is opt-in and stays disabled on invalid, missing or inaccessible storage", async t => {
  const { store, fetch } = setup(t);
  assert.equal(loadBuddy("home"), undefined);
  for (const raw of ["not json", "null", ...[
    { token: "invalid" }, { token: undefined }, { daily: 1000 }, { minutes: -1 },
    { tutor: "__proto__" }, { fun: "false" }, { token: [sample.token] }, { tutor: ["step"] },
  ].map(change => JSON.stringify({ ...sample, ...change }))]) {
    store.set(buddyKey("home"), raw);
    assert.equal(loadBuddy("home"), undefined);
  }
  t.mock.method(localStorage, "getItem", () => { throw new Error("private window"); });
  assert.equal(loadBuddy("home"), undefined);
  await assert.rejects(askBuddy(undefined, "fox", context, "你好", [], signal), /尚未开启/);
  for (const invalid of ["", "short", "sk-" + code, "SK_" + code]) {
    await assert.rejects(saveBuddy("home", defaultBuddy, invalid, signal), /家庭识别码/);
  }
  await assert.rejects(saveBuddy("home", { ...defaultBuddy, daily: -1 }, code, signal), /限制/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("consent and revocation require confirmation, isolate families, and never persist the parent code", async t => {
  const { store, fetch } = setup(t);
  fetch.mock.mockImplementationOnce(async () => Response.json({ ok: false }));
  await assert.rejects(saveBuddy("home", defaultBuddy, code, signal), /确认/);
  assert.equal(store.size, 0);
  const home = await saveBuddy("home", { ...defaultBuddy, childName: "private" }, code, signal);
  assert.match(home.token, /^[a-f0-9]{64}$/);
  assert.deepEqual(loadBuddy("home"), { ...defaultBuddy, token: home.token });
  assert.equal(loadBuddy("other"), undefined);
  const [, enable] = fetch.mock.calls.at(-1).arguments;
  assert.equal(enable.headers.get("X-OCR-Code"), code);
  assert.equal(enable.headers.get("X-Buddy-Token"), home.token);
  assert.deepEqual(JSON.parse(enable.body), { action: "enable", rules: defaultBuddy });
  const other = await saveBuddy("other", defaultBuddy, code, signal);
  assert.notEqual(other.token, home.token);
  const changed = await saveBuddy("home", { ...defaultBuddy, daily: 5, tutor: "off", fun: false }, code, signal);
  assert.equal(changed.token, home.token);
  assert.deepEqual(loadBuddy("home"), changed);
  fetch.mock.mockImplementationOnce(async () => Response.json({ ok: false }));
  await assert.rejects(disableBuddy("home", changed, signal), /确认/);
  assert.deepEqual(loadBuddy("home"), changed);
  await disableBuddy("home", changed, signal);
  const [, disable] = fetch.mock.calls.at(-1).arguments;
  assert.equal(disable.headers.has("X-OCR-Code"), false);
  assert.equal(disable.headers.get("X-Buddy-Token"), home.token);
  assert.deepEqual(JSON.parse(disable.body), { action: "disable" });
  assert.equal(loadBuddy("home"), undefined);
  assert.deepEqual(loadBuddy("other"), other);
});

test("learning summary combines custom subjects anonymously and omits task details", () => {
  assert.deepEqual(buddySubjects([
    { category: "数学", minutes: 7.6, title: "private" },
    { category: "某小学三年级", minutes: 2.1 },
    { category: "数学", minutes: 5 },
    { category: "家教姓名", minutes: 4 },
    { category: "英语", minutes: -5 },
  ]), [{ name: "数学", minutes: 13 }, { name: "其他", minutes: 6 }, { name: "英语", minutes: 0 }]);
});

test("chat sends only approved fields and last four messages; model extras cannot trigger actions", async t => {
  const { store, fetch } = setup(t);
  const history = Array.from({ length: 6 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user", text: "对话" + i, detail: "private",
  }));
  const extra = { ...context, settings: { parentPassword: "private" }, exams: [88],
    subjects: [{ ...context.subjects[0], description: "private" }, { name: "private", minutes: 3 }] };
  fetch.mock.mockImplementationOnce(async () => Response.json({
    ...reply, action: "addPoints", points: 500, commands: [{ type: "award" }], html: "<b>private</b>",
  }));
  assert.deepEqual(await askBuddy(sample, "fox", extra, "  给我提示  ", history, signal), reply);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.match(url, /^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/study-buddy$/);
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "omit");
  assert.equal(init.redirect, "error");
  assert.equal(init.cache, "no-store");
  assert.deepEqual(Object.fromEntries(init.headers), {
    "content-type": "application/json", "x-buddy-token": sample.token,
  });
  assert.deepEqual(JSON.parse(init.body), {
    action: "use", species: "fox", message: "给我提示",
    context: { ...context, subjects: [...context.subjects, { name: "其他", minutes: 3 }] },
    history: history.slice(-4).map(({ role, text }) => ({ role, text })),
  });
  assert.equal(store.size, 0);
});

test("chat rejects empty or oversized input locally and rejects malformed responses", async t => {
  const { fetch } = setup(t);
  const ask = (text = "试试") => askBuddy(sample, "cat", context, text, [], signal);
  await assert.rejects(ask("   "), /格式/);
  await assert.rejects(ask("好".repeat(201)), /格式/);
  assert.equal(fetch.mock.callCount(), 0);
  for (const patch of [{ text: " " }, { text: "好".repeat(151) }, { mood: "addPoints" },
    { remaining: -1 }, { remaining: "30" }, { seconds: 1.5 }, { seconds: -3 }]) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ ...reply, ...patch }));
    await assert.rejects(ask(), /回答/);
  }
});

test("network, provider and quota errors surface only local messages, never upstream details", async t => {
  const { fetch } = setup(t);
  const ask = () => askBuddy(sample, "cat", context, "你好", [], signal);
  for (const [key, expected] of [["daily_limit", /次数/], ["rest", /休息/], ["disabled", /尚未开启/],
    ["timeout", /等得/], ["toString", /连不上/], ["unknown", /连不上/]]) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ code: key, error: "private" }, { status: 429 }));
    await assert.rejects(ask(), error => expected.test(error.message) && !error.message.includes("private"));
  }
  fetch.mock.mockImplementationOnce(async () => { throw new Error("private"); });
  await assert.rejects(ask(), /连不上/);
  fetch.mock.mockImplementationOnce(async () => new Response("private"));
  await assert.rejects(ask(), /连不上/);
});
