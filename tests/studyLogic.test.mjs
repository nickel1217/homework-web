import test from "node:test";
import assert from "node:assert/strict";
import {
  closeRun, intervalError, localClock, localDay, makeSession, midnightAfter,
  reminderDue, savedRanges, studyMinutesOn, studyRanges, suggestSplit,
} from "../src/studyLogic.ts";

// Use local dates for day boundaries; stored segment endpoints are ISO UTC.
const today = "2026-06-30";
const tomorrow = "2026-07-01";
const at = (clock, day = today) => Date.parse(day + "T" + clock);
const iso = (clock, day) => new Date(at(clock, day)).toISOString();
const task = {
  id: "reading", title: "阅读", category: "语文", startDate: today, plannedMinutes: 20,
  status: "pending", actualMinutes: 0,
};
const running = (item, clock) => ({ ...item, status: "running", startTime: iso(clock), estimated: false });
const segment = (start, end, estimated = false) => ({ start: iso(start), end: iso(end), estimated });

test("pause and resume count only working intervals, including a live incomplete minute", () => {
  const first = running(task, "18:00");
  const paused = { ...first, ...closeRun(first, at("18:10"), false) };
  assert.equal(paused.status, "paused");
  assert.equal(paused.startTime, null);
  assert.equal(studyMinutesOn(paused, today, at("18:59")), 10);

  const resumed = running(paused, "19:00");
  const now = at("19:05:45");
  assert.deepEqual(studyRanges(resumed, now), [
    segment("18:00", "18:10"),
    { ...segment("19:00", "19:05:45"), running: true },
  ]);
  assert.equal(studyMinutesOn(resumed, today, now), 15);
  const done = { ...resumed, ...closeRun(resumed, now, true) };
  assert.equal(done.actualMinutes, 15);
  assert.equal(studyMinutesOn(done, today, now), 15);
  assert.deepEqual(savedRanges(done), [segment("18:00", "18:10"), segment("19:00", "19:05:45")]);
  assert.deepEqual(savedRanges(paused), [segment("18:00", "18:10")]);
});

test("finishing a paused task later adds neither a break nor a synthetic segment", () => {
  const paused = { ...task, ...closeRun(running(task, "18:00"), at("18:12"), false) };
  const done = { ...paused, ...closeRun(paused, at("20:00"), true) };
  assert.equal(done.status, "completed");
  assert.equal(done.actualMinutes, 12);
  assert.deepEqual(studyRanges(done), [segment("18:00", "18:12")]);
  assert.deepEqual(savedRanges({ ...task, ...closeRun(task, at("20:00"), true) }), []);
});

test("short intervals accumulate before rounding, leaving the break and legacy minutes untouched", () => {
  const first = running({ ...task, actualMinutes: 8 }, "18:00");
  const paused = { ...first, ...closeRun(first, at("18:00:50"), false) };
  assert.equal(paused.actualMinutes, 8);
  const resumed = running(paused, "19:00");
  assert.equal(studyMinutesOn(resumed, today, at("19:00:09")), 8);
  assert.equal(studyMinutesOn(resumed, today, at("19:00:10")), 9);
  const again = { ...resumed, ...closeRun(resumed, at("19:00:50"), false) };
  assert.equal(again.actualMinutes, 9);
  assert.equal(studyMinutesOn(again, today), 9);
  const done = { ...again, ...closeRun(running(again, "19:30"), at("19:30:20"), true) };
  assert.equal(done.actualMinutes, 10);
  assert.equal(studyMinutesOn(done, today), 10);
});

test("a minute completed across days is counted once even for an older per-segment rounded record", () => {
  const paused = { ...task, ...closeRun(running(task, "23:58:10"), at("00:30", tomorrow), false) };
  const live = { ...paused, status: "running", startTime: iso("08:00", tomorrow) };
  const now = at("08:01:10", tomorrow);
  assert.equal(studyMinutesOn(live, today, now), 1);
  assert.equal(studyMinutesOn(live, tomorrow, now), 2);
  const done = { ...live, ...closeRun(live, now, true) };
  assert.equal(done.actualMinutes, 3);
  for (const item of [done, { ...done, actualMinutes: 2 }]) {
    assert.equal(studyMinutesOn(item, today), 1);
    assert.equal(studyMinutesOn(item, tomorrow), 2);
    assert.equal(studyMinutesOn(item, "2026-07-02"), 0);
  }
});

