import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeLedgerReason, encodeLedgerReason, redemptionGroups, validRedemption, validRedemptionRow, wishProgress,
} from "../src/redemptions.ts";
import {
  addCloudLedger, deleteCloudReward, fetchCloudData, getPointBalance, redeemCloudReward, resolveCloudReward,
  restoreCloudBackup, saveWish, upsertCloudReward,
} from "../src/supabase.ts";
import { parseBackup } from "../src/backup.ts";

const request = {
  rewardId: "moon", title: "和家人看月亮 🌖", icon: "Moon", cost: 25, status: "pending",
};
const order = {
  id: "one", createdAt: "2026-03-07T14:30:00.000Z", type: "spend", points: -25,
  reason: "兑换奖励：" + request.title, redemption: request,
};
const resolvedAt = "2026-03-08T13:05:00.000Z";
const fulfilled = {
  ...order, id: "two", redemption: { ...request, status: "fulfilled", resolvedAt },
};
const cancelled = {
  ...order, id: "three", points: 0, type: "adjust",
  redemption: { ...request, status: "cancelled", resolvedAt: "2026-03-09T13:05:00.000Z" },
};

test("legacy spend descriptions are not orders; the envelope escapes special text and round trips snapshots", () => {
  const marker = "@homework/ledger:v1:";
  for (const { reason, redemption } of [order, fulfilled, cancelled]) {
    const text = encodeLedgerReason({ reason, redemption });
    assert.ok(text.startsWith(marker));
    assert.deepEqual(decodeLedgerReason(text), { reason, redemption });
    assert.deepEqual(decodeLedgerReason(encodeLedgerReason({ reason: text })), { reason: text });
    const { cost, ...rest } = redemption;
    assert.equal(encodeLedgerReason({ reason, redemption: { cost, ...rest } }), text);
  }
  assert.equal(encodeLedgerReason({ reason: order.reason }), order.reason);
  for (const reason of [order.reason, marker + "broken", marker + '{"reason":"旧","redemption":{}}',
    marker + '{"reason":"旧","redemption":null}', marker + '{"reason":"旧","points":200}']) {
    assert.deepEqual(decodeLedgerReason(reason), { reason });
  }
});

test("orders reject inconsistent state, unexpected fields and invalid database values", () => {
  assert.ok(validRedemption({ ...request, icon: undefined, cost: 0 }));
  assert.ok(validRedemption({ ...request, cost: 2147483647 }));
  for (const patch of [
    { resolvedAt }, { status: "done" }, { status: "fulfilled" }, { status: "cancelled", resolvedAt: "not a date" },
    { rewardId: "" }, { title: "\0" }, { title: " " }, { icon: true }, { cost: -7 }, { cost: 0.5 }, { cost: "10" },
    { cost: 2147483648 }, { points: 0 },
  ]) assert.equal(validRedemption({ ...request, ...patch }), false);
  for (const value of [null, undefined, [], false, 0]) assert.equal(validRedemption(value), false);
  for (const row of [order, cancelled, fulfilled, { ...order, redemption: undefined }]) assert.ok(validRedemptionRow(row));
  for (const invalid of [
    { ...order, points: -10 }, { ...order, type: "adjust" }, { ...fulfilled, points: 0 },
    { ...cancelled, type: "spend" }, { ...cancelled, points: 25 }, { ...cancelled, points: -25 },
  ]) assert.equal(validRedemptionRow(invalid), false);
});

test("pending orders precede newer requests and history is sorted by resolution time", () => {
  const earlier = { ...order, id: "earlier", createdAt: "2026-03-01T14:30:00.000Z" };
  const legacy = { ...order, id: "legacy", redemption: undefined };
  const invalid = { ...order, points: 5 };
  const { pending, history } = redemptionGroups([order, invalid, legacy, earlier, fulfilled, cancelled]);
  assert.deepEqual(pending, [earlier, order]);
  assert.deepEqual(history, [cancelled, fulfilled]);
});

test("a wish updates with the real balance, pauses with the reward, and never divides by zero", () => {
  const reward = { id: "a", title: "天文馆", pointsCost: 200, enabled: true };
  assert.deepEqual(wishProgress([reward], 120, "a"), { reward, saved: 120, gap: 80, percent: 60 });
  assert.deepEqual(wishProgress([reward], 199, "a"), { reward, saved: 199, gap: 1, percent: 99 });
  assert.deepEqual(wishProgress([reward], 201, "a"), { reward, saved: 200, gap: 0, percent: 100 });
  assert.deepEqual(wishProgress([reward], -7, "a"), { reward, saved: 0, gap: 207, percent: 0 });
  assert.equal(wishProgress([{ ...reward, pointsCost: 0 }], 0, "a").percent, 100);
  assert.equal(wishProgress([{ ...reward, enabled: false }], 200, "a"), undefined);
  assert.equal(wishProgress([reward], 200, "other"), undefined);
  assert.equal(wishProgress([], 200, "a"), undefined);
});

