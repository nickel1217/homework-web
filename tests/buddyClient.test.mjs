import test from "node:test";
import assert from "node:assert/strict";
import {
  askBuddy, buddyKey, buddySubjects, dailyChoices, defaultBuddy, disableBuddy, fetchBuddyUsage,
  loadBuddy, minuteChoices, saveBuddy,
} from "../src/buddy.ts";

const code = "test-family-code-123";
const revision = "00000000-0000-4000-8000-000000000001";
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
  await assert.rejects(askBuddy(undefined, "fox", context, "你好", [], signal, revision), /尚未开启/);
  for (const invalid of ["", "short", "sk-" + code, "SK_" + code]) {
    await assert.rejects(saveBuddy("home", defaultBuddy, invalid, signal), /家庭识别码/);
  }
  await assert.rejects(saveBuddy("home", { ...defaultBuddy, daily: -1 }, code, signal), /限制/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("new limits are opt-in for existing devices; legacy settings and new presets round-trip", async t => {
  const { store, fetch } = setup(t);
  assert.equal(defaultBuddy.daily, 80);
  assert.equal(defaultBuddy.minutes, 15);
  assert.deepEqual(dailyChoices, [5, 10, 20, 30, 50, 80, 100, 150, 200]);
  assert.deepEqual(minuteChoices, [5, 10, 15, 20, 30]);
  const legacy = { ...sample, daily: 20, minutes: 10, fun: false };
  store.set(buddyKey("home"), JSON.stringify(legacy));
  assert.deepEqual(loadBuddy("home"), legacy);
  assert.equal(fetch.mock.callCount(), 0);
  for (const [index, daily] of dailyChoices.entries()) {
    const rules = { ...defaultBuddy, daily, minutes: minuteChoices[index % minuteChoices.length] };
    await saveBuddy("home", rules, code, signal);
    assert.deepEqual(loadBuddy("home"), { ...rules, token: legacy.token });
    assert.deepEqual(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).rules, rules);
  }
  for (const patch of [{ daily: 201 }, { daily: 0 }, { daily: "80" }, { minutes: 31 }]) {
    await assert.rejects(saveBuddy("home", { ...defaultBuddy, ...patch }, code, signal), /限制/);
  }
  assert.equal(fetch.mock.callCount(), dailyChoices.length);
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

test("chat and homework drafting require both a hatched companion and the profile revision", async t => {
  const { fetch } = setup(t);
  for (const draft of [false, true]) {
    for (const [days, rev] of [[0, revision], [6, revision], [7, undefined], [31, ""]]) {
      await assert.rejects(askBuddy(sample, "fox", { ...context, days }, "你好", [], signal, rev, draft), /破壳/);
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
  fetch.mock.mockImplementationOnce(async () => Response.json(reply));
  assert.deepEqual(await askBuddy(sample, "fox", { ...context, days: 7 }, "你好", [], signal, revision), reply);
  assert.equal(JSON.parse(fetch.mock.calls[0].arguments[1].body).revision, revision);
  fetch.mock.mockImplementationOnce(async () => Response.json({ code: "egg" }, { status: 403 }));
  await assert.rejects(askBuddy(sample, "fox", context, "你好", [], signal, revision, true), /破壳/);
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
    tasks: [{ category: "数学", title: "口算", plannedMinutes: 20 }],
  }));
  assert.deepEqual(await askBuddy(sample, "fox", extra, "  给我提示  ", history, signal, revision), reply);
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
    action: "use", revision, species: "fox", message: "给我提示",
    context: { ...context, subjects: [...context.subjects, { name: "其他", minutes: 3 }] },
    history: history.slice(-4).map(({ role, text }) => ({ role, text })),
  });
  assert.equal(store.size, 0);
});

