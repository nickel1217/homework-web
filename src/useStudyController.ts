import { useEffect, useRef, useState } from "react";
import { queueNew, queuePatch, type Changes } from "./offline";
import { creditedTasks, guardRun, reminderStamp, smartReminderMinutes } from "./timerCare";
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

export function useStudyController({ familyCode, tasks, pending, busy, setBusy, load, notify, enabled }: Options) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const [reminder, setReminder] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const snooze = useRef({ key: "", until: 0 });
  const locked = useRef(false);
  const focus = tasks.find(t => t.id === focusId && t.status !== "completed");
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

  function stillStudying() {
    if (!running || guardRun(running,Date.now())) return;
    return perform(running.id,()=>patch(running,{remindAt:new Date(Date.now()+10*60000).toISOString()}));
  }

  useEffect(() => {
    if (!enabled || !running) {
      setReminder(false);
      return;
    }
    const threshold = smartReminderMinutes(running,tasks);
    const check = () => {
      const key = running.id + running.startTime;
      const now = Date.now();
      if (document.hidden || locked.current || busy) return;
      const stopped = guardRun(running,now);
      if (stopped) {
        close();
        if (navigator.onLine) void load();
        else void perform(running.id,()=>patch(running,stopped));
        return;
      }
      if (sheetOpen || reminder || now < (snooze.current.key===key ? snooze.current.until : 0)) return;
      if (running.remindAt ? now>=Date.parse(running.remindAt) :
        reminderDue(running, elapsedSeconds(running, now), snooze.current.key === key ? snooze.current.until : 0, now, threshold)) {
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
  }, [running, tasks, sheetOpen, reminder, enabled, busy]);

  async function perform(id: string, run: () => void) {
    if (locked.current || busy) return false;
    locked.current = true;
    setBusy(id);
    try {
      run();
      dismiss();
      return true;
    } catch {
      notify("本机保存失败，请检查浏览器剩余空间后重试。");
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

  // Queue every transition before syncing, even online. This includes the
  // uncertain case where Wi-Fi disappears while a request is in flight.
  function patch(task:Task, change:Changes) {
    queuePatch(familyCode,task,change);
  }

  function finishOne(task: Task, change: Changes, date: string) {
    const points = completionPoints(task,date);
    queuePatch(familyCode,task,change,points ? {
      id:"complete:"+familyCode+":"+task.id, type:points>0?"earn":"adjust", points,
      reason:(getTaskDueDate(task)<date?"逾期完成":"按时完成")+"作业："+task.title,
      createdAt:new Date().toISOString(),
    } : undefined);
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
    const item = target ?? makeSession(now, remainingMinutes(creditedTasks(pending), creditedTasks(tasks), now));
    return perform(item.id, () => {
      if (running) patch(running, guardRun(running,now) ?? closeRun(running, now, false));
      const next = { status: "running" as const, startTime: new Date(startAt).toISOString(), estimated: ago !== undefined,
        remindAt: reminderStamp(item,tasks,now) };
      if (target) patch(target, next);
      else queueNew(familyCode,[{ ...item, ...next }]);
      setFocusId(item.id);
      setSheetOpen(false);
    });
  }

  function pause(task: Task, end = Date.now(), estimated = false) {
    if (task.status !== "running") return;
    return perform(task.id, () => {
      patch(task, guardRun(task,end) ?? closeRun(task, end, false, runningStart(task), estimated));
    });
  }

  function complete(task: Task, next?: Task) {
    if (task.status === "completed" || isTotalSession(task)) return;
    return perform(task.id, () => {
      const now = Date.now();
      const stopped = guardRun(task,now);
      if (stopped) {
        patch(task,stopped);
        close();
        notify("已自动暂停，请核对时间后再完成。");
        return;
      }
      const points = finishOne(task, closeRun(task, now, true), localDay(now));
      close();
      if (next && next.id !== task.id && (!running || running.id === task.id)) {
        patch(next, { status: "running", startTime: new Date(now).toISOString(), estimated: false, remindAt:reminderStamp(next,tasks,now) });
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
    return perform(current?.id ?? "record", () => {
      let points = 0;
      if (combined) {
        const session = current ?? makeSession(start, 0);
        const change = closeRun(session, end, true, live || !current ? start : NaN, estimated);
        if (current) patch(current, change);
        else queueNew(familyCode,[{ ...session, ...change, startTime: change.startTime ?? undefined }]);
        for (const item of selected) {
          points += finishOne(item, { status: "completed", endTime: new Date(end).toISOString(), totalSessionId: session.id }, date);
        }
      } else {
        let cursor = start;
        for (const [i, item] of selected.entries()) {
          const until = allocation && i < selected.length - 1 ? cursor + allocation[i] * 60000 : end;
          points += finishOne(item, closeRun(item, until, true, cursor, estimated || !!allocation), date);
          cursor = until;
        }
      }
      close();
      notify((selected.length ? "完成 " + selected.length + " 项作业" : "已保存总时间") + (points ? "，积分 " + (points > 0 ? "+" : "") + points : ""));
    });
  }

  return { focus, running, total, start, pause, complete, record, close, dismiss, stillStudying, reminder, open: setFocusId,
    sheetOpen, setSheetOpen, busy: !!busy };
}

export type StudyController = ReturnType<typeof useStudyController>;