// Simulate PostgREST conflict handling and conditional writes, without ever
// sending a request to a real family. The ledger has a global primary key.
function mockFamily(t) {
  const tables = {
    family_settings: [{ family_code: "home", id: "default", child_name: "星星" }],
    family_ledger: [{ family_code: "home", id: "seed", type: "earn", points: 40, reason: "起点", created_at: order.createdAt }],
  };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    const data = tables[table] ??= [];
    const args = [...url.searchParams];
    const matches = data.filter(row => args.every(([key, value]) =>
      !value.startsWith("eq.") || String(row[key]) === value.slice(3)));
    const body = init.body && JSON.parse(init.body);
    const ignore = new Headers(init.headers).get("prefer")?.includes("resolution=ignore-duplicates");
    if (init.method === "GET") {
      return Response.json(matches, {
        headers: { "content-range": matches.length ? "0-" + (matches.length - 1) + "/" + matches.length : "*/0" },
      });
    }
    if (init.method === "DELETE") tables[table] = data.filter(row => !matches.includes(row));
    if (init.method === "PATCH") matches.forEach(row => Object.assign(row, body));
    const changed = init.method === "POST" ? [] : matches;
    if (init.method === "POST") {
      for (const row of body) {
        const old = data.find(r => r.id === row.id && (table === "family_ledger" || r.family_code === row.family_code));
        if (old && ignore) continue;
        if (old) Object.assign(old, row);
        else data.push(row);
        changed.push(row);
      }
    }
    return url.searchParams.has("select") ? Response.json(changed.map(({ id }) => ({ id })))
      : new Response(null, { status: 204 });
  });
  return tables;
}

const moon = { id: request.rewardId, title: request.title, pointsCost: request.cost, enabled: true, icon: request.icon };
const game = { ...moon, id: "game", title: "玩桌游" };
const home = async (family = "home") => parseBackup(JSON.stringify(await fetchCloudData(family)));

test("wishes sync across reloads, survive backup export and stale clears, and never change the balance", async t => {
  mockFamily(t);
  await upsertCloudReward("home", moon);
  await upsertCloudReward("home", game);
  const before = await home();
  await saveWish("home", moon.id);
  const snapshot = await home();
  assert.equal(snapshot.settings.length, 1);
  assert.equal(snapshot.settings[0].childName, "星星");
  assert.equal(snapshot.settings[0].wishId, moon.id);
  await saveWish("home", game.id, moon.id);
  await saveWish("home", "", moon.id);
  assert.equal((await home()).settings[0].wishId, game.id);
  await restoreCloudBackup("home", snapshot, "merge");
  assert.equal((await home()).settings[0].wishId, game.id);
  await saveWish("home", "", game.id);
  assert.equal((await home()).settings[0].wishId, undefined);
  await restoreCloudBackup("home", snapshot, "overwrite");
  const restored = await home();
  assert.deepEqual(restored.ledger, before.ledger);
  assert.equal(restored.settings[0].wishId, moon.id);
});

test("stale prices, disabled rewards and competing purchases cannot debit the same balance twice", async t => {
  mockFamily(t);
  await upsertCloudReward("home", { ...moon, enabled: false });
  assert.equal(await redeemCloudReward("home", moon), false);
  await upsertCloudReward("home", moon);
  assert.equal(await redeemCloudReward("home", { ...moon, pointsCost: 2 }), false);
  assert.equal(await redeemCloudReward("home", { ...moon, title: "另一个奖励" }), false);
  await upsertCloudReward("home", game);
  const results = await Promise.all([redeemCloudReward("home", moon), redeemCloudReward("home", game)]);
  assert.deepEqual(results.sort(), [false, true]);
  const snapshot = await home();
  assert.equal(getPointBalance(snapshot.ledger), 15);
  const { pending } = redemptionGroups(snapshot.ledger);
  assert.equal(pending.length, 1);
  const winner = pending[0].redemption.rewardId === moon.id ? moon : game;
  assert.equal(await redeemCloudReward("home", winner === moon ? game : moon), false);
  await addCloudLedger("home", "earn", 25, encodeLedgerReason(order));
  assert.equal(await redeemCloudReward("home", winner), false); // affordable, but still pending
  assert.equal(redemptionGroups((await home()).ledger).pending.length, 1);
});

test("one parent action wins: cancellation refunds the original cost exactly once after a price change", async t => {
  mockFamily(t);
  await upsertCloudReward("home", moon);
  assert.equal(await redeemCloudReward("home", moon), true);
  const snapshot = await home();
  const [pending] = redemptionGroups(snapshot.ledger).pending;
  assert.deepEqual(pending.redemption, request);
  await upsertCloudReward("home", { ...moon, pointsCost: 99 });
  await deleteCloudReward("home", moon.id);
  const results = await Promise.all([resolveCloudReward("home", pending, "cancelled"), resolveCloudReward("home", pending, "cancelled")]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(await resolveCloudReward("home", pending, "fulfilled"), false);
  await restoreCloudBackup("home", snapshot, "merge");
  const { ledger } = await home();
  const { pending: outstanding, history } = redemptionGroups(ledger);
  assert.equal(outstanding.length, 0);
  assert.equal(history[0].redemption.status, "cancelled");
  assert.equal(history[0].redemption.cost, moon.pointsCost);
  assert.equal(getPointBalance(ledger), 40);
  assert.equal(ledger.length, 2);
  await assert.rejects(restoreCloudBackup("home", { ...snapshot, ledger: [{ ...pending, points: -1 }] }, "overwrite"), /积分/);
  assert.deepEqual((await home()).ledger, ledger);
});

test("a transferred order can be fulfilled without charging twice or changing the original family", async t => {
  mockFamily(t);
  await upsertCloudReward("home", moon);
  await redeemCloudReward("home", moon);
  const snapshot = await home();
  const [source] = redemptionGroups(snapshot.ledger).pending;
  await restoreCloudBackup("new", { ...snapshot, ledger: [source] }, "overwrite");
  const [copy] = redemptionGroups((await home("new")).ledger).pending;
  assert.notEqual(copy.id, source.id);
  assert.equal(await resolveCloudReward("new", copy, "fulfilled"), true);
  assert.equal(await resolveCloudReward("new", copy, "cancelled"), false);
  const { ledger } = await home("new");
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].redemption.status, "fulfilled");
  assert.equal(ledger[0].points, -25);
  assert.deepEqual((await home()).ledger, snapshot.ledger);
});
