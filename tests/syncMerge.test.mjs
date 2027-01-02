import test from "node:test";
import assert from "node:assert/strict";
import { hasTimeOverlap, manualMergeTask, mergeTask, sameTask } from "../src/syncMerge.ts";
import { creditedTasks } from "../src/timerCare.ts";

const day = "2026-12-31";
const stamp = time => new Date(day + "T" + time).toISOString();
const span = (start, end, extra = {}) => ({ start: stamp(start), end: stamp(end), ...extra });
const base = {
  id:"a", title:"试卷", category:"数学", plannedMinutes:50, actualMinutes:0,
  startDate:day, createdAt:stamp("16:00"), status:"pending", repeatType:"none",
  autoComplete:true, rewardPoints:2, penaltyPoints:1, overduePoints:0,
};
const paused = (...segments) => ({
  ...base, status:"paused", segments,
  actualMinutes:Math.floor(segments.reduce((n,s) => n + Date.parse(s.end) - Date.parse(s.start), 0) / 60000),
});
const first = span("17:00","17:10");
const second = span("17:10","17:30");
const third = span("18:00","18:15");

test("only task-write fields count; timestamps compare by instant and review flags matter", () => {
  const task = paused(first);
  const equivalent = { ...task, dailyPlans:{ [day]:30 }, assignmentType:"课外作业", createdAt:stamp("12:00"),
    startTime:"", segments:[{ estimated:false, end:first.end, start:first.start.replace(".000Z","+00:00") }] };
  assert.ok(sameTask(task, equivalent));
  for (const change of [
    { status:"running" }, { actualMinutes:9 }, { title:"另一份" }, { plannedMinutes:40 },
    { description:"不同" }, { repeatDays:[1,2] }, { assignmentType:"课堂作业" },
    { segments:[{...first, review:"pending"}] }, { segments:[{...first, estimated:true}] },
  ]) assert.ok(!sameTask(task, { ...equivalent, ...change }));
});

test("independent additions keep legacy minutes, fractional seconds and pending review, with retry deduplication", () => {
  const withLegacy = (...segments) => {
    const t = paused(...segments);
    return { ...t, actualMinutes:t.actualMinutes + 8 };
  };
  const short = span("17:10","17:10:24.500");
  const later = span("17:25","17:25:35.500");
  const pending = { ...third, review:"pending" };
  const common = withLegacy(first);
  const local = withLegacy(first, later, pending);
  const cloud = withLegacy(first, short, pending);
  const original = structuredClone([common, local, cloud]);
  const merged = mergeTask(common, local, cloud, []);
  assert.deepEqual(merged.segments, [first, short, later, pending]);
  assert.equal(merged.actualMinutes, 34);
  assert.equal(creditedTasks([merged])[0].actualMinutes, 19);
  assert.deepEqual([common, local, cloud], original);
  assert.ok(sameTask(mergeTask(common, local, merged, []), merged));
});

test("single plan changes compose with a pause; concurrent plan changes require parent choice", () => {
  const local = { ...paused(first), title:"本机计划" };
  const remote = { ...paused(second), title:"云端计划", dailyPlans:{ [day]:30 } };
  assert.equal(mergeTask(base, local, base, []).title, local.title);
  assert.equal(mergeTask(base, paused(first), { ...base, title:remote.title }, []).title, remote.title);
  assert.equal(mergeTask(base, local, remote, []), undefined);
  const approved = manualMergeTask(base, local, remote, []);
  assert.equal(approved.title, remote.title);
  assert.deepEqual(approved.dailyPlans, remote.dailyPlans);
  assert.deepEqual(approved.segments, [first, second]);
  const long = span("10:00","11:40");
  assert.equal(mergeTask(base, paused(long), { ...base, plannedMinutes:20 }, []), undefined);
});