test("chat rejects empty or oversized input locally and rejects malformed responses", async t => {
  const { fetch } = setup(t);
  const ask = (text = "试试") => askBuddy(sample, "cat", context, text, [], signal, revision);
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
  const ask = () => askBuddy(sample, "cat", context, "你好", [], signal, revision);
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

test("draft mode excludes prior chat and only returns editable, non-executable task suggestions", async t => {
  const { store, fetch } = setup(t);
  const task = { title: "口算练习", category: "数学", plannedMinutes: 15 };
  const history = [{ role: "user", text: "private" }, { role: "assistant", text: "private" }];
  fetch.mock.mockImplementationOnce(async () => Response.json({
    ...reply, action: "save", tasks: [{
      ...task, title: "  口算练习  ", id: "existing", rewardPoints: 500, penaltyPoints: 99, points: 500,
      autoComplete: true, status: "completed", repeatType: "daily", startDate: "2026-01-01",
    }],
  }));
  const result = await askBuddy(sample, "dino", context, "记下数学口算", history, signal, revision, true);
  assert.deepEqual(result, { ...reply, tasks: [task] });
  assert.equal(fetch.mock.callCount(), 1);
  const [, options] = fetch.mock.calls[0].arguments;
  assert.deepEqual(JSON.parse(options.body), {
    action: "draft", revision, species: "dino", message: "记下数学口算", context, history: [],
  });
  assert.equal(store.size, 0);
});

test("invalid drafts fail as a group rather than partially creating homework", async t => {
  const { fetch } = setup(t);
  const ask = () => askBuddy(sample, "dino", context, "记作业", [], signal, revision, true);
  const task = { title: "课后阅读", category: "阅读" };
  for (const tasks of [
    "save", Array(9).fill(task), [task, null], [{ ...task, title: "   " }],
    [{ ...task, title: "书".repeat(101) }], [{ ...task, category: "某某小学" }],
    ...[0, 1441, 1.5, "20"].map(plannedMinutes => [task, { ...task, plannedMinutes }]),
  ]) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ ...reply, tasks }));
    await assert.rejects(ask(), /作业|核对/);
  }
  fetch.mock.mockImplementationOnce(async () => Response.json(reply));
  assert.deepEqual(await ask(), reply);
});

const totals = { calls: 4, input: 123, output: 56, unknown: 1 };
const report = {
  scope: "device", today: totals, month: totals,
  days: Array.from({ length: 7 }, (_, i) => ({
    date: "2026-12-2" + i, ...(i === 6 ? totals : { calls: 0, input: 0, output: 0, unknown: 0 }),
  })),
};

test("one paired device can authorize AI and family usage without exposing pairing credentials to chat or stored rules", async t => {
  const { store, fetch } = setup(t);
  const deviceToken = "be".repeat(32);
  const home = await saveBuddy("tablet", defaultBuddy, "", signal, deviceToken);
  const [, enable] = fetch.mock.calls.at(-1).arguments;
  assert.deepEqual(Object.fromEntries(enable.headers), {
    "content-type": "application/json", "x-buddy-token": home.token, "x-device-token": deviceToken,
  });
  assert.deepEqual(JSON.parse(enable.body), { action: "enable", rules: defaultBuddy });
  assert.equal(store.get(buddyKey("tablet")).includes(deviceToken), false);
  for (const config of [undefined, home]) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ok:true, ...report, scope:"all"}));
    assert.deepEqual(await fetchBuddyUsage(config, "", signal, deviceToken), { ...report, scope: "all" });
    const [, usage] = fetch.mock.calls.at(-1).arguments;
    assert.deepEqual(JSON.parse(usage.body), { action: "usage", scope: "all" });
    assert.deepEqual(Object.fromEntries(usage.headers), {
      "content-type": "application/json", "x-device-token": deviceToken,
    });
  }
  for (const draft of [false, true]) {
    fetch.mock.mockImplementationOnce(async () => Response.json(reply));
    await askBuddy(home, "fox", context, "请帮忙", [], signal, revision, draft);
    const [, chat] = fetch.mock.calls.at(-1).arguments;
    assert.equal(chat.headers.has("x-device-token"), false);
    assert.equal(chat.body.includes(deviceToken), false);
  }
  await disableBuddy("tablet", home, signal);
  assert.equal(fetch.mock.calls.at(-1).arguments[1].headers.has("x-device-token"), false);
});

