import { useEffect, useRef, useState } from "react";
import { addCloudLedger, addCloudTask, updateCloudTaskIfUnchanged } from "./supabase";
import { isTotalSession } from "./studyData";
import { closeRun, intervalError, localDay, makeSession, reminderDue, runningStart } from "./studyLogic";
import { completionPoints, elapsedSeconds, getTaskDueDate } from "./taskLogic";
import { remainingMinutes } from "./estimate";
import type { Task } from "./types";

type Options = {
  familyCode: string;
  tasks: Task[];
  pending: Task[];
  busy: string | null;
  setBusy: (key: string | null) => void;
  load: () => Promise<void>;
  notify: (message: string) => void;
  enabled: boolean;
};

export type RecordDraft = {
  start: number;
  end: number;
  selected: Task[];
  allocation?: number[];
  current?: Task;
  total: boolean;
  estimated: boolean;
};

type Changes = Parameters<typeof updateCloudTaskIfUnchanged>[2];

export function useStudyController({ familyCode, tasks, pending, busy, setBusy, load, notify, enabled }: Options) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [reminder, setReminder] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const snooze = useRef({ key: "", until: 0 });
  const locked = useRef(false);
  const focus = tasks.find(t => t.id === focusId && t.status !== "completed" && t.status !== "expired");
  const running = tasks.find(t => t.status === "running");
  const total = tasks.find(t => isTotalSession(t) && t.startDate === localDay(Date.now()) && (t.status === "paused" || t.status === "running"));

  function dismiss() {
    if (reminder && running) snooze.current = { key: running.id + running.startTime, until: Date.now() + 10 * 60000 };
    setReminder(false);
  }

  function close() {
    dismiss();
    setFocusId(null);
    setSheetOpen(false);
  }

  useEffect(() => {
    if (!enabled || !running) {
      setReminder(false);
      return;
    }
    const check = () => {
      const key = running.id + running.startTime;
      const now = Date.now();
      if (document.hidden || locked.current || sheetOpen || reminder) return;
      if (reminderDue(running, elapsedSeconds(running, now), snooze.current.key === key ? snooze.current.until : 0, now)) {
        setFocusId(running.id);
        setReminder(true);
      }
    };
    check();
    const timer = setInterval(check, 10000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [running, sheetOpen, reminder, enabled]);

  async function perform(id: string, run: () => Promise<void>) {
    if (locked.current || busy) return false;
    locked.current = true;
    setBusy(id);
    try {
      await run();
      dismiss();
      return true;
    } catch (error) {
      notify(error instanceof StudyError ? error.message : "未确认操作是否成功，请检查网络和最新记录。");
      return false;
    } finally {
      try {
        await load();
      } finally {
        setBusy(null);
        locked.current = false;
      }
    }
  }

  async function patch(task: Task, change: Changes) {
    if (!await updateCloudTaskIfUnchanged(familyCode, task, change)) {
      throw new StudyError("作业已在别处变动，请核对最新记录。");
    }
  }

  async function finishOne(task: Task, change: Changes, date: string) {
    await patch(task, change);
    const points = completionPoints(task, date);
    if (points) {
      try {
        await addCloudLedger(familyCode, points > 0 ? "earn" : "adjust", points,
          (getTaskDueDate(task) < date ? "逾期完成" : "按时完成") + "作业：" + task.title, "complete:" + familyCode + ":" + task.id);
      } catch {
        throw new StudyError("作业已完成，积分写入未确认，请家长核对明细。");
      }
    }
    return points;
  }

  function start(task?: Task, ago?: number, fromPicker = false) {
    const target = task ?? total;
    if (target?.status === "running") {
      setFocusId(target.id);
      return;
    }
    if (running && !fromPicker && !window.confirm("暂停「" + running.title + "」，开始「" + (target?.title ?? "总计时") + "」吗？")) return;
    const now = Date.now();
    const startAt = ago ?? now;
    if (ago !== undefined) {
      const error = intervalError(tasks, startAt, now, now);
      if (error) { notify(error); return; }
    }
    const item = target ?? makeSession(now, remainingMinutes(pending, tasks, now));
    return perform(item.id, async () => {
      if (running) await patch(running, closeRun(running, now, false));
      const next = { status: "running" as const, startTime: new Date(startAt).toISOString(), estimated: ago !== undefined };
      if (target) await patch(target, next);
      else await addCloudTask(familyCode, { ...item, ...next });
      setFocusId(item.id);
      setSheetOpen(false);
    });
  }

  function pause(task: Task, end = Date.now(), estimated = false) {
    if (task.status !== "running") return;
    return perform(task.id, async () => {
      await patch(task, closeRun(task, end, false, runningStart(task), estimated));
    });
  }

  function complete(task: Task, next?: Task) {
    if (task.status === "completed" || isTotalSession(task)) return;
    return perform(task.id, async () => {
      const now = Date.now();
      const points = await finishOne(task, closeRun(task, now, true), localDay(now));
      close();
      if (next && next.id !== task.id && (!running || running.id === task.id)) {
        await patch(next, { status: "running", startTime: new Date(now).toISOString(), estimated: false });
        setFocusId(next.id);
      }
      notify("完成了「" + task.title + "」" + (points ? "，积分 " + (points > 0 ? "+" : "") + points : ""));
    });
  }

  function record({start, end, current, total: combined, selected, allocation, estimated}: RecordDraft) {
    const now = Date.now();
    const live = current?.status === "running";
    const date = localDay(end);
    if (current && current.status !== "running" && current.status !== "paused") return;
    if (live || !current) {
      const error = intervalError(tasks, start, end, now, current?.id);
      if (error) return notify(error);
    }
    if (!combined && !selected.length) return notify("请选择完成的作业。");
    if (allocation && (allocation.some(n => !Number.isInteger(n) || n <= 0) || allocation.length !== selected.length
      || allocation.reduce((a,b) => a+b,0) !== Math.floor((end-start)/60000))) return notify("每项至少 1 分钟，合计需与这段时间一致。");
    return perform(current?.id ?? "record", async () => {
      let points = 0;
      if (combined) {
        const session = current ?? makeSession(start, 0);
        const change = closeRun(session, end, true, live || !current ? start : NaN, estimated);
        if (current) await patch(current, change);
        else await addCloudTask(familyCode, { ...session, ...change, startTime: change.startTime ?? undefined });
        for (const item of selected) {
          points += await finishOne(item, { status: "completed", endTime: new Date(end).toISOString(), totalSessionId: session.id }, date);
        }
      } else {
        let cursor = start;
        for (const [i, item] of selected.entries()) {
          const until = allocation && i < selected.length - 1 ? cursor + allocation[i] * 60000 : end;
          points += await finishOne(item, closeRun(item, until, true, cursor, estimated || !!allocation), date);
          cursor = until;
        }
      }
      close();
      notify((selected.length ? "完成 " + selected.length + " 项作业" : "已保存总时间") + (points ? "，积分 " + (points > 0 ? "+" : "") + points : ""));
    });
  }

  return { focus, running, total, start, pause, complete, record, close, dismiss, reminder, open: setFocusId,
    sheetOpen, setSheetOpen, busy: !!busy };
}

class StudyError extends Error {}
export type StudyController = ReturnType<typeof useStudyController>;
