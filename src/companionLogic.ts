import { isStudyDate, isStudyTimestamp, countsAsTask } from "./studyData.ts";
import { localDay, midnightAfter, savedRanges } from "./studyLogic.ts";
import type { Task } from "./types";

export const companionSpecies = ["rabbit", "cat", "panda", "fox", "dino", "penguin"] as const;
export type CompanionSpecies = typeof companionSpecies[number];

export type CompanionProfile = {
  revision?: string;
  adoptedAt: string;
  name: string;
  /** Older profiles have no species and are shown as the original rabbit. */
  species?: CompanionSpecies;
  outfit: string;
  /** One permanent stamp per learning day, independent of spendable points. */
  days: string[];
};

export const stages = [
  { days: 0, name: "神秘星蛋", outfit: "plain", item: "原装" },
  { days: 7, name: "星球幼崽", outfit: "sprout", item: "小绿芽" },
  { days: 30, name: "太空学徒", outfit: "signal", item: "星星天线" },
  { days: 90, name: "星际探险家", outfit: "goggles", item: "探险镜" },
  { days: 180, name: "星球守护者", outfit: "planet", item: "小行星" },
  { days: 365, name: "银河指挥官", outfit: "crown", item: "星光王冠" },
] as const;

export function validCompanionName(value: unknown): value is string {
  return typeof value === "string" && !!value && value === value.trim() && [...value].length <= 10
    && !/[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(value);
}

export function validCompanion(value: unknown): value is CompanionProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { adoptedAt, name, species, outfit, days, revision } = value as CompanionProfile;
  return isStudyTimestamp(adoptedAt) && validCompanionName(name)
    && (species === undefined || companionSpecies.includes(species))
    && (revision === undefined || (typeof revision === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(revision)))
    && Array.isArray(days) && days.every(isStudyDate) && new Set(days).size === days.length
    && stages.some(s => s.outfit === outfit && days.length >= s.days);
}

export function companionProgress(days: number) {
  const level = stages.filter(s => days >= s.days).length;
  const stage = stages[level - 1];
  const next = stages[level];
  return {
    level, stage, next, xp: days * 10,
    remaining: next ? next.days - days : 0,
    progress: next ? (days - stage.days) / (next.days - stage.days) : 1,
  };
}

// A returning child can have crossed the threshold on another device.
// Older companions that never showed an egg here can still replay manually.
export function hatchDue(days: number, previous: string | null) {
  return previous !== "seen" && (days === stages[1].days || (previous === "egg" && days > stages[1].days));
}

/** Count only activity after adoption, including the first partial day.
 * A new completion or one minute of saved work earns the day. Running
 * timers alone don't count, and editing/deleting work never revokes XP. */
export function growCompanion(profile: CompanionProfile, tasks: Task[], now = Date.now()): CompanionProfile {
  const birth = Date.parse(profile.adoptedAt);
  if (!(birth < now)) return profile;
  const earned = new Set(profile.days);
  const saved = new Map<string, number>();
  const addRange = (start: number, end: number) => {
    if (end > now || !Number.isFinite(end)) return;
    for (let from = Math.max(start, birth); from < end;) {
      const day = localDay(from);
      const to = Math.min(midnightAfter(from), end);
      if (!earned.has(day)) {
        const total = (saved.get(day) ?? 0) + to - from;
        if (total >= 60000) earned.add(day);
        else saved.set(day, total);
      }
      from = to;
    }
  };
  for (const task of tasks) {
    const ended = Date.parse(task.endTime ?? "");
    if (task.status === "completed" && countsAsTask(task) && birth < ended && ended <= now) {
      earned.add(localDay(ended));
    }
    for (const range of savedRanges(task)) addRange(Date.parse(range.start), Date.parse(range.end));
  }
  return earned.size === profile.days.length ? profile : { ...profile, days: [...earned].sort() };
}