test("backfills allow touching boundaries and breaks but reject overlaps, including the same assignment", () => {
  const current = running({ ...task, segments: [segment("18:00", "18:15", true)] }, "19:00");
  const check = (from, to, editing) => intervalError([current], at(from), at(to), at("19:30"), editing);
  assert.equal(check("17:50", "18:00"), "");
  assert.equal(check("18:15", "19:00"), "");
  assert.match(check("17:50", "18:01"), /阅读/);
  assert.match(check("18:05", "18:07", current.id), /阅读/);
  assert.match(check("17:59", "18:20", current.id), /阅读/);
  assert.match(check("18:59", "19:01"), /阅读/);
  assert.equal(check("18:59", "19:01", current.id), "");
  assert.match(check("18:15", "19:31", current.id), /过去/);
  assert.ok(check("18:15", "18:15"));
  assert.ok(check("18:15", "18:00"));
  assert.ok(intervalError([], NaN, at("19:00"), at("19:30")));
  assert.match(intervalError([], at("18:00"), at("19:00"), at("12:00", tomorrow)), /今天/);
});

test("a timer left running overnight stops at local midnight, with later work attributed to its own day", () => {
  const late = running(task, "23:50");
  const midnight = at("00:00", tomorrow);
  const now = at("08:00", tomorrow);
  assert.equal(midnightAfter(at("23:50")), midnight);
  assert.equal(localDay(midnight), tomorrow);
  assert.equal(localClock(midnight), "00:00");
  assert.equal(studyRanges(late, now)[0].end, iso("00:00", tomorrow));
  assert.equal(studyMinutesOn(late, today, now), 10);
  assert.equal(studyMinutesOn(late, tomorrow, now), 0);
  assert.equal(intervalError([late], midnight, now, now), "");
  const paused = { ...late, ...closeRun(late, now, false) };
  assert.equal(paused.actualMinutes, 10);
  const next = { ...paused, status: "running", startTime: iso("08:00", tomorrow) };
  const done = { ...next, ...closeRun(next, at("08:15", tomorrow), true) };
  assert.equal(done.actualMinutes, 25);
  assert.equal(studyMinutesOn(done, today), 10);
  assert.equal(studyMinutesOn(done, tomorrow), 15);
});

test("a backdated start or corrected end stays estimated without marking a later measured interval", () => {
  const started = { ...running(task, "18:00"), estimated: true };
  assert.equal(studyRanges(started, at("18:05"))[0].estimated, true);
  const paused = { ...started, ...closeRun(started, at("18:10"), false) };
  const done = closeRun(running(paused, "18:30"), at("18:45"), true);
  assert.equal(done.estimated, true);
  assert.deepEqual(done.segments, [segment("18:00", "18:10", true), segment("18:30", "18:45")]);
  const corrected = closeRun(running(task, "18:00"), at("18:11"), true, at("18:00"), true);
  assert.deepEqual(corrected.segments, [segment("18:00", "18:11", true)]);
});

test("legacy minutes survive a resumed timer; a missing or impossible start is labelled approximate", () => {
  const legacy = { ...task, status: "completed", endTime: iso("19:30"), actualMinutes: 20 };
  for (const startTime of [undefined, "invalid", iso("19:50"), iso("19:29")]) {
    assert.deepEqual(savedRanges({ ...legacy, startTime }), [segment("19:10", "19:30", true)]);
  }
  assert.equal(studyMinutesOn(legacy, today), 20);
  assert.deepEqual(savedRanges({ ...legacy, endTime: "invalid" }), []);
  const resumed = running({ ...task, actualMinutes: 20 }, "20:00");
  const done = { ...resumed, ...closeRun(resumed, at("20:10"), true) };
  assert.equal(studyMinutesOn(done, today), 30);
  assert.deepEqual(savedRanges(done), [segment("20:00", "20:10")]);
});