test("never guess across partial overlap, inconsistent totals, live clocks, credits or session links", () => {
  const correction = span("17:05","17:20");
  const local = paused(first);
  const remote = paused(second);
  for (const fn of [mergeTask, manualMergeTask]) {
    for (const item of [
      paused(correction), paused(first, correction), paused({ ...first, review:"pending" }),
      { ...local, actualMinutes:9 }, { ...local, actualMinutes:12 }, { ...local, status:"running" },
      { ...local, status:"completed" }, { ...local, status:"expired" }, { ...local, totalSessionId:"session:123" },
      { ...local, id:"other" }, { ...local, estimated:true }, { ...local, segments:[{ ...first, end:"invalid" }] },
    ]) assert.equal(fn(base, item, item.segments?.[0]?.review ? local : remote, []), undefined);
    for (const id of ["session:123", "long:item:date"]) {
      assert.equal(fn({ ...base, id }, { ...local, id }, { ...remote, id }, []), undefined);
    }
    assert.equal(fn({ ...base, status:"running", startTime:first.start }, local, remote, []), undefined);
  }
});

test("a 69 vs 129 minute correction is not auto-accepted and parent merge never revives old times", () => {
  const original = span("20:37","21:42", { review:"confirmed" });
  const nextDay = { start:"2027-01-01T10:26:16.543Z", end:"2027-01-01T11:30:51.326Z" };
  const localOnly = span("19:30","19:34");
  const common = paused(original);
  const local = paused(localOnly, original);
  const cloud = paused(original, nextDay);
  assert.equal(local.actualMinutes, 69);
  assert.equal(cloud.actualMinutes, 129);
  assert.equal(mergeTask(undefined, local, cloud, []), undefined);
  assert.equal(mergeTask(common, local, cloud, []), undefined);
  assert.equal(mergeTask(common, paused(original, localOnly), cloud, []), undefined);
  const revised = span("20:37","21:32", { review:"confirmed", estimated:true });
  const edited = paused(localOnly, revised);
  assert.equal(mergeTask(common, edited, cloud, []), undefined);
  assert.deepEqual(manualMergeTask(common, edited, cloud, []).segments, [localOnly, revised, nextDay]);
  assert.equal(mergeTask(common, paused(localOnly), cloud, []), undefined);
  assert.deepEqual(manualMergeTask(common, paused(localOnly), cloud, []).segments, [localOnly, nextDay]);
  assert.equal(manualMergeTask(common, edited, paused(nextDay), []), undefined);
});

test("without a base only a parent can combine fully measured, reviewed, paused histories", () => {
  const cloud = paused(second);
  assert.equal(mergeTask(undefined, paused(first), cloud, []), undefined);
  assert.deepEqual(manualMergeTask(undefined, paused(first), cloud, []).segments, [first, second]);
  for (const local of [
    base, paused(), paused({ ...first, review:"pending" }), paused({ ...first, estimated:true }),
    { ...paused(first), actualMinutes:11 }, paused(span("10:00","13:00")),
  ]) assert.equal(manualMergeTask(undefined, local, cloud, []), undefined);
});

test("time collisions include other active timers and legacy completed records, never the same task or adjacent ranges", () => {
  const own = paused(first);
  const other = { ...paused(second), id:"b" };
  const running = { ...base, id:"c", status:"running", startTime:stamp("17:05") };
  const legacy = { ...base, id:"d", status:"completed", actualMinutes:10, endTime:stamp("17:15") };
  assert.ok(!hasTimeOverlap(own, [own, other]));
  for (const task of [running, legacy]) {
    assert.ok(hasTimeOverlap(own, [task]));
    assert.equal(mergeTask(base, own, paused(third), [task]), undefined);
    assert.equal(manualMergeTask(base, own, paused(third), [task]), undefined);
  }
  assert.ok(hasTimeOverlap(running, [other]));
  assert.ok(hasTimeOverlap(running, [{ ...running, id:"d" }]));
  assert.ok(!hasTimeOverlap(own, [{ ...legacy, totalSessionId:"session:t" }]));
});