test("manual authorization wins, and invalid or revoked pairings never silently grant AI access", async t => {
  const { fetch } = setup(t);
  const deviceToken = "be".repeat(32);
  for (const invalid of [deviceToken.toUpperCase(), "bad", [deviceToken]]) {
    await assert.rejects(saveBuddy("tablet", defaultBuddy, "", signal, invalid));
    await assert.rejects(fetchBuddyUsage(sample, "", signal, invalid));
  }
  await assert.rejects(saveBuddy("tablet", defaultBuddy, "sk-" + code, signal, deviceToken));
  assert.equal(fetch.mock.callCount(), 0);
  fetch.mock.mockImplementationOnce(async () => Response.json({code:"unauthorized"}, {status:401}));
  await assert.rejects(saveBuddy("tablet", defaultBuddy, "", signal, deviceToken), /重新配对/);
  assert.equal(loadBuddy("tablet"), undefined);
  await saveBuddy("tablet", defaultBuddy, code, signal, deviceToken);
  fetch.mock.mockImplementationOnce(async () => Response.json({ok:true, ...report, scope:"all"}));
  await fetchBuddyUsage(sample, code, signal, deviceToken);
  for (const call of fetch.mock.calls.slice(-2)) {
    assert.equal(call.arguments[1].headers.get("X-OCR-Code"), code);
    assert.equal(call.arguments[1].headers.has("X-Device-Token"), false);
  }
});

test("usage queries isolate device and all-device auth and discard any non-usage fields", async t => {
  const { store, fetch } = setup(t);
  for (const [config, access, scope] of [
    [sample, "", "device"], [undefined, code, "all"], [sample, " " + code + " ", "all"],
  ]) {
    fetch.mock.mockImplementationOnce(async () => Response.json({
      ok: true, ...report, scope, history: ["private"], token: "private",
      today: { ...totals, message: "private" }, month: { ...totals, name: "private" },
      days: report.days.map(row => ({ ...row, question: "private" })),
    }));
    assert.deepEqual(await fetchBuddyUsage(config, access, signal), { ...report, scope });
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    assert.match(url, /\/functions\/v1\/study-buddy$/);
    assert.deepEqual(JSON.parse(options.body), { action: "usage", scope });
    assert.deepEqual(Object.fromEntries(options.headers), {
      "content-type": "application/json",
      ...(scope === "all" ? { "x-ocr-code": code } : { "x-buddy-token": sample.token }),
    });
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
  }
  assert.equal(store.size, 0);
});

test("usage never sends missing, invalid or API-key credentials and fails closed on malformed counts", async t => {
  const { fetch } = setup(t);
  for (const [config, access] of [
    [undefined, ""], [{ ...sample, token: "invalid" }, ""], [sample, "short"],
    [sample, "sk-" + code], [sample, "SK_" + code],
  ]) await assert.rejects(fetchBuddyUsage(config, access, signal));
  assert.equal(fetch.mock.callCount(), 0);
  for (const change of [
    { ok: false }, { scope: "all" }, { today: null }, { month: { ...totals, input: -1 } },
    { today: { ...totals, unknown: 5 } }, { month: { ...totals, output: "55" } },
    { today: { ...totals, calls: 2.5 } }, { today: { ...totals, input: Number.MAX_SAFE_INTEGER + 1 } },
    { days: report.days.slice(1) }, { days: report.days.map(row => ({ ...row, date: "invalid" })) },
    { days: report.days.map(row => ({ ...row, output: -1 })) },
  ]) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ ...report, ok: true, ...change }));
    await assert.rejects(fetchBuddyUsage(sample, "", signal), /用量/);
  }
  fetch.mock.mockImplementationOnce(async () => Response.json({ code: "unauthorized", error: code }, { status: 401 }));
  await assert.rejects(fetchBuddyUsage(undefined, code, signal), err =>
    err.message.includes("家庭识别码") && !err.message.includes(code));
});