test("an old start before a long break does not turn that break into a measured range", () => {
  const old = { ...task, status: "completed", startTime: iso("18:00"), endTime: iso("19:00"), actualMinutes: 15 };
  assert.deepEqual(savedRanges(old), [segment("18:45", "19:00", true)]);
  assert.equal(studyMinutesOn(old, today), 15);
  assert.equal(intervalError([old], at("18:00"), at("18:45"), at("20:00")), "");
  const accurate = segment("18:44:30", "19:00");
  assert.deepEqual(savedRanges({ ...old, startTime: accurate.start }), [accurate]);
  assert.deepEqual(savedRanges({ ...old, actualMinutes: undefined }), [segment("18:00", "19:00")]);
});

test("a combined timer counts once; linked assignments do not invent intervals even with old timestamps", () => {
  const total = makeSession(at("18:00"), 45);
  assert.match(total.id, /^session:/);
  assert.equal(total.startDate, today);
  assert.equal(total.plannedMinutes, 45);
  assert.equal(total.autoComplete, false);
  assert.deepEqual([total.rewardPoints, total.penaltyPoints, total.overduePoints], [0, 0, 0]);
  const paused = { ...total, ...closeRun(running(total, "18:00"), at("18:10"), false) };
  const done = { ...paused, ...closeRun(running(paused, "18:30"), at("18:50"), true) };
  const linked = { ...task, status: "completed", totalSessionId: total.id, startTime: iso("18:00"), endTime: iso("18:50") };
  const prior = { ...linked, id: "math", actualMinutes: 5, segments: [segment("17:50", "17:55")] };
  assert.deepEqual(studyRanges(linked), []);
  assert.deepEqual(savedRanges({ ...linked, actualMinutes: 5 }), []);
  assert.deepEqual(savedRanges(prior), [segment("17:50", "17:55")]);
  const all = [done, linked, prior];
  assert.equal(all.reduce((n, item) => n + studyMinutesOn(item, today), 0), 35);
  assert.equal(intervalError(all, at("18:10"), at("18:30"), at("19:00")), "");
  assert.match(intervalError(all, at("18:25"), at("18:35"), at("19:00")), /总计时/);
});

test("split suggestions use remaining work, preserve whole minutes and allocate at least one per item", () => {
  const items = [{ plannedMinutes: 20, actualMinutes: 10 }, { plannedMinutes: 30 }, {}];
  assert.deepEqual(suggestSplit(items, 30), [5, 15, 10]);
  assert.deepEqual(suggestSplit([], 10), []);
  assert.deepEqual(suggestSplit(items, 2), []);
  const uneven = [{ plannedMinutes: 90 }, { plannedMinutes: 5, actualMinutes: 6 }, ...items];
  for (let minutes = uneven.length; minutes < 150; minutes++) {
    const split = suggestSplit(uneven, minutes);
    assert.equal(split.length, uneven.length);
    assert.ok(split.every(n => Number.isInteger(n) && n >= 1));
    assert.equal(split.reduce((sum, n) => sum + n, 0), minutes);
  }
});

test("reminders wait until five minutes past plan, respect snooze and never fire during breaks", () => {
  const now = at("19:00");
  const live = running(task, "18:35");
  assert.equal(reminderDue(live, 25 * 60 - 1, 0, now), false);
  assert.equal(reminderDue(live, 25 * 60, 0, now), true);
  assert.equal(reminderDue(live, 35 * 60, now + 1, now), false);
  assert.equal(reminderDue(live, 35 * 60, now, now), true);
  assert.equal(reminderDue({ ...live, status: "paused" }, 35 * 60, 0, now), false);
  const total = running(makeSession(now, 0), "18:30");
  assert.equal(reminderDue(total, 30 * 60 - 1, 0, now), false);
  assert.equal(reminderDue(total, 30 * 60, 0, now), true);
});
