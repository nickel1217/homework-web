import type { Task } from "./types";

type StudyData = Pick<Task, "description" | "estimated" | "totalSessionId" | "segments" | "remindAt">;

export function isTotalSession(task: Task): boolean {
  return task.id?.startsWith("session:") ?? false;
}

// Rest-day progress has its own time log but is not a scheduled assignment.
export function countsAsTask(task: Task): boolean {
  return !isTotalSession(task) && !(task.id?.startsWith("long:") && !task.plannedMinutes);
}

export function isSessionId(value: unknown): value is string {
  return typeof value === "string" && /^session:[^\s:]+$/.test(value);
}

export function isStudyDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isStudyTimestamp(value: unknown): value is string {
  return typeof value === "string" && isStudyDate(value.slice(0, 10))
    && /^.{10}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

export function validSegments(value: unknown): value is NonNullable<Task["segments"]> {
  return Array.isArray(value) && value.every((segment) =>
    segment && typeof segment === "object" && !Array.isArray(segment)
    && Object.keys(segment).every((key) => key === "start" || key === "end" || key === "estimated" || key === "review")
    && (segment.review === undefined || segment.review === "pending" || segment.review === "confirmed")
    && isStudyTimestamp(segment.start) && isStudyTimestamp(segment.end)
    && Date.parse(segment.start) < Date.parse(segment.end)
    && (segment.estimated === undefined || typeof segment.estimated === "boolean"),
  );
}

// Preserve plain legacy text. Only this versioned envelope stores study fields in the existing column.
const marker = "@homework/study:v1:";

export function encodeStudyData({ description, estimated, totalSessionId, segments, remindAt }: StudyData): string | undefined {
  if (estimated === undefined && totalSessionId === undefined && segments === undefined && remindAt === undefined) return description;
  return marker + JSON.stringify({ description, estimated, totalSessionId, segments, remindAt });
}

export function decodeStudyData(raw?: string | null): StudyData {
  const plain = { description: raw ?? undefined };
  if (!raw?.startsWith(marker)) return plain;
  try {
    const data = JSON.parse(raw.slice(marker.length));
    if (!data || typeof data !== "object" || Array.isArray(data)) return plain;
    const { description, estimated, totalSessionId, segments } = data;
    if (description !== undefined && typeof description !== "string") return plain;
    if (estimated !== undefined && typeof estimated !== "boolean") return plain;
    if (totalSessionId !== undefined && !isSessionId(totalSessionId)) return plain;
    if (segments !== undefined && !validSegments(segments)) return plain;
    if (data.remindAt !== undefined && !isStudyTimestamp(data.remindAt)) return plain;
    // Only accept our own canonical encoding. Unknown fields must not overwrite the rest of a task.
    if (encodeStudyData(data) !== raw) return plain;
    return data;
  } catch {
    return plain;
  }
}
