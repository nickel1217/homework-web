import { isTotalSession, validSegments } from "./studyData.ts";
import { midnightAfter, runningStart, savedRanges, type Segment } from "./studyLogic.ts";
import { savedTime } from "./taskLogic.ts";
import { creditedTasks } from "./timerCare.ts";
import type { Task } from "./types";

// Compare only columns actually written by a task edit. Daily plans live in a
// separate table, and PostgreSQL can return timestamps in a different offset.
function plan(task: Task) {
  const { title, category, description, plannedMinutes, startDate, endDate, repeatType,
    repeatDays, autoComplete, rewardPoints, penaltyPoints, overduePoints } = task;
  return { title, category, assignmentType: task.assignmentType ?? "课外作业", description,
    plannedMinutes, startDate, endDate, repeatType, repeatDays, autoComplete,
    rewardPoints, penaltyPoints, overduePoints };
}

function stamp(value?: string) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : value;
}

function segmentKey(s: Segment) {
  return JSON.stringify([stamp(s.start), stamp(s.end), !!s.estimated, s.review]);
}

export function sameTask(a: Task, b: Task): boolean {
  const key = (t: Task) => JSON.stringify([t.id, plan(t), t.status, stamp(t.startTime),
    stamp(t.endTime), t.actualMinutes, t.segments?.map(segmentKey), !!t.estimated,
    t.totalSessionId, stamp(t.remindAt)]);
  return key(a) === key(b);
}

// A running clock may continue until midnight. Reserve that window just as
// when adding a time manually, rather than accepting two simultaneous clocks.
function ranges(task: Task) {
  const result = savedRanges(task).map(s => ({ start: Date.parse(s.start), end: Date.parse(s.end) }));
  if (task.status === "running") {
    const start = runningStart(task);
    result.push({ start, end: midnightAfter(start) });
  }
  return result;
}

export function hasTimeOverlap(task: Task, others: Task[]): boolean {
  const own = ranges(task).sort((a, b) => a.start - b.start);
  if (own.some((s, i) => !(s.end > s.start) || (i > 0 && s.start < own[i - 1].end))) return true;
  if (!own.length) return false;
  return others.some(other => other.id !== task.id && (
    (task.status === "running" && other.status === "running")
    || ranges(other).some(r => own.some(s => s.start < r.end && r.start < s.end))
  ));
}

function canCombine(t: Task) {
  return (t.status === "pending" || t.status === "paused")
    && !t.startTime && !t.endTime && !t.totalSessionId && !isTotalSession(t)
    && !t.id.startsWith("long:") && validSegments(t.segments ?? []) && !hasTimeOverlap(t, [])
    && (!t.estimated || !!t.segments?.some(s => s.estimated))
    && (t.actualMinutes == null || (Number.isSafeInteger(t.actualMinutes)
      && t.actualMinutes === Math.floor(savedTime(t).milliseconds / 60000)));
}

// Only a true append is safe to resolve without a parent. In particular, a
// backfilled gap in earlier history could instead be part of a correction.
function appended(base: Task, side: Task) {
  const original = base.segments ?? [];
  const ranges = side.segments ?? [];
  return original.length <= ranges.length && ranges.every((s, i) =>
    i < original.length ? segmentKey(s) === segmentKey(original[i])
      : !i || Date.parse(s.start) >= Date.parse(ranges[i - 1].end));
}

function combine(base: Task | undefined, local: Task, cloud: Task, others: Task[], manual: boolean) {
  if (!manual && !base) return;
  const versions = base ? [base, local, cloud] : [local, cloud];
  if (!versions.every(t => t.id === cloud.id && canCombine(t))) return;
  const legacy = base ? savedTime(base).legacyMinutes : 0;
  if (versions.some(t => savedTime(t).legacyMinutes !== legacy)) return;

  if (!base && versions.some(t => t.status !== "paused" || !t.segments?.length
    || t.estimated || t.segments.some(s => s.estimated)
    || creditedTasks([t])[0].segments?.length !== t.segments.length)) return;
  if (!manual && base && (!appended(base, local) || !appended(base, cloud))) return;
  if (base?.status === "paused" && versions.some(t => t.status !== "paused")) return;

  // A manual merge always uses the cloud plan. Never mix two different plan
  // edits automatically, or change review eligibility by changing the plan.
  const details = (t: Task) => JSON.stringify(plan(t));
  let source = cloud;
  if (!manual && base && details(local) !== details(cloud) && details(local) !== details(base)) {
    if (details(cloud) !== details(base)) return;
    source = local;
  }
  for (const t of versions) {
    if (t.plannedMinutes === source.plannedMinutes) continue;
    const [before, after] = creditedTasks([t, { ...t, plannedMinutes: source.plannedMinutes }]);
    if (before.segments?.length !== after.segments?.length) return;
  }

  const index = (t?: Task) => new Map(t?.segments?.map(s => [segmentKey(s), s]));
  const prior = index(base), left = index(local), right = index(cloud);
  const changed = (side: Map<string, Segment>) => [...prior.keys()].some(key => !side.has(key));
  if (changed(left) && changed(right)) return;

  // A corrected interval replaces its previous value; a deletion must not be
  // resurrected by the other device. Only *identical* additions deduplicate.
  const union = new Map([...left, ...right]);
  for (const key of prior.keys()) {
    if (!left.has(key) || !right.has(key)) union.delete(key);
  }
  const segments = [...union.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (!segments.length || (local.status !== "paused" && cloud.status !== "paused")) return;
  const merged: Task = {
    ...cloud, ...plan(source), status: "paused", segments,
    estimated: segments.some(s => s.estimated),
    actualMinutes: legacy + Math.floor(savedTime({ ...cloud, segments, actualMinutes: 0 }).milliseconds / 60000),
  };
  if (hasTimeOverlap(merged, others)) return;
  return merged;
}

/** Automatic replay requires an intact common history on both devices. */
export function mergeTask(base: Task | undefined, local: Task, cloud: Task, others: Task[]): Task | undefined {
  return combine(base, local, cloud, others, false);
}

/** Parent-only preview: one historical correction, or clean baseless logs. */
export function manualMergeTask(base: Task | undefined, local: Task, cloud: Task, others: Task[]): Task | undefined {
  return combine(base, local, cloud, others, true);
}
