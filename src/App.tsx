import {
  Award,
  Camera,
  ChevronRight,
  Play,
  RefreshCw,
  X,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock,
  CloudSun,
  Download,
  Gift,
  GraduationCap,
  Home,
  Leaf,
  Loader2,
  Medal,
  Pencil,
  Plus,
  RotateCcw,
  Rocket,
  Save,
  Settings,
  Sparkles,
  Star,
  Sun,
  Target,
  Timer,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { badgeProgress } from "./badgeRules";
import { BadgeGoal, BadgeWall, BadgeCelebration, type BadgeFilter } from "./Badges";
import { RewardShop, WishGoal } from "./RewardShop";
import { Companion } from "./Companion";
import { growCompanion, type CompanionProfile } from "./companionLogic";
import { TimerReview } from "./TimerReview";
import { LearningReview } from "./LearningReview";
import { useNotebook } from "./Notebook";
import { applyPending, cachedFamily, discardPending, flushPending, pendingWrites, queueNew, queuePatch, remember, safeSnapshot } from "./offline";
import { ScoreTrend } from "./ScoreTrend";
import { PlanetScene } from "./PlanetScene";
import { Welcome } from "./Welcome";
import { parseBackup } from "./backup";
import { elapsedSeconds, formatClock, getTaskDueDate, getTaskElapsedMinutes, toEditableTaskPatch } from "./taskLogic";
import "./workspace.css";
import { loadOcrPreferences, type OcrDraftTask } from "./ocr";
import { OcrSettings } from "./OcrSettings";
import { BuddyChat } from "./BuddyChat";
import { BuddySettings } from "./BuddySettings";
import { buddyKey, buddySubjects, loadBuddy } from "./buddy";
import { wishProgress } from "./redemptions";
import { HomeworkImport } from "./HomeworkImport";
import { ChildHome, StudyDialog, TotalHistory } from "./Study";
import { useStudyController } from "./useStudyController";
import { isTotalSession } from "./studyData";
import { closeRun, studyMinutesOn, studyRanges } from "./studyLogic";
import {
  addCloudExam,
  addCloudLedger,
  addCloudTasks, redeemCloudReward, resolveCloudReward, saveCompanion, saveWish,
  addCloudTaskDeletion,
  DEFAULT_FAMILY_CODE,
  deleteCloudLedger,
  deleteCloudTask,
  deleteCloudTaskDailyPlans,
  ensureCloudSeedData,
  fetchCloudData,
  fetchCloudTaskDeletionIds,
  getPointBalance,
  refreshCloudBadges,
  restoreCloudBackup,
  updateCloudSettings,
  updateCloudTaskIfUnchanged,
  deleteCloudExam,
  deleteCloudSubject,
  updateCloudExam,
  upsertCloudSubject,
  upsertCloudTaskDailyPlans,
} from "./supabase";
import type { AppSettings, BackupData, Badge, ExamRecord, PointLedger, Reward, Subject, Task } from "./types";

type Tab = "dashboard" | "tasks" | "exams" | "stats" | "badges" | "rewards" | "subjects" | "settings";
type TaskSort = "default" | "time" | "subject" | "type" | "status";
type LedgerRange = "7d" | "30d" | "all" | "custom";
type ThemeId = "cloud" | "candy" | "forest" | "space" | "sunshine";
type RepeatTaskAction = { action: "edit" | "delete"; task: Task };
type AppState = {
  tasks: Task[];
  exams: ExamRecord[];
  badges: Badge[];
  rewards: Reward[];
  subjects: Subject[];
  ledger: PointLedger[];
  settings?: AppSettings;
  points: number;
};

const tabs: Array<{ id: Tab; label: string; icon: React.ElementType }> = [
  { id: "dashboard", label: "首页", icon: Home },
  { id: "tasks", label: "计划", icon: Timer },
  { id: "exams", label: "成绩", icon: Award },
  { id: "stats", label: "统计", icon: BarChart3 },
  { id: "badges", label: "勋章", icon: Medal },
  { id: "rewards", label: "奖励", icon: Gift },
  { id: "subjects", label: "科目", icon: BookOpen },
  { id: "settings", label: "设置", icon: Settings },
];

const palette = ["#2563eb", "#16a34a", "#f59e0b", "#9333ea", "#ef4444", "#0d9488"];
const assignmentTypes = ["课堂作业", "课外作业"] as const;
const defaultRepeatHorizonDays = 90;
const examTypes = ["单元测试", "随堂测试", "月考", "期中期末考试"];
const grades = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级", "初一", "初二", "初三", "高一", "高二", "高三"];
const semesters = ["上学期", "下学期"];
const themeOptions: Array<{ id: ThemeId; name: string; description: string; icon: React.ElementType; colors: [string, string] }> = [
  { id: "cloud", name: "云朵蓝", description: "清爽安静，适合每天使用", icon: CloudSun, colors: ["#2563eb", "#dbeafe"] },
  { id: "candy", name: "草莓糖", description: "粉红糖果和圆点泡泡", icon: Sparkles, colors: ["#db2777", "#fce7f3"] },
  { id: "forest", name: "森林探险", description: "嫩绿叶子和自然活力", icon: Leaf, colors: ["#15803d", "#dcfce7"] },
  { id: "space", name: "星际旅行", description: "紫色星光和宇航梦想", icon: Rocket, colors: ["#7c3aed", "#ede9fe"] },
  { id: "sunshine", name: "阳光乐园", description: "明亮橙黄，元气满满", icon: Sun, colors: ["#ea580c", "#ffedd5"] },
];
const fallbackSubjects: Subject[] = [
  { id: "chinese", name: "语文", color: "#ef4444", showOnHome: true, sortOrder: 1 },
  { id: "math", name: "数学", color: "#2563eb", showOnHome: true, sortOrder: 2 },
  { id: "english", name: "英语", color: "#16a34a", showOnHome: true, sortOrder: 3 },
  { id: "science", name: "科学", color: "#9333ea", showOnHome: true, sortOrder: 4 },
  { id: "reading", name: "阅读", color: "#f59e0b", showOnHome: true, sortOrder: 5 },
  { id: "other", name: "其他", color: "#0d9488", showOnHome: false, sortOrder: 6 },
];

const today = () => toLocalDateInputValue(new Date());
const nowIso = () => new Date().toISOString();
const familyCodeKey = "homework-web-family-code";
const userRoleKey = "homework-web-user-role";
const themeKey = "homework-web-theme";

function emptyTask(startDate = today()): Omit<Task, "id" | "createdAt"> {
  return {
    category: "语文",
    assignmentType: "课堂作业",
    title: "",
    description: "",
    plannedMinutes: 30,
    actualMinutes: 0,
    status: "pending",
    repeatType: "none",
    startDate,
    autoComplete: false,
    rewardPoints: 1,
    penaltyPoints: 1,
    overduePoints: 0,
  };
}

function App() {
  const [theme, setTheme] = useState<ThemeId>(() => normalizeTheme(localStorage.getItem(themeKey)));
  const [familyCode] = useState(() => localStorage.getItem(familyCodeKey) ?? DEFAULT_FAMILY_CODE);
  const [familyCodeDraft, setFamilyCodeDraft] = useState(() => localStorage.getItem(familyCodeKey) ?? DEFAULT_FAMILY_CODE);
  const [userRole, setUserRole] = useState<"student" | "parent" | null>(() => (localStorage.getItem(userRoleKey) as "student" | "parent" | null) ?? null);
  const [taskForm, setTaskForm] = useState<"manual" | null>(null);
  const [importDate, setImportDate] = useState<string | null>(null);
  const [taskFormError, setTaskFormError] = useState("");
  const [savingTask, setSavingTask] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("dashboard");
  const [state, setState] = useState<AppState>({
    tasks: [],
    exams: [],
    badges: [],
    rewards: [],
    subjects: [],
    ledger: [],
    points: 0,
  });
  const [taskDraft, setTaskDraft] = useState(emptyTask());
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const taskEditorRef = useRef<HTMLDivElement | null>(null);
  const taskTitleInputRef = useRef<HTMLInputElement | null>(null);
  const [currentDate, setCurrentDate] = useState(today());
  const [selectedTaskDate, setSelectedTaskDate] = useState(today());
  const [hideCompletedTasks, setHideCompletedTasks] = useState(false);
  const [taskSubjectFilter, setTaskSubjectFilter] = useState("全部学科");
  const [taskTypeFilter, setTaskTypeFilter] = useState("全部类别");
  const [taskStatusFilter, setTaskStatusFilter] = useState("全部状态");
  const [taskSort, setTaskSort] = useState<TaskSort>("default");
  const [examDraft, setExamDraft] = useState({
    subject: "数学",
    examType: "单元测试",
    grade: "三年级",
    semester: "下学期",
    examName: "",
    score: 95,
    totalScore: 100,
    averageScore: 0,
    classRank: 0,
    rewardPoints: 0,
    examDate: today(),
  });
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [examError, setExamError] = useState("");
  const [examSubjectFilter, setExamSubjectFilter] = useState("全部学科");
  const [examTypeFilter, setExamTypeFilter] = useState("全部类别");
  const [examGradeFilter, setExamGradeFilter] = useState("全部年级");
  const [examSemesterFilter, setExamSemesterFilter] = useState("全部学期");
  const [subjectDraft, setSubjectDraft] = useState<Subject>({ id: "", name: "", color: "#2563eb", showOnHome: true, sortOrder: 10 });
  const [badgeFilter, setBadgeFilter] = useState<BadgeFilter>("all");
  const pinKey = "homework-web-badge-target:" + familyCode;
  const [pinned, setPinned] = useState(() => localStorage.getItem(pinKey) ?? "");
  const pinBadge = (id: string) => {
    setPinned(id);
    if (id) localStorage.setItem(pinKey, id);
    else localStorage.removeItem(pinKey);
  };
  const [ledgerDraft, setLedgerDraft] = useState({ reason: "", points: 0 });
  const [ledgerRange, setLedgerRange] = useState<LedgerRange>("7d");
  const [ledgerDateFrom, setLedgerDateFrom] = useState(() => addLocalDays(today(), -6));
  const [ledgerDateTo, setLedgerDateTo] = useState(today());
  const [statsDate, setStatsDate] = useState(today());
  const [statsRange, setStatsRange] = useState<"day" | "week" | "month">("week");
  const [ocrConfig, setOcrConfig] = useState(() => loadOcrPreferences(familyCode));
  const [buddy, setBuddy] = useState(() => loadBuddy(familyCode));
  useEffect(()=>{
    const refresh=(event:StorageEvent)=>{
      if (event.key===null || event.key===buddyKey(familyCode)) setBuddy(loadBuddy(familyCode));
    };
    window.addEventListener("storage",refresh);
    return ()=>window.removeEventListener("storage",refresh);
  },[familyCode]);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [repeatTaskAction, setRepeatTaskAction] = useState<RepeatTaskAction | null>(null);
  const [editingRepeatSeriesFrom, setEditingRepeatSeriesFrom] = useState<string | null>(null);
  const [deletedTaskIds, setDeletedTaskIds] = useState<Set<string>>(new Set());
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>({
    id: "default",
    childName: "小朋友",
    parentPassword: "admin",
    badgeStartDate: today(),
  });
  const [cloudStatus, setCloudStatus] = useState("正在同步…");
  const [isCloudBusy, setIsCloudBusy] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const syncVersion = useRef(0);
  const syncing = useRef(false);
  const importing = useRef(false);
  const [restoring, setRestoring] = useState(false);
  const [posting, setPosting] = useState(false);

  const [pendingCount,setPendingCount] = useState(0);
  const [conflict,setConflict] = useState("");
  const [cacheError,setCacheError] = useState(false);
  const [snapshots,setSnapshots] = useState<BackupData[]>([]);
  const base = useRef<BackupData|undefined>(undefined);
  const book = useNotebook(familyCode,currentDate);

  function display(data:BackupData) {
    const settings = data.settings[0] ?? {id:"default",childName:"小朋友",badgeStartDate:today()};
    setDeletedTaskIds(new Set(data.deletedTaskIds ?? []));
    setState({tasks:data.tasks,exams:data.exams,badges:data.badges,rewards:data.rewards,
      subjects:data.subjects ?? [],ledger:data.ledger ?? [],settings,points:getPointBalance(data.ledger ?? [])});
  }

  const load = async () => {
    if (importing.current) return;
    const version = ++syncVersion.current;
    syncing.current = true;
    setIsCloudBusy(true);
    try {
      const queue = pendingWrites(familyCode);
      setPendingCount(queue.length);
      if (queue.length && base.current) {
        base.current = applyPending(base.current,queue);
        display(base.current);
      }
      if (!navigator.onLine) throw new Error("offline");
      let [initial, deletions] = await Promise.all([fetchCloudData(familyCode), fetchCloudTaskDeletionIds(familyCode)]);
      if (version !== syncVersion.current) return;
      if (queue.length) {
        const flush = ()=>flushPending(familyCode,initial,deletions);
        const replay = navigator.locks ? await navigator.locks.request("study-sync:"+familyCode,flush) : await flush();
        if (version !== syncVersion.current) return;
        if (replay.conflict) {
          setConflict(replay.conflict.after.title);
          setSyncFailed(true);
          setCloudStatus("云端记录有变化，本机记录未覆盖云端。");
          setPendingCount(pendingWrites(familyCode).length);
          base.current = {...initial,deletedTaskIds:[...deletions]};
          display(applyPending(base.current,queue));
          return;
        }
        initial = await fetchCloudData(familyCode);
        if (version !== syncVersion.current) return;
        base.current = {...initial,deletedTaskIds:[...deletions]};
        setPendingCount(pendingWrites(familyCode).length);
      }
      setConflict("");
      const [seeded, created] = await Promise.all([
        ensureCloudSeedData(familyCode, initial),
        ensureRepeatInstances(initial.tasks, deletions),
      ]);
      let data = seeded || created ? await fetchCloudData(familyCode) : initial;
      if (version !== syncVersion.current) return;
      if (await reconcileTasks(data.tasks)) data = await fetchCloudData(familyCode);
      if (version !== syncVersion.current) return;
      const [planned, unlocked] = await Promise.all([
        ensureDailyTaskPlans(data.tasks),
        refreshCloudBadges(familyCode, data.tasks, data.badges, data.exams, data.ledger ?? [], data.settings[0]?.badgeStartDate),
      ]);
      if (planned || unlocked) data = await fetchCloudData(familyCode);
      if (version !== syncVersion.current) return;
      const profile = data.settings[0]?.companion;
      if (profile) {
        const grown = growCompanion(profile,data.tasks);
        if (profile!==grown) {
          await saveCompanion(familyCode,profile,grown);
          data = await fetchCloudData(familyCode);
        }
      }
      if (version !== syncVersion.current) return;
      const snapshot = {...data,deletedTaskIds:[...deletions]};
      base.current = snapshot;
      display(snapshot);
      setSyncFailed(false);
      setCloudStatus("家庭数据已同步");
      void remember(familyCode,snapshot).then(()=>cachedFamily(familyCode)).then(cache=>{
        if (cache) setSnapshots(cache.daily);
        setCacheError(false);
      }).catch(()=>setCacheError(true));
    } catch {
      if (version !== syncVersion.current) return;
      setSyncFailed(true);
      setCloudStatus("暂时无法连接云端。");
      if (!base.current) {
        const cache = await cachedFamily(familyCode).catch(()=>undefined);
        if (version !== syncVersion.current) return;
        base.current = cache?.latest;
        if (cache) setSnapshots(cache.daily);
      }
      if (base.current) {
        const queue = pendingWrites(familyCode);
        setPendingCount(queue.length);
        display(applyPending(base.current,queue));
      }
    } finally {
      if (version === syncVersion.current) {
        syncing.current = false;
        setIsCloudBusy(false);
      }
    }
  };

  const ensureRepeatInstances = async (tasks: Task[], deletedTaskIds: Set<string>) => {
    const existingIds = new Set(tasks.map((task) => task.id));
    const creates: Task[] = tasks.flatMap((task) => {
      if (task.repeatType === "none" || isRepeatGeneratedInstanceTask(task)) return [];
      return getRepeatOccurrenceDates(task, getRepeatSeriesEndDate(task)).flatMap((date) => {
        const instanceId = getRepeatInstanceId(task, date);
        if (existingIds.has(instanceId) || deletedTaskIds.has(instanceId)) return [];
        existingIds.add(instanceId);
        return {
          ...task,
          id: instanceId,
          segments: undefined,
          estimated: undefined,
          totalSessionId: undefined,
          status: "pending" as const,
          actualMinutes: 0,
          startTime: undefined,
          endTime: undefined,
          startDate: date,
          createdAt: nowIso(),
        };
      });
    });
    await addCloudTasks(familyCode, creates, true);
    return creates.length;
  };

  const reconcileTasks = async (tasks: Task[]) => {
    const date = today();
    // Freeze the clock and expire in one write so a midnight penalty never drops a session.
    const changes = tasks.flatMap((task) => {
      const stale = task.status === "running" && task.startTime && getLocalDateFromIso(task.startTime) < date;
      const expired = task.autoComplete && task.status !== "completed" && task.status !== "expired"
        && getTaskDueDate(task) < date && (task.status !== "running" || stale);
      if (!stale && !expired) return [];
      return [async () => {
        const changed = await updateCloudTaskIfUnchanged(familyCode, task, {
          ...(stale ? closeRun(task, Date.now(), isTotalSession(task)) : {}),
          status: isTotalSession(task) ? "completed" : expired ? "expired" : "paused",
        });
        if (changed && expired && task.penaltyPoints > 0) {
          await addCloudLedger(familyCode, "adjust", -task.penaltyPoints, `未按期完成作业：${task.title}`, `penalty:${familyCode}:${task.id}`);
        }
      }];
    });
    await Promise.all(changes.map((change) => change()));
    return changes.length > 0;
  };

  const ensureDailyTaskPlans = async (tasks: Task[]) => {
    const planDate = today();
    const plans = tasks
      .filter(
        (task) =>
          isMultiDaySingleTask(task) &&
          task.status !== "completed" &&
          task.status !== "expired" &&
          task.startDate <= planDate &&
          planDate <= (task.endDate ?? task.startDate) &&
          task.dailyPlans?.[planDate] === undefined,
      )
      .map((task) => ({
        taskId: task.id,
        planDate,
        plannedMinutes: Math.max(0, (task.plannedMinutes ?? 0) - (task.actualMinutes ?? 0)),
      }));
    await upsertCloudTaskDailyPlans(familyCode, plans);
    return plans.length > 0;
  };

  useEffect(() => {
    void load();
    return () => { syncVersion.current++; };
  }, [currentDate, familyCode]);

  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      const date = today();
      if (currentDate !== date) {
        setSelectedTaskDate((previous) => previous === currentDate ? date : previous);
        setStatsDate((previous) => previous === currentDate ? date : previous);
        setCurrentDate(date);
      } else if ((userRole || syncFailed) && !isCloudBusy && !busyTaskId && !savingTask) {
        void load();
      }
    };
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [currentDate, userRole, isCloudBusy, busyTaskId, savingTask, state.settings, syncFailed]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(themeKey, theme);
  }, [theme]);

  useEffect(() => {
    if (state.settings) {
      setSettingsDraft(state.settings);
    }
  }, [state.settings?.id, state.settings?.childName, state.settings?.parentPassword, state.settings?.badgeStartDate]);

  useEffect(() => {
    if (userRole !== "parent" && ["subjects", "settings"].includes(activeTab)) {
      setActiveTab("dashboard");
    }
  }, [activeTab, userRole]);

  const todayTasks = state.tasks.filter((task) => !isTotalSession(task) && taskOverlapsDate(task, currentDate, deletedTaskIds));
  const outstanding = sortTasks(todayTasks.filter((task) => task.status !== "completed"), "status", state.subjects);
  const study = useStudyController({
    familyCode, tasks: state.tasks, pending: outstanding, busy: busyTaskId, setBusy: setBusyTaskId,
    load, notify: setNotice, enabled: !!userRole && !restoring && !importDate && !taskToDelete && !repeatTaskAction,
  });
  const subjects = state.subjects.length > 0 ? state.subjects : fallbackSubjects;
  const visibleSubjects = useMemo(() => subjects.filter((subject) => subject.showOnHome), [subjects]);
  const visibleTabs = tabs.filter((tab) => userRole === "parent" || !["subjects", "settings"].includes(tab.id));
  const completedToday = todayTasks.filter((task) => isTaskCompletedOnDate(task, today()));
  const studyMinutesToday = state.tasks.reduce((sum, task) => sum + studyMinutesOn(task, currentDate), 0);
  const completionRate = todayTasks.length === 0 ? 0 : Math.round((completedToday.length / todayTasks.length) * 100);
  const filteredTasks = sortTasks(
    state.tasks.filter(
      (task) =>
        !isTotalSession(task) && taskOverlapsDate(task, selectedTaskDate, deletedTaskIds) &&
        (!hideCompletedTasks || task.status !== "completed") &&
        (taskSubjectFilter === "全部学科" || task.category === taskSubjectFilter) &&
        (taskTypeFilter === "全部类别" || task.assignmentType === taskTypeFilter) &&
        (taskStatusFilter === "全部状态" || task.status === taskStatusFilter),
    ),
    taskSort,
    subjects,
  );
  const selectedDateCompleted = filteredTasks.filter((task) => isTaskCompletedOnDate(task, selectedTaskDate)).length;
  const filteredExams = state.exams.filter(
    (exam) =>
      (examSubjectFilter === "全部学科" || exam.subject === examSubjectFilter) &&
      (examTypeFilter === "全部类别" || exam.examType === examTypeFilter) &&
      (examGradeFilter === "全部年级" || exam.grade === examGradeFilter) &&
      (examSemesterFilter === "全部学期" || exam.semester === examSemesterFilter),
  );
  const weekDays = getWeekDays(selectedTaskDate);

  const progress = useMemo(
    () => badgeProgress(state.tasks, state.exams, state.ledger, state.badges, state.settings?.badgeStartDate, currentDate),
    [state.tasks, state.exams, state.ledger, state.badges, state.settings?.badgeStartDate, currentDate],
  );

  const statsWindow = useMemo(() => getStatsWindow(statsDate, statsRange), [statsDate, statsRange]);
  const statsDates = useMemo(() => getDateRange(statsWindow.start, statsWindow.end), [statsWindow]);
  const dailyTimeStats = useMemo(() => {
    const map = new Map<string, { label: string; date: string; minutes: number; planned: number; completed: number; total: number }>();
    for (const day of statsDates) {
      map.set(day, { label: day.slice(5), date: day, minutes: 0, planned: 0, completed: 0, total: 0 });
    }
    for (const task of state.tasks) {
      for (const date of statsDates) {
        const item = map.get(date);
        if (!item) continue;
        item.minutes += studyMinutesOn(task, date);
        if (isTotalSession(task) || !taskOverlapsDate(task, date, deletedTaskIds)) continue;
        item.planned += getTaskPlannedMinutesForDate(task, date);
        item.total += getTaskTodoCountForDate(task, date);
        if (isTaskCompletedOnDate(task, date)) item.completed += 1;
      }
    }
    return [...map.values()];
  }, [state.tasks, statsDates, deletedTaskIds]);
  const subjectTimeStats = useMemo(() => {
    const map = new Map<string, { label: string; date: string; subject: string; minutes: number; planned: number; completed: number; total: number }>();
    for (const task of state.tasks) {
      const minutes = studyMinutesOn(task, statsDate);
      const scheduled = !isTotalSession(task) && taskOverlapsDate(task, statsDate, deletedTaskIds);
      if (!minutes && !scheduled) continue;
      const item = map.get(task.category) ?? { label: task.category, date: statsDate, subject: task.category, minutes: 0, planned: 0, completed: 0, total: 0 };
      item.minutes += minutes;
      if (scheduled) {
        item.planned += getTaskPlannedMinutesForDate(task, statsDate);
        item.total += getTaskTodoCountForDate(task, statsDate);
        if (isTaskCompletedOnDate(task, statsDate)) item.completed += 1;
      }
      map.set(task.category, item);
    }
    return [...map.values()];
  }, [state.tasks, statsDate, deletedTaskIds]);
  const timeComparisonStats = statsRange === "day" ? subjectTimeStats : dailyTimeStats;
  const timeComparisonTitle = statsRange === "day" ? "各学科计划用时 / 实际用时" : "每日计划用时 / 实际用时";
  const completionTitle = statsRange === "day" ? "各学科完成任务" : "每日完成任务";
  const statsSummary = useMemo(
    () => dailyTimeStats.reduce((sum, item) => ({ planned: sum.planned + item.planned, minutes: sum.minutes + item.minutes, completed: sum.completed + item.completed, total: sum.total + item.total }), { planned: 0, minutes: 0, completed: 0, total: 0 }),
    [dailyTimeStats],
  );

  const categoryStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const task of state.tasks) {
      for (const date of statsDates) {
        const minutes = studyMinutesOn(task, date);
        if (minutes) map.set(task.category, (map.get(task.category) ?? 0) + minutes);
      }
    }
    return [...map.entries()].map(([name, value]) => ({ name, value }));
  }, [state.tasks, statsDates]);
  const studyTimeline = useMemo(() => buildStudyTimeline(state.tasks, statsDates, deletedTaskIds), [state.tasks, statsDates, deletedTaskIds]);
  const filteredLedger = useMemo(() => filterLedger(state.ledger, ledgerRange, ledgerDateFrom, ledgerDateTo), [state.ledger, ledgerRange, ledgerDateFrom, ledgerDateTo]);

  const resetTaskFilters = () => {
    setHideCompletedTasks(false);
    setTaskStatusFilter("全部状态");
    setTaskSubjectFilter("全部学科");
    setTaskTypeFilter("全部类别");
  };

  const showPlans = (add = false) => {
    resetTaskFilters();
    setSelectedTaskDate(today());
    setTaskForm(add ? "manual" : null);
    if (add && !editingTaskId && !taskDraft.title) setTaskDraft({ ...taskDraft, startDate: today() });
    setActiveTab("tasks");
    window.scrollTo(0, 0);
  };

  const addTask = async () => {
    if (savingTask) return;
    if (editingTaskId && syncFailed) return setTaskFormError("修改已有计划需联网，当前可以新增作业。");
    if (!taskDraft.title.trim()) return setTaskFormError("请填写作业名称。");
    if (!taskDraft.startDate || (taskDraft.endDate && taskDraft.endDate < taskDraft.startDate)) {
      return setTaskFormError("请检查日期，结束日期不能早于开始日期。");
    }
    if (taskDraft.repeatType === "weekly" && !taskDraft.repeatDays?.length) return setTaskFormError("请选择每周要做作业的日子。");
    if (!taskDraft.plannedMinutes || taskDraft.plannedMinutes < 1) return setTaskFormError("计划时间至少为 1 分钟。");
    const current = state.tasks.find((item) => item.id === editingTaskId);
    if (editingTaskId && !current) return setTaskFormError("作业已被删除，请取消修改后重新添加。");
    const task = normalizeTaskPoints({
      ...taskDraft,
      id: editingTaskId ?? crypto.randomUUID(),
      title: taskDraft.title.trim(),
      createdAt: current?.createdAt ?? nowIso(),
    });
    setTaskFormError("");
    setSavingTask(true);
    try {
      if (current) {
        const targets = editingRepeatSeriesFrom ? getRepeatSeriesTasks(current, state.tasks, editingRepeatSeriesFrom) : [current];
        const saved = await Promise.all(targets.map((item) =>
          updateCloudTaskIfUnchanged(familyCode, item, toEditableTaskPatch(editingRepeatSeriesFrom ? { ...task, startDate: item.startDate } : task)),
        ));
        if (saved.includes(false)) {
          await load();
          return setTaskFormError("部分作业已变动，请核对后再修改。");
        }
      } else {
        queueNew(familyCode,buildRepeatSeriesTasks(task));
      }
      setSelectedTaskDate(task.startDate);
      resetTaskFilters();
      setTaskDraft(current ? emptyTask(currentDate) : getNextTaskDraft(taskDraft, currentDate));
      setEditingTaskId(null);
      setEditingRepeatSeriesFrom(null);
      setTaskForm(null);
      setNotice(current ? "作业已修改" : "作业已添加");
      await load();
    } catch {
      setTaskFormError("保存失败，请检查网络后再试。");
    } finally {
      setSavingTask(false);
    }
  };

  const requestEditTask = (task: Task) => {
    if (isRepeatRelatedTask(task, state.tasks)) {
      setRepeatTaskAction({ action: "edit", task });
      return;
    }
    editTask(task);
  };

  const editRepeatTask = (task: Task, scope: "single" | "series") => {
    setRepeatTaskAction(null);
    if (scope === "series") {
      setEditingRepeatSeriesFrom(task.startDate);
      editTask(task);
      return;
    }
    setEditingRepeatSeriesFrom(null);
    editTask(task);
  };

  const enterAsStudent = () => {
    localStorage.setItem(userRoleKey, "student");
    setUserRole("student");
  };

  const enterAsParent = (password: string) => {
    if (syncFailed && !state.settings?.parentPassword) {setNotice("请联网后验证家长密码。");return false;}
    if (!state.settings || password.trim() !== (state.settings.parentPassword || "admin")) return false;
    localStorage.setItem(userRoleKey, "parent");
    setUserRole("parent");
    return true;
  };

  const switchRole = () => {
    localStorage.removeItem(userRoleKey);
    setImportDate(null);
    study.close();
    setUserRole(null);
    setActiveTab("dashboard");
  };

  const requestDeleteTask = (task: Task) => {
    if (isRepeatRelatedTask(task, state.tasks)) {
      setRepeatTaskAction({ action: "delete", task });
      return;
    }
    setTaskToDelete(task);
  };

  const deleteTask = async (task: Task, scope: "single" | "series" = "single") => {
    if (syncFailed || pendingWrites(familyCode).length) return setNotice("同步完成后才能删除。");
    setBusyTaskId(task.id);
    try {
      setCloudStatus(`正在删除：${task.title}`);
      const tasksToDelete = scope === "series" ? getRepeatSeriesTasks(task, state.tasks, task.startDate) : [task];
      const deletionIds = tasksToDelete.map(getRepeatDeletionIdForTask).filter((id): id is string => Boolean(id));
      if (deletionIds.length > 0) {
        await Promise.all(deletionIds.map((deletionId) => addCloudTaskDeletion(familyCode, deletionId)));
        setDeletedTaskIds((current) => new Set([...current, ...deletionIds]));
      }
      await Promise.all(
        tasksToDelete.map(async (item) => {
          await deleteCloudTaskDailyPlans(familyCode, item.id);
          await deleteCloudTask(familyCode, item.id);
        }),
      );
      setState((current) => ({
        ...current,
        tasks: current.tasks.filter((item) => !tasksToDelete.some((deletedTask) => deletedTask.id === item.id)),
      }));
      if (editingTaskId && tasksToDelete.some((item) => item.id === editingTaskId)) cancelTaskEdit();
      if (tasksToDelete.some((item) => item.id === study.focus?.id)) study.close();
      setTaskToDelete(null);
      setRepeatTaskAction(null);
      setCloudStatus(scope === "series" ? `已删除重复序列：${task.title}` : `已删除：${task.title}`);
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "任务删除失败");
    } finally {
      setBusyTaskId(null);
    }
  };

  const editTask = (task: Task) => {
    setActiveTab("tasks");
    setTaskForm("manual");
    setTaskFormError("");
    setEditingTaskId(task.id);
    setTaskDraft({
      category: task.category,
      assignmentType: task.assignmentType ?? "课外作业",
      title: task.title,
      description: task.description ?? "",
      plannedMinutes: task.plannedMinutes ?? 30,
      actualMinutes: task.actualMinutes ?? 0,
      startTime: task.startTime,
      endTime: task.endTime,
      status: task.status,
      repeatType: task.repeatType,
      repeatDays: task.repeatDays,
      startDate: task.startDate,
      endDate: task.endDate,
      autoComplete: task.autoComplete,
      rewardPoints: task.rewardPoints,
      penaltyPoints: task.penaltyPoints,
      overduePoints: task.overduePoints,
    });
    window.requestAnimationFrame(() => {
      taskEditorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => taskTitleInputRef.current?.focus(), 450);
    });
  };

  const cancelTaskEdit = () => {
    setEditingTaskId(null);
    setEditingRepeatSeriesFrom(null);
    setTaskDraft(emptyTask(currentDate));
    setTaskFormError("");
    setTaskForm(null);
  };

  const addExam = async () => {
    if (syncFailed) return setExamError("成绩需要联网保存，请先同步。");
    if (!examDraft.examDate) return setExamError("请选择考试日期。");
    if (!examDraft.examName.trim()) {
      setExamError("请填写考试名称。");
      return;
    }
    if (!Number.isFinite(examDraft.totalScore) || examDraft.totalScore <= 0) {
      setExamError("满分必须大于 0。");
      return;
    }
    if (!Number.isFinite(examDraft.score) || examDraft.score < 0 || examDraft.score > examDraft.totalScore) {
      setExamError("得分应在 0 到满分之间。");
      return;
    }
    if (!Number.isFinite(examDraft.averageScore) || examDraft.averageScore < 0 || examDraft.averageScore > examDraft.totalScore) {
      setExamError("平均分应在 0 到满分之间；没有数据时可填写 0。");
      return;
    }
    setExamError("");
    const exam = {
      ...examDraft,
      id: editingExamId ?? crypto.randomUUID(),
      examName: examDraft.examName.trim(),
      averageScore: examDraft.averageScore > 0 ? examDraft.averageScore : undefined,
      classRank: examDraft.classRank > 0 ? examDraft.classRank : undefined,
      rewardPoints: 0,
    };
    if (editingExamId) await updateCloudExam(familyCode, exam);
    else await addCloudExam(familyCode, exam);
    setExamDraft({ ...examDraft, examName: "" });
    setEditingExamId(null);
    await load();
  };

  const editExam = (exam: ExamRecord) => {
    setExamError("");
    setEditingExamId(exam.id);
    setExamDraft({
      subject: exam.subject,
      examType: exam.examType ?? "单元测试",
      grade: exam.grade ?? "三年级",
      semester: exam.semester ?? "下学期",
      examName: exam.examName,
      score: exam.score,
      totalScore: exam.totalScore,
      averageScore: exam.averageScore ?? 0,
      classRank: exam.classRank ?? 0,
      rewardPoints: 0,
      examDate: exam.examDate,
    });
  };

  const removeExam = async (id: string) => {
    if (syncFailed) return setNotice("同步完成后才能删除成绩。");
    await deleteCloudExam(familyCode, id);
    await load();
  };

  const saveSubject = async () => {
    if (syncFailed) return setNotice("同步完成后才能保存科目。");
    if (!subjectDraft.name.trim()) return;
    if (subjects.some((s) => s.id !== subjectDraft.id && s.name === subjectDraft.name.trim())) return setNotice("这个科目已经存在。");
    const oldName = subjects.find((s) => s.id === subjectDraft.id)?.name;
    if (oldName && oldName !== subjectDraft.name.trim() && (state.tasks.some((t) => t.category === oldName) || state.exams.some((e) => e.subject === oldName))) {
      return setNotice("已有作业或成绩使用这个科目，请保留原名称。");
    }
    await upsertCloudSubject(familyCode, {
      ...subjectDraft,
      id: subjectDraft.id || crypto.randomUUID(),
      name: subjectDraft.name.trim(),
      sortOrder: subjectDraft.sortOrder || subjects.length + 1,
    });
    setSubjectDraft({ id: "", name: "", color: "#2563eb", showOnHome: true, sortOrder: subjects.length + 2 });
    await load();
  };

  const removeSubject = async (subject: Subject) => {
    if (syncFailed) return setNotice("同步完成后才能删除科目。");
    if (state.tasks.some((task) => task.category === subject.name) || state.exams.some((exam) => exam.subject === subject.name)) {
      setNotice("这个科目已有任务或成绩，暂时不能删除。");
      return;
    }
    await deleteCloudSubject(familyCode, subject.id);
    await load();
  };

  const postLedger = async (type: PointLedger["type"], points: number, reason: string) => {
    if (posting) return;
    setPosting(true);
    try {
      await addCloudLedger(familyCode, type, points, reason);
      if (type !== "spend") setLedgerDraft({ reason: "", points: 0 });
      setNotice(type === "spend" ? "兑换成功" : "积分已记录");
    } catch {
      setNotice("未确认积分是否写入，请先核对明细。");
    } finally {
      await load();
      setPosting(false);
    }
  };

  async function walletAction(action:()=>Promise<string>) {
    if (posting || syncFailed || pendingWrites(familyCode).length) return setNotice("请等学习记录同步完成后再试。");
    setPosting(true);
    try { setNotice(await action()); }
    catch { setNotice("操作结果未确认，请先核对奖励与积分记录。"); }
    finally { await load(); setPosting(false); }
  }

  const redeemReward = (reward:Reward) => {
    if (posting || !reward.enabled || state.points < reward.pointsCost) return;
    if (!window.confirm("用 " + reward.pointsCost + " 积分兑换「" + reward.title + "」吗？")) return;
    return walletAction(async()=>{
      if (!await redeemCloudReward(familyCode,reward)) return "奖励或余额已更新，请核对最新记录。";
      if (state.settings?.wishId===reward.id) await saveWish(familyCode,"",reward.id);
      return "已兑换，等待家长兑现。";
    });
  };

  const onResolve = (row:PointLedger,status:"fulfilled"|"cancelled")=>walletAction(async()=>{
    if (userRole!=="parent" || !await resolveCloudReward(familyCode,row,status)) return "这份奖励已处理，请查看最新记录。";
    return status==="cancelled" ? "已取消，积分已退回。" : "奖励已兑现！";
  });

  const onWish = (id:string)=>walletAction(async()=>{
    await saveWish(familyCode,id,state.settings?.wishId);
    return id ? "心愿已放到首页。" : "已取消心愿。";
  });

  async function onCompanion(next:CompanionProfile) {
    if (syncFailed) throw new Error("联网后再保存伙伴吧。");
    const saved = await saveCompanion(familyCode,state.settings?.companion,next);
    await load();
    if (!saved) throw new Error("另一台设备刚刚更新了伙伴，请重新打开。");
  }

  async function onFix(task:Task,change:Partial<Task>) {
    queuePatch(familyCode,task,change);
    await load();
    if (pendingWrites(familyCode).some(op=>op.after.id===task.id)) setNotice("修正已暂存，等待同步。");
  }

  const saveManualLedger = () => {
    if (!ledgerDraft.reason.trim() || !Number.isInteger(ledgerDraft.points) || ledgerDraft.points === 0) {
      return setNotice("请填写积分原因和非零整数分值。");
    }
    return postLedger(ledgerDraft.points > 0 ? "earn" : "adjust", ledgerDraft.points, ledgerDraft.reason.trim());
  };

  const removeLedger = async (id: string) => {
    await deleteCloudLedger(familyCode, id);
    await load();
  };

  function currentBackup():BackupData {
    return {
      tasks: state.tasks.filter((task) => !deletedTaskIds.has(task.id)),
      deletedTaskIds: [...deletedTaskIds],
      exams: state.exams,
      badges: state.badges,
      rewards: state.rewards,
      subjects: state.subjects,
      settings: state.settings ? [state.settings] : [],
      ledger: state.ledger,
      exportedAt: nowIso(),
    };
  }

  function download(data:BackupData, label:string) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "homework-"+label+".json";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function useCloudVersion() {
    const items = pendingWrites(familyCode);
    const blocked = items[0]?.after.id;
    if (!blocked || !window.confirm("仅放弃「"+items[0].after.title+"」尚未同步的本机操作，改用云端记录？建议先下载本机副本。")) return;
    discardPending(familyCode,items.filter(op=>op.after.id===blocked).map(op=>op.id));
    setConflict("");
    await load();
  }

  async function restoreSnapshot(snapshot:BackupData) {
    if (syncFailed || !state.settings?.parentPassword) return;
    const settings = snapshot.settings.map(s=>({...s,parentPassword:state.settings!.parentPassword}));
    await importBackup(new File([JSON.stringify({...snapshot,settings})],"snapshot.json"),"overwrite");
  }

  const importBackup = async (file: File, mode: "overwrite" | "merge") => {
    try {
      if (syncFailed || pendingWrites(familyCode).length) return setNotice("请等本机记录同步后再导入。");
      const backup = parseBackup(await file.text());
      for (const s of backup.settings) s.parentPassword ??= state.settings?.parentPassword;
      const counts = [backup.tasks.length + " 项作业", backup.exams.length + " 条成绩", backup.badges.length + " 枚勋章", backup.ledger ? backup.ledger.length + " 条积分记录" : "保留现有积分记录"];
      const warning = mode === "overwrite" ? "将覆盖当前家庭的数据，空列表也会覆盖原记录。建议先导出现有备份。确认继续吗？" : "要把这些记录合并到当前家庭吗？同 ID 的勋章和积分流水将保留当前记录。";
      if (!window.confirm(counts.join("，") + "。\n" + warning)) return;
      if (syncing.current || importing.current) return setNotice("正在同步，请稍后重试。");
      importing.current = true;
      setRestoring(true);
      try {
        await restoreCloudBackup(familyCode, backup, mode);
      } finally {
        importing.current = false;
        await load();
        setRestoring(false);
      }
      setNotice("备份已导入");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "导入失败，请检查当前数据后重试。");
    }
  };

  const saveSettings = async () => {
    if (syncFailed) return setNotice("设置需要联网保存。");
    const parentPassword = settingsDraft.parentPassword?.trim();
    if (!parentPassword) return setNotice("家长密码不能为空。");
    if (!settingsDraft.childName.trim()) return setNotice("请填写孩子的称呼。");
    const nextSettings = { ...settingsDraft, parentPassword, childName: settingsDraft.childName.trim() };
    try {
      await updateCloudSettings(familyCode, nextSettings);
      setSettingsDraft(nextSettings);
      setNotice("设置已保存");
      await load();
    } catch {
      setNotice("设置保存失败，请检查网络后再试。");
    }
  };

  const saveFamilyCode = async () => {
    const nextCode = familyCodeDraft.trim();
    if (!nextCode) return;
    if (nextCode!==familyCode && pendingWrites(familyCode).length) return setNotice("请先同步本机记录，再切换家庭。");
    localStorage.setItem(familyCodeKey, nextCode);
    if (nextCode === familyCode) return void load();
    localStorage.removeItem(userRoleKey);
    window.location.reload();
  };

  const saveImports = async (drafts: Array<OcrDraftTask & { id: string }>) => {
    if (!importDate || !drafts.length) return;
    const items: Task[] = drafts.map((draft) => ({
      ...emptyTask(importDate), id: draft.id, category: draft.category,
      assignmentType: draft.assignmentType ?? "课堂作业", title: draft.title.trim(),
      description: draft.description, plannedMinutes: draft.plannedMinutes ?? 25, createdAt: nowIso(),
    }));
    setSavingTask(true);
    try {
      queueNew(familyCode,items);
      resetTaskFilters();
      setSelectedTaskDate(importDate);
      setImportDate(null);
      setNotice("已添加 " + items.length + " 项作业");
      window.scrollTo(0, 0);
      await load();
    } finally {
      setSavingTask(false);
    }
  };

  if (!state.settings) {
    return (
      <main className="app-shell grid min-h-screen place-items-center p-5">
        <section className="app-surface rounded-3xl p-8 text-center shadow-soft" role="status">
          <Rocket className="mx-auto mb-4 text-[var(--theme-primary)]" size={38} />
          <h1 className="text-2xl font-black">成长星球</h1>
          {syncFailed && !isCloudBusy ? (
            <>
              <p className="my-4 text-slate-600">{cloudStatus}</p>
              <button className="primary-button" onClick={() => void load()}><RefreshCw size={18} />重新同步</button>
            </>
          ) : <p className="mt-4 text-slate-600"><Loader2 className="mr-2 inline animate-spin" size={18} />正在获取学习计划…</p>}
        </section>
      </main>
    );
  }

  const themes = <ThemePicker compact value={theme} onChange={setTheme} />;
  if (!userRole) {
    return <Welcome themes={themes} onStudent={enterAsStudent} onParent={enterAsParent} isDefaultPassword={(state.settings.parentPassword || "admin") === "admin"} />;
  }


  const widgets = <>
    <TimerReview tasks={state.tasks} familyCode={familyCode} today={currentDate} onFix={onFix} />
    <div className="home-motivation">
      <div className="buddy-stack">
        <Companion profile={state.settings.companion} today={currentDate} disabled={syncFailed} onSave={onCompanion}/>
        {buddy && state.settings.companion && <BuddyChat key={JSON.stringify([buddy.daily,buddy.minutes,buddy.tutor,buddy.fun])}
          profile={state.settings.companion} config={buddy} context={{
            minutes:studyMinutesToday, done:completedToday.length, pending:outstanding.length,
            focus:!!study.running, days:state.settings.companion.days.length, points:state.points,
            wishGap:wishProgress(state.rewards,state.points,state.settings.wishId)?.gap,
            subjects:buddySubjects(outstanding.map(t=>({category:t.category,minutes:getTaskPlannedMinutesForDate(t,currentDate)}))),
          }}/>}
      </div>
      <WishGoal rewards={state.rewards} points={state.points} wishId={state.settings.wishId}
        parent={userRole==="parent"} ledger={state.ledger} onVisit={()=>{setActiveTab("rewards");window.scrollTo(0,0);}}/>
    </div>
  </>;
  const wall = { badges: state.badges, ...progress, pinned, ledger: state.ledger, familyCode };
  const visitBadges = (filter: BadgeFilter = "all") => {
    setBadgeFilter(filter);
    setImportDate(null);
    setActiveTab("badges");
    window.scrollTo(0, 0);
  };
  const heroDate = parseLocalDate(currentDate);

  return (
    <main className="app-shell min-h-screen text-slate-900" data-theme={theme}>
      {!restoring && <BadgeCelebration wall={wall} hidden={!!(study.focus || study.sheetOpen || importDate || taskToDelete || repeatTaskAction)}
        onVisit={() => visitBadges("earned")} />}
      {notice && <button role="status" className="app-notice" onClick={() => setNotice("")}>{notice}<X size={16} /></button>}
      {restoring && <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/60 text-lg font-bold text-white" role="status">正在恢复备份，请勿关闭页面…</div>}
      <div className="study-space" inert={!!(restoring || study.focus || study.sheetOpen || taskToDelete || repeatTaskAction)}>
        <header className="app-sidebar site-bar shadow-soft">
          <h1><span className="theme-logo"><Rocket size={24} /></span>成长星球</h1>
          <nav aria-label="主导航">
            {visibleTabs.map(({ id, icon: Icon, label }) => (
              <button key={id} className={activeTab === id ? "nav-button nav-button-active" : "nav-button"}
                aria-current={activeTab === id && !importDate ? "page" : undefined} disabled={savingTask} onClick={() => {
                  setImportDate(null);
                  if (id === "badges") setBadgeFilter("all");
                  setActiveTab(id);
                  window.scrollTo(0, 0);
                }}>
                <Icon size={20} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="site-tools">
            {themes}
            <button className="role-button" disabled={savingTask} onClick={switchRole} title="切换身份">
              <GraduationCap size={19} />{userRole === "parent" ? "家长" : "学生"}<span> · 切换</span>
            </button>
          </div>
        </header>
        <section className="min-w-0 pb-10">
          {(syncFailed || pendingCount>0) && (
            <div className="sync-error safety-bar" role="status">
              <span>{conflict ? "「"+conflict+"」有不同版本。请家长核对本机与云端记录。" :
                syncFailed ? "当前使用本机记录，联网后会自动同步。" : "正在同步…"}
                {pendingCount>0 && " 本机待同步 "+pendingCount+" 项。"}</span>
              <button disabled={isCloudBusy} onClick={()=>void load()}>重新同步</button>
              {userRole==="parent" && conflict && <>
                <button onClick={()=>download(safeSnapshot(currentBackup()),"pending-"+today())}>下载本机副本</button>
                <button disabled={isCloudBusy} onClick={useCloudVersion}>采用云端记录</button>
              </>}
            </div>
          )}
          {importDate ? (
            <HomeworkImport date={importDate} subjects={subjects} history={state.tasks.filter(t => !isTotalSession(t))}
              config={ocrConfig} onSave={saveImports} onClose={() => setImportDate(null)} />
          ) : <>
          {activeTab === "dashboard" && userRole === "student" && (
            <ChildHome book={book} goal={<>{widgets}<BadgeGoal wall={wall} student onVisit={() => visitBadges()} /></>} study={study} tasks={todayTasks} pending={outstanding} history={state.tasks} subjects={subjects}
              name={state.settings.childName} onPhoto={() => setImportDate(currentDate)}
              onManual={() => showPlans(true)} onPlans={() => showPlans()} />
          )}
          {activeTab === "dashboard" && userRole === "parent" && (
            <div className="home-grid">
              <header className="day-hero">
                <div className="hero-copy">
                  <p><CalendarCheck size={17} />{heroDate.getMonth() + 1} 月 {heroDate.getDate()} 日 · {getChineseWeekday(currentDate)}</p>
                  <h2>{state.settings.childName || "小朋友"}，{!todayTasks.length ? "今天想学点什么？" : outstanding.length ? <>还有 <strong>{outstanding.length}</strong> 项作业</> : "今天的作业都完成啦！"}</h2>
                  <div className="hero-totals">
                    <span><CheckCircle2 />已完成 <b>{completedToday.length}/{todayTasks.length}</b></span>
                    <span><Clock />已学 <b>{studyMinutesToday}</b> 分钟</span>
                    <button onClick={() => setActiveTab("rewards")}><Star />积分 <b>{state.points}</b><ChevronRight /></button>
                  </div>
                  <div className="hero-track" role="progressbar" aria-label="今日完成率" aria-valuenow={completionRate}>
                    <i style={{ width: completionRate + "%" }} />
                  </div>
                </div>
                <PlanetScene className="hero-planet" />
              </header>
              <section className="home-card app-panel shadow-soft">
                <div className="home-heading">
                  <h2><BookOpen size={22} />今日作业</h2>
                  <button onClick={() => showPlans()}>全部计划<ChevronRight size={17} /></button>
                </div>
                {outstanding.slice(0, 3).map((task) => {
                  const color = getSubjectColor(subjects, task.category);
                  const running = task.status === "running";
                  return (
                    <div key={task.id} className="today-line">
                      <span className="today-subject" style={{ "--subject": color } as React.CSSProperties}>{task.category}</span>
                      <div>
                        <h3>{task.title}</h3>
                        <p>{running ? <><LiveClock task={task} /> · </> : task.status === "paused" ? "已暂停 · " : ""}
                          计划 {getTaskPlannedMinutesForDate(task, currentDate)} 分钟
                        </p>
                      </div>
                      <button className={running ? "secondary-button" : "primary-button"} disabled={busyTaskId !== null}
                        onClick={() => running ? study.open(task.id) : void study.start(task)}>
                        {running ? <Timer size={18} /> : <Play size={16} fill="currentColor" />}
                        {running ? "专注" : task.status === "paused" ? "继续" : "开始"}
                      </button>
                    </div>
                  );
                })}
                {!outstanding.length && (
                  <div className="home-empty">
                    <CheckCircle2 size={32} />
                    <p>{todayTasks.length ? "全部完成，休息一下吧！" : "今天还没有安排作业。"}</p>
                    <button className="secondary-button" onClick={() => showPlans(true)}><Plus size={18} />添加作业</button>
                  </div>
                )}
                {outstanding.length > 3 && <button className="more-tasks" onClick={() => showPlans()}>还有 {outstanding.length - 3} 项待完成<ChevronRight size={16} /></button>}
              </section>
              {widgets}
              <BadgeGoal wall={wall} onVisit={() => visitBadges()} />
              <TotalHistory tasks={state.tasks} date={currentDate} study={study} onRemove={requestDeleteTask} />
              <ScoreTrend exams={state.exams} subjects={visibleSubjects} />
            </div>
          )}

          {activeTab === "tasks" && (
            <div className="space-y-5">
              <div className="plan-heading">
                <h2>学习计划</h2>
                <div>
                  <button className="secondary-button" onClick={() => setImportDate(selectedTaskDate)}>
                    <Camera size={20} />拍照录入
                  </button>
                  <button className="primary-button" aria-expanded={taskForm === "manual"} onClick={() => {
                    if (!editingTaskId && !taskDraft.title) setTaskDraft({ ...taskDraft, startDate: selectedTaskDate });
                    setTaskForm(taskForm === "manual" ? null : "manual");
                  }}>
                    {taskForm === "manual" ? <X size={20} /> : <Plus size={20} />}
                    {taskForm === "manual" ? "收起表单" : editingTaskId ? "继续修改" : "添加作业"}
                  </button>
                </div>
              </div>
              {taskForm === "manual" && (
              <div className={`task-editor-target ${editingTaskId ? "task-editor-active" : ""}`} ref={taskEditorRef}>
              <Panel title={editingTaskId ? "修改作业" : "添加作业"}>
                {editingTaskId && (
                  <div className="task-edit-notice">
                    <Pencil size={20} />
                    <div>
                      <strong>正在修改：{taskDraft.title}</strong>
                      <span>调整完成后，请点击下方“保存设置”。</span>
                    </div>
                  </div>
                )}
                <div className="grid gap-3 lg:grid-cols-[140px_140px_1fr_120px_140px]">
                  <select className="input" value={taskDraft.category} onChange={(event) => setTaskDraft({ ...taskDraft, category: event.target.value })}>
                    {subjects.map((subject) => (
                      <option key={subject.id}>{subject.name}</option>
                    ))}
                  </select>
                  <select className="input" value={taskDraft.assignmentType ?? "课外作业"} onChange={(event) => setTaskDraft({ ...taskDraft, assignmentType: event.target.value as Task["assignmentType"] })}>
                    {assignmentTypes.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                  <input ref={taskTitleInputRef} className="input" placeholder="例如：数学口算 20 题" value={taskDraft.title} onChange={(event) => setTaskDraft({ ...taskDraft, title: event.target.value })} />
                  <NumberInput value={taskDraft.plannedMinutes ?? 0} suffix="分钟" onChange={(value) => setTaskDraft({ ...taskDraft, plannedMinutes: value })} />
                  <select
                    className="input"
                    value={taskDraft.repeatType}
                    onChange={(event) => setTaskDraft({ ...taskDraft, repeatType: event.target.value as Task["repeatType"], repeatDays: [] })}
                  >
                    <option value="none">不重复</option>
                    <option value="daily">每天</option>
                    <option value="weekly">每周</option>
                  </select>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <label className="input flex items-center gap-3">
                    <span className="shrink-0 text-sm text-slate-500">开始日期</span>
                    <input className="w-full bg-transparent outline-none" type="date" value={taskDraft.startDate} onChange={(event) => setTaskDraft({ ...taskDraft, startDate: event.target.value })} />
                  </label>
                  <label className="input flex items-center gap-3">
                    <span className="shrink-0 text-sm text-slate-500">周期结束/完成日期</span>
                    <input className="w-full bg-transparent outline-none" type="date" value={taskDraft.endDate ?? ""} onChange={(event) => setTaskDraft({ ...taskDraft, endDate: event.target.value || undefined })} />
                  </label>
                </div>
                <div className="mt-3 rounded-2xl bg-slate-50 p-4">
                  <button className={`reward-toggle ${taskDraft.autoComplete ? "reward-toggle-on" : ""}`} onClick={() => setTaskDraft(toggleTaskPoints(taskDraft))}>
                    <span>
                      <GraduationCap size={18} />
                    </span>
                    <strong>{taskDraft.autoComplete ? "积分奖惩已打开" : "打开积分奖惩"}</strong>
                  </button>
                  {taskDraft.autoComplete && (
                    <div className="mt-3 grid gap-3 md:grid-cols-3">
                      <NumberInput value={taskDraft.rewardPoints} suffix="按时奖励" onChange={(value) => setTaskDraft({ ...taskDraft, rewardPoints: value })} />
                      <NumberInput value={taskDraft.overduePoints} suffix="逾期完成" onChange={(value) => setTaskDraft({ ...taskDraft, overduePoints: value })} />
                      <NumberInput value={taskDraft.penaltyPoints} suffix="未完成扣分" onChange={(value) => setTaskDraft({ ...taskDraft, penaltyPoints: value })} />
                    </div>
                  )}
                </div>
                {taskDraft.repeatType === "weekly" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["一", "二", "三", "四", "五", "六", "日"].map((day, index) => {
                      const selected = taskDraft.repeatDays?.includes(index);
                      return (
                        <button
                          className={selected ? "primary-button" : "secondary-button"}
                          key={day}
                          onClick={() => {
                            const days = new Set(taskDraft.repeatDays ?? []);
                            if (selected) days.delete(index);
                            else days.add(index);
                            setTaskDraft({ ...taskDraft, repeatDays: [...days].sort() });
                          }}
                        >
                          周{day}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-3">
                  {taskFormError && <p className="w-full font-bold text-red-700" role="alert">{taskFormError}</p>}
                  <button className="primary-button" disabled={savingTask} onClick={addTask}>
                    {editingTaskId ? <Save size={20} /> : <Plus size={20} />} {editingTaskId ? "保存设置" : "添加"}
                  </button>
                  {editingTaskId && (
                    <button className="secondary-button" disabled={savingTask} onClick={cancelTaskEdit}>
                      取消
                    </button>
                  )}
                </div>
              </Panel>
              </div>
              )}
              <section className="app-panel plan-board shadow-soft">
                <div className="plan-date">
                  <label className="input flex items-center gap-3">
                    <input aria-label="查看日期" className="min-w-0 bg-transparent outline-none" type="date" value={selectedTaskDate} onChange={(event) => setSelectedTaskDate(event.target.value || today())} />
                  </label>
                  <button className="secondary-button" onClick={() => setSelectedTaskDate(today())}>今天</button>
                  <button className={hideCompletedTasks ? "primary-button" : "secondary-button"} aria-pressed={hideCompletedTasks} onClick={() => {
                    if (!hideCompletedTasks && taskStatusFilter === "completed") setTaskStatusFilter("全部状态");
                    setHideCompletedTasks(!hideCompletedTasks);
                  }}>
                    {hideCompletedTasks ? "显示已完成" : "隐藏已完成"}
                  </button>
                </div>
                <div className="week-strip">
                  {weekDays.map((day) => (
                    <button aria-pressed={day.date === selectedTaskDate} aria-label={day.date} key={day.date} onClick={() => setSelectedTaskDate(day.date)}>
                      {day.date === currentDate ? "今天" : day.label}<strong>{Number(day.date.slice(-2))}</strong>
                    </button>
                  ))}
                </div>
                <details className="plan-filters">
                  <summary>筛选和排序 · 已完成 {selectedDateCompleted} / {filteredTasks.length} 项</summary>
                <div className="mt-3 grid gap-3 md:grid-cols-4">
                  <select className="input" value={taskSubjectFilter} onChange={(event) => setTaskSubjectFilter(event.target.value)}>
                    <option>全部学科</option>
                    {subjects.map((subject) => (
                      <option key={subject.id}>{subject.name}</option>
                    ))}
                  </select>
                  <select className="input" value={taskTypeFilter} onChange={(event) => setTaskTypeFilter(event.target.value)}>
                    <option>全部类别</option>
                    {assignmentTypes.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                  <select className="input" value={taskStatusFilter} onChange={(event) => {
                    setTaskStatusFilter(event.target.value);
                    if (event.target.value === "completed") setHideCompletedTasks(false);
                  }}>
                    <option>全部状态</option>
                    <option value="pending">未开始</option>
                    <option value="running">进行中</option>
                    <option value="paused">已暂停</option>
                    <option value="completed">已完成</option>
                    <option value="expired">已过期</option>
                  </select>
                  <select className="input" value={taskSort} onChange={(event) => setTaskSort(event.target.value as TaskSort)}>
                    <option value="default">默认：未完成优先</option>
                    <option value="time">按开始时间</option>
                    <option value="subject">按学科</option>
                    <option value="type">按作业类别</option>
                    <option value="status">按完成状态</option>
                  </select>
                </div>
                  <button className="more-tasks" onClick={resetTaskFilters}>清除筛选</button>
                </details>
              </section>
              <div className="grid gap-4">
                <TotalHistory tasks={state.tasks} date={selectedTaskDate} study={study} onRemove={userRole === "parent" ? requestDeleteTask : undefined} />
                {filteredTasks.map((task) => (
                  <article className={`task-card ${task.status === "completed" ? "task-done" : ""}`} key={task.id}>
                    <div>
                      <div className="flex flex-wrap gap-2">
                        <span className="pill" style={{ backgroundColor: `${getSubjectColor(subjects, task.category)}22`, color: getSubjectColor(subjects, task.category) }}>
                          {task.category}
                        </span>
                        <span className={`pill ${getTaskStatusClass(task.status)}`}>
                          {getTaskStatusLabel(task.status)}
                        </span>
                        <span className="pill status-pending">{task.assignmentType ?? "课外作业"}</span>
                        {isRepeatRelatedTask(task, state.tasks) && <span className="pill status-running">重复 · {getRepeatCycleLabel(task, state.tasks)}</span>}
                      </div>
                      <h3 className="mt-3 break-words text-xl font-black">{task.title}</h3>
                      {task.description && <p className="mt-1 whitespace-pre-wrap break-words text-slate-600">{task.description}</p>}
                      <p className="mt-2 text-slate-600">
                        计划 {getTaskPlannedMinutesForDate(task, selectedTaskDate)} 分钟 · {task.totalSessionId && !task.actualMinutes ? "已记入总时间" : <>已学 {task.status === "running" ? <LiveClock task={task} /> : getTaskElapsedMinutes(task) + " 分钟"}{task.estimated && "（估算）"}</>}
                        {task.autoComplete && task.rewardPoints !== 0 && " · 按时 " + task.rewardPoints + " 分"}
                        {task.autoComplete && task.overduePoints !== 0 && " · 逾期 " + task.overduePoints + " 分"}
                        {task.autoComplete && task.penaltyPoints > 0 && " · 未完成扣 " + task.penaltyPoints + " 分"}
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-500">
                        开始日期 {task.startDate}
                        {task.startTime ? ` · 开始 ${formatDateTime(task.startTime)}` : ""}
                        {task.status === "completed" && task.endTime ? ` · 完成 ${formatDateTime(task.endTime)}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {task.status !== "completed" && (
                        <>
                          <button className={task.status === "running" ? "primary-button" : "secondary-button"} disabled={busyTaskId !== null || task.status === "running"} onClick={() => study.start(task)}>
                            {busyTaskId === task.id ? <Loader2 className="animate-spin" size={20} /> : <Clock size={20} />}
                            {task.status === "paused" ? "继续" : task.status === "running" ? "已开始" : "开始"}
                          </button>
                          {task.status === "running" && (
                            <button className="secondary-button" disabled={busyTaskId !== null} onClick={() => study.pause(task)}>
                              {busyTaskId === task.id ? <Loader2 className="animate-spin" size={20} /> : <Clock size={20} />} 暂停
                            </button>
                          )}
                          <button className="secondary-button" onClick={() => study.open(task.id)}>
                            <Target size={20} /> 专注
                          </button>
                          <button className="success-button" disabled={busyTaskId !== null} onClick={() => study.complete(task)}>
                            {busyTaskId === task.id ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle2 size={20} />} 完成
                          </button>
                        </>
                      )}
                      <button className="secondary-button task-edit-button" onClick={() => requestEditTask(task)}>
                        <Pencil size={18} /> 修改
                      </button>
                      <span className="task-delete-zone">
                        <button className="icon-button task-delete-button" disabled={busyTaskId !== null} onClick={() => requestDeleteTask(task)} aria-label="删除任务" title="删除任务">
                          {busyTaskId === task.id ? <Loader2 className="animate-spin" size={20} /> : <Trash2 size={20} />}
                        </button>
                      </span>
                    </div>
                  </article>
                ))}
                {filteredTasks.length === 0 && <EmptyText text="这一天没有需要显示的作业。" />}
              </div>
            </div>
          )}

          {activeTab === "exams" && (
            <div className="space-y-5">
              <Header title="成绩记录" subtitle="记录考试，也看见一点点进步。" />
              <Panel title="添加成绩">
                <div className="exam-form-main">
                  <select className="input" value={examDraft.subject} onChange={(event) => setExamDraft({ ...examDraft, subject: event.target.value })}>
                    {subjects.map((subject) => (
                      <option key={subject.id}>{subject.name}</option>
                    ))}
                  </select>
                  <select className="input" value={examDraft.examType} onChange={(event) => setExamDraft({ ...examDraft, examType: event.target.value })}>
                    {examTypes.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                  <select className="input" value={examDraft.grade} onChange={(event) => setExamDraft({ ...examDraft, grade: event.target.value })}>
                    {grades.map((grade) => (
                      <option key={grade}>{grade}</option>
                    ))}
                  </select>
                  <select className="input" value={examDraft.semester} onChange={(event) => setExamDraft({ ...examDraft, semester: event.target.value })}>
                    {semesters.map((semester) => (
                      <option key={semester}>{semester}</option>
                    ))}
                  </select>
                  <input className="input" placeholder="考试名称" value={examDraft.examName} onChange={(event) => setExamDraft({ ...examDraft, examName: event.target.value })} />
                </div>
                <div className="exam-form-details">
                  <NumberInput className="exam-field-small" value={examDraft.score} suffix="得分" onChange={(value) => setExamDraft({ ...examDraft, score: value })} />
                  <NumberInput className="exam-field-small" value={examDraft.totalScore} suffix="满分" onChange={(value) => setExamDraft({ ...examDraft, totalScore: value })} />
                  <NumberInput className="exam-field-medium" value={examDraft.averageScore} suffix="平均分" onChange={(value) => setExamDraft({ ...examDraft, averageScore: value })} />
                  <NumberInput className="exam-field-medium" value={examDraft.classRank} suffix="班级名次" onChange={(value) => setExamDraft({ ...examDraft, classRank: value })} />
                  <input className="input exam-date-input" type="date" value={examDraft.examDate} onChange={(event) => setExamDraft({ ...examDraft, examDate: event.target.value })} />
                  <button className="primary-button exam-save-button" onClick={addExam}>
                    <Save size={20} /> {editingExamId ? "更新" : "保存"}
                  </button>
                </div>
                {examError && <p className="mt-3 rounded-2xl bg-red-50 px-4 py-3 font-bold text-red-600" role="alert">{examError}</p>}
              </Panel>
              <Panel title="成绩筛选">
                <div className="grid gap-3 md:grid-cols-4">
                  <select className="input" value={examSubjectFilter} onChange={(event) => setExamSubjectFilter(event.target.value)}>
                    <option>全部学科</option>
                    {subjects.map((subject) => (
                      <option key={subject.id}>{subject.name}</option>
                    ))}
                  </select>
                  <select className="input" value={examGradeFilter} onChange={(event) => setExamGradeFilter(event.target.value)}>
                    <option>全部年级</option>
                    {grades.map((grade) => (
                      <option key={grade}>{grade}</option>
                    ))}
                  </select>
                  <select className="input" value={examSemesterFilter} onChange={(event) => setExamSemesterFilter(event.target.value)}>
                    <option>全部学期</option>
                    {semesters.map((semester) => (
                      <option key={semester}>{semester}</option>
                    ))}
                  </select>
                  <select className="input" value={examTypeFilter} onChange={(event) => setExamTypeFilter(event.target.value)}>
                    <option>全部类别</option>
                    {examTypes.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                </div>
              </Panel>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {filteredExams.map((exam) => (
                  <article className="exam-card" key={exam.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="pill" style={{ backgroundColor: `${getSubjectColor(subjects, exam.subject)}22`, color: getSubjectColor(subjects, exam.subject) }}>
                          {exam.subject}
                        </span>
                        <h3 className="mt-2 truncate text-lg font-black">{exam.examName}</h3>
                        <div className="mt-2 flex flex-wrap gap-1">
                          <span className="mini-tag">{exam.grade}</span>
                          <span className="mini-tag mini-tag-green">{exam.semester}</span>
                          <span className="mini-tag mini-tag-blue">{exam.examType}</span>
                        </div>
                      </div>
                      <div className="score-ring" style={{ "--score": `${formatPercent(exam.score, exam.totalScore)}%` } as React.CSSProperties}>
                        <span>{exam.score}<small>/{exam.totalScore}</small></span>
                      </div>
                    </div>
                    <div className="exam-card-footer">
                      <div className="exam-card-meta">
                        <span>{exam.examDate}</span>
                        {exam.classRank ? <span>班级第 {exam.classRank} 名</span> : null}
                      </div>
                      <div className="flex gap-2">
                        <button className="icon-button" onClick={() => editExam(exam)} aria-label="修改成绩">
                          <Pencil size={18} />
                        </button>
                        <button className="icon-button" onClick={() => removeExam(exam.id)} aria-label="删除成绩">
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {activeTab === "stats" && (
            <div className="space-y-5">
              <Header title="学习统计" subtitle="用图表看见时间、完成率和科目分布。" />
              <LearningReview tasks={state.tasks} exams={state.exams} badges={state.badges} ledger={state.ledger}
                today={currentDate} deletedTaskIds={deletedTaskIds} />
              <Panel title="统计范围">
                <div className="stats-controls">
                  <input className="input" type="date" value={statsDate} onChange={(event) => setStatsDate(event.target.value || today())} />
                  <div className="segmented-control">
                    {[
                      ["day", "当天"],
                      ["week", "本周"],
                      ["month", "本月"],
                    ].map(([value, label]) => (
                      <button className={statsRange === value ? "primary-button" : "secondary-button"} key={value} onClick={() => setStatsRange(value as typeof statsRange)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-4">
                  <Metric title="计划用时" value={`${statsSummary.planned}`} suffix="分钟" tone="blue" />
                  <Metric title="实际用时" value={`${statsSummary.minutes}`} suffix="分钟" tone="green" />
                  <Metric title="完成任务" value={`${statsSummary.completed}`} suffix={`/ ${statsSummary.total} 个`} tone="yellow" />
                  <Metric title="完成率" value={`${statsSummary.total ? Math.round((statsSummary.completed / statsSummary.total) * 100) : 0}`} suffix="%" tone="purple" />
                </div>
              </Panel>
              <Panel title="每日作业时间轴">
                <StudyTimeline days={studyTimeline} subjects={subjects} />
              </Panel>
              <div className="grid gap-5 xl:grid-cols-2">
                <Panel title={timeComparisonTitle}>
                  <ChartBox>
                    <ResponsiveContainer minWidth={0} initialDimension={{ width: 800, height: 288 }}>
                      <BarChart data={timeComparisonStats}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" />
                        <YAxis />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="planned" fill="#60a5fa" name="计划用时" radius={[10, 10, 0, 0]} />
                        <Bar dataKey="minutes" fill="#f59e0b" name="实际用时" radius={[10, 10, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartBox>
                </Panel>
                <Panel title={completionTitle}>
                  <ChartBox>
                    <ResponsiveContainer minWidth={0} initialDimension={{ width: 800, height: 288 }}>
                      <BarChart data={timeComparisonStats}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="label" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="completed" fill="#14b8a6" name="已完成" radius={[10, 10, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartBox>
                </Panel>
                <Panel title="分类时间占比">
                  <ChartBox>
                    <ResponsiveContainer minWidth={0} initialDimension={{ width: 800, height: 288 }}>
                      <PieChart>
                        <Pie data={categoryStats} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={4}>
                          {categoryStats.map((entry, index) => (
                            <Cell key={entry.name} fill={getSubjectColor(subjects, entry.name) ?? palette[index % palette.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </ChartBox>
                </Panel>
              </div>
            </div>
          )}

          {activeTab === "badges" && (
            <BadgeWall wall={wall} filter={badgeFilter} setFilter={setBadgeFilter} parent={userRole === "parent"} startDate={state.settings.badgeStartDate}
              points={state.points} onPin={pinBadge} reload={load}
              onRewards={() => { setActiveTab("rewards"); window.scrollTo(0, 0); }} />
          )}

          {activeTab === "rewards" && (
            <div className="space-y-5">
              <RewardShop familyCode={familyCode} rewards={state.rewards} points={state.points} parent={userRole === "parent"}
                ledger={state.ledger} wishId={state.settings.wishId} onWish={onWish} onResolve={onResolve}
                posting={posting} syncFailed={syncFailed} onRedeem={redeemReward} reload={load} notify={setNotice} />
              <Panel title="积分流水">
                <div className="ledger-filter">
                  <select className="input" value={ledgerRange} onChange={(event) => setLedgerRange(event.target.value as LedgerRange)}>
                    <option value="7d">最近 7 天</option>
                    <option value="30d">最近 30 天</option>
                    <option value="all">全部流水</option>
                    <option value="custom">自定义日期</option>
                  </select>
                  {ledgerRange === "custom" && (
                    <>
                      <label className="input flex items-center gap-3">
                        <span className="shrink-0 text-sm text-slate-500">从</span>
                        <input className="w-full bg-transparent outline-none" type="date" value={ledgerDateFrom} onChange={(event) => setLedgerDateFrom(event.target.value)} />
                      </label>
                      <label className="input flex items-center gap-3">
                        <span className="shrink-0 text-sm text-slate-500">到</span>
                        <input className="w-full bg-transparent outline-none" type="date" value={ledgerDateTo} onChange={(event) => setLedgerDateTo(event.target.value)} />
                      </label>
                    </>
                  )}
                </div>
                {userRole === "parent" && (
                  <div className="ledger-form">
                    <input className="input" placeholder="积分条目内容" value={ledgerDraft.reason} onChange={(event) => setLedgerDraft({ ...ledgerDraft, reason: event.target.value })} />
                    <input className="input" type="number" aria-label="积分，可以是负数" placeholder="积分，可以是负数" value={ledgerDraft.points} onChange={(event) => setLedgerDraft({ ...ledgerDraft, points: Number(event.target.value) })} />
                    <button className="primary-button" disabled={posting || syncFailed} onClick={saveManualLedger}>
                      <Plus size={20} /> 添加
                    </button>
                  </div>
                )}
                <div className="grid gap-2">
                  {filteredLedger.map((row) => (
                    <div className="ledger-row" key={row.id}>
                      <div className="ledger-row-content">
                        <time>{formatDateTime(row.createdAt)}</time>
                        <span>{row.reason}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <strong className={row.points >= 0 ? "text-green-600" : "text-red-500"}>{row.points > 0 ? `+${row.points}` : row.points}</strong>
                        {userRole === "parent" && !row.redemption && !syncFailed && (
                          <button className="icon-button" onClick={() => removeLedger(row.id)} aria-label="删除积分条目">
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {filteredLedger.length === 0 && <EmptyText text="这个时间范围内还没有积分流水。" />}
                </div>
              </Panel>
            </div>
          )}

          {activeTab === "subjects" && (
            <div className="space-y-5">
              <Header title="科目设置" subtitle="给每个科目设置颜色，并决定是否显示在首页成绩趋势里。" />
              <Panel title={subjectDraft.id ? "修改科目" : "添加科目"}>
                <div className="grid gap-3 lg:grid-cols-[1fr_120px_150px_140px]">
                  <input className="input" placeholder="科目名称" value={subjectDraft.name} onChange={(event) => setSubjectDraft({ ...subjectDraft, name: event.target.value })} />
                  <input className="input h-12" type="color" value={subjectDraft.color} onChange={(event) => setSubjectDraft({ ...subjectDraft, color: event.target.value })} />
                  <button
                    className={subjectDraft.showOnHome ? "primary-button" : "secondary-button"}
                    onClick={() => setSubjectDraft({ ...subjectDraft, showOnHome: !subjectDraft.showOnHome })}
                  >
                    {subjectDraft.showOnHome ? "首页显示" : "首页隐藏"}
                  </button>
                  <button className="primary-button" onClick={saveSubject}>
                    <Save size={20} /> 保存
                  </button>
                </div>
              </Panel>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {subjects.map((subject) => (
                  <article className="row-card" key={subject.id}>
                    <div>
                      <span className="pill" style={{ backgroundColor: `${subject.color}22`, color: subject.color }}>
                        {subject.name}
                      </span>
                      <p className="mt-2 font-bold text-slate-600">{subject.showOnHome ? "显示在首页趋势" : "不显示在首页趋势"}</p>
                    </div>
                    <div className="flex gap-2">
                      <button className="secondary-button" onClick={() => setSubjectDraft(subject)}>
                        修改
                      </button>
                      <button className="danger-button" onClick={() => removeSubject(subject)}>
                        删除
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {activeTab === "settings" && (
            <div className="space-y-5">
              <Header title="设置与备份" subtitle="学习数据保存在 Supabase，JSON 备份可用于额外保险。" />
              <Panel title="页面主题">
                <p className="mb-4 font-bold text-slate-600">选择一种喜欢的成长星球外观。主题只保存在当前设备，不会影响学习数据。</p>
                <ThemePicker expanded value={theme} onChange={setTheme} />
              </Panel>
              <Panel title="家庭数据源">
                <div className="space-y-4">
                  <p className="rounded-2xl theme-secondary-surface p-4">
                    当前数据直接保存在 Supabase。不同设备输入同一个家庭同步码，就会读取同一份学习数据。
                  </p>
                  <div className="grid gap-3 lg:grid-cols-[1fr_140px]">
                    <input className="input" value={familyCodeDraft} onChange={(event) => setFamilyCodeDraft(event.target.value)} placeholder="家庭同步码" />
                    <button className="primary-button" disabled={isCloudBusy || !familyCodeDraft.trim()} onClick={saveFamilyCode}>
                      <Save size={20} /> 使用
                    </button>
                  </div>
                  <div className="grid gap-3 lg:grid-cols-[1fr_140px]">
                    <input
                      className="input"
                      autoComplete="new-password"
                      placeholder="家长密码"
                      type="password"
                      value={settingsDraft.parentPassword ?? "admin"}
                      onChange={(event) => setSettingsDraft({ ...settingsDraft, parentPassword: event.target.value })}
                    />
                    <button className="secondary-button" onClick={saveSettings}>
                      保存密码
                    </button>
                  </div>
                  <div className="grid gap-3 lg:grid-cols-[1fr_140px]">
                    <label className="input flex items-center gap-3">
                      <span className="shrink-0 text-sm text-slate-500">成就统计从</span>
                      <input className="w-full bg-transparent outline-none" type="date" value={settingsDraft.badgeStartDate ?? today()} onChange={(event) => setSettingsDraft({ ...settingsDraft, badgeStartDate: event.target.value || today() })} />
                    </label>
                    <button className="secondary-button" onClick={saveSettings}>
                      保存日期
                    </button>
                  </div>
                  <div className="grid gap-3 lg:grid-cols-[1fr_140px]">
                    <input className="input" aria-label="孩子的称呼" placeholder="孩子的称呼" maxLength={20} value={settingsDraft.childName} onChange={(event) => setSettingsDraft({ ...settingsDraft, childName: event.target.value })} />
                    <button className="secondary-button" onClick={saveSettings}>保存称呼</button>
                  </div>
                  <p className="rounded-2xl bg-slate-50 p-4 font-bold text-slate-700">
                    {isCloudBusy && <Loader2 className="mr-2 inline animate-spin" size={18} />}
                    {cloudStatus}
                  </p>
                </div>
              </Panel>
              <Panel title="数据备份">
                <p className="mb-3 text-sm text-slate-600">备份含家长密码和学习记录，请妥善保管。覆盖前请先导出现有数据。</p>
                <div className="flex flex-wrap gap-3">
                  <button className="primary-button" onClick={()=>download(currentBackup(),"backup-"+today())}>
                    <Download size={20} /> 导出 JSON
                  </button>
                  <label className="secondary-button cursor-pointer">
                    <Upload size={20} /> 合并导入
                    <input className="hidden" type="file" accept="application/json" disabled={restoring || isCloudBusy} onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importBackup(file, "merge");
                    }} />
                  </label>
                  <label className="danger-button cursor-pointer">
                    <RotateCcw size={20} /> 覆盖导入
                    <input className="hidden" type="file" accept="application/json" disabled={restoring || isCloudBusy} onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void importBackup(file, "overwrite");
                    }} />
                  </label>
                </div>
              </Panel>
              <Panel title="本机自动备份">
                <p className="mb-3 text-sm text-slate-600">保留最近 7 个使用日首次成功同步的记录，仅限此浏览器。不含密码、识别码或照片。恢复时保留当前家长密码。</p>
                {cacheError && <p role="alert">本机备份不可用，请检查存储空间并手动导出 JSON。</p>}
                {!snapshots.length && <p>首次成功同步后显示备份。</p>}
                {snapshots.map(s=><div className="backup-line" key={s.exportedAt}>
                  <span>{formatDateTime(s.exportedAt!)} · {s.tasks.length} 条作业与计时</span>
                  <button className="secondary-button" onClick={()=>download(s,"local-"+s.exportedAt!.slice(0,10))}>下载</button>
                  <button className="secondary-button" disabled={syncFailed || restoring || isCloudBusy || !!pendingCount}
                    onClick={()=>restoreSnapshot(s)}>恢复</button>
                </div>)}
              </Panel>
              {userRole==="parent" && <Panel title="AI 伙伴">
                <BuddySettings family={familyCode} current={buddy} savedCode={ocrConfig.accessCode} onChange={setBuddy}/>
              </Panel>}
              <Panel title="拍照识别">
                <OcrSettings familyCode={familyCode} current={ocrConfig} onSave={setOcrConfig} />
              </Panel>
            </div>
          )}
          </>}
        </section>
      </div>
      {taskToDelete && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-blue-950/70 p-4">
          <section className="w-full max-w-md rounded-[28px] bg-white p-6 shadow-soft">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-red-50 text-red-500">
              <Trash2 size={28} />
            </div>
            <h2 className="mt-4 text-center text-2xl font-black">确认删除作业？</h2>
            <p className="mt-3 rounded-2xl bg-slate-50 p-4 text-center font-bold text-slate-600">
              {taskToDelete.category} · {taskToDelete.title}
            </p>
            <p className="mt-3 text-center text-sm font-bold text-slate-500">删除后不会再显示在计划和统计里。</p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button className="secondary-button justify-center" disabled={busyTaskId === taskToDelete.id} onClick={() => setTaskToDelete(null)}>
                取消
              </button>
              <button className="danger-button justify-center" disabled={busyTaskId === taskToDelete.id} onClick={() => deleteTask(taskToDelete)}>
                {busyTaskId === taskToDelete.id ? <Loader2 className="animate-spin" size={20} /> : <Trash2 size={20} />}
                {busyTaskId === taskToDelete.id ? "正在删除" : "确认删除"}
              </button>
            </div>
          </section>
        </div>
      )}
      {repeatTaskAction && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-blue-950/70 p-4">
          <section className="w-full max-w-lg rounded-[28px] bg-white p-6 shadow-soft">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl theme-secondary-surface">
              {repeatTaskAction.action === "edit" ? <Pencil size={28} /> : <Trash2 size={28} />}
            </div>
            <h2 className="mt-4 text-center text-2xl font-black">{repeatTaskAction.action === "edit" ? "修改重复作业" : "删除重复作业"}</h2>
            <p className="mt-3 rounded-2xl bg-slate-50 p-4 text-center font-bold text-slate-600">
              {repeatTaskAction.task.category} · {repeatTaskAction.task.title}
              <br />
              <span className="text-sm text-slate-500">重复周期：{getRepeatCycleLabel(repeatTaskAction.task, state.tasks)}</span>
            </p>
            <div className="mt-5 grid gap-3">
              {!isRepeatTemplateTask(repeatTaskAction.task) && (
                <button
                  className={repeatTaskAction.action === "edit" ? "secondary-button justify-center" : "danger-button justify-center"}
                  disabled={busyTaskId === repeatTaskAction.task.id}
                  onClick={() => (repeatTaskAction.action === "edit" ? editRepeatTask(repeatTaskAction.task, "single") : deleteTask(repeatTaskAction.task, "single"))}
                >
                  {repeatTaskAction.action === "edit" ? "只修改这一次" : "只删除这一次"}
                </button>
              )}
              <button
                className={repeatTaskAction.action === "edit" ? "primary-button justify-center" : "danger-button justify-center"}
                disabled={busyTaskId === repeatTaskAction.task.id}
                onClick={() => (repeatTaskAction.action === "edit" ? editRepeatTask(repeatTaskAction.task, "series") : deleteTask(repeatTaskAction.task, "series"))}
              >
                {busyTaskId === repeatTaskAction.task.id ? <Loader2 className="animate-spin" size={20} /> : repeatTaskAction.action === "edit" ? <Pencil size={20} /> : <Trash2 size={20} />}
                {repeatTaskAction.action === "edit" ? "修改整个重复序列" : "删除整个重复序列"}
              </button>
              <button className="secondary-button justify-center" disabled={busyTaskId === repeatTaskAction.task.id} onClick={() => setRepeatTaskAction(null)}>
                取消
              </button>
            </div>
          </section>
        </div>
      )}
      <StudyDialog book={book} study={study} pending={outstanding} history={state.tasks} />
    </main>
  );
}

function LiveClock({ task }: { task: Task }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span role="timer" className="tabular-nums">{formatClock(elapsedSeconds(task))}</span>;
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="app-header rounded-[30px] p-5 shadow-soft">
      <h2 className="mt-1 text-3xl font-black tracking-normal sm:text-4xl">{title}</h2>
      <p className="mt-2 text-lg text-slate-600">{subtitle}</p>
    </header>
  );
}

function Metric({ title, value, suffix, tone }: { title: string; value: string; suffix: string; tone: "blue" | "green" | "yellow" | "purple" }) {
  return (
    <article className={`metric metric-${tone}`}>
      <p>{title}</p>
      <strong>{value}</strong>
      <span>{suffix}</span>
    </article>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="app-panel rounded-[28px] p-5 shadow-soft">
      <h2 className="mb-4 text-2xl font-black">{title}</h2>
      {children}
    </section>
  );
}

function ChartBox({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`h-72 min-w-0 w-full ${className}`}>{children}</div>;
}

function ThemePicker({ value, onChange, compact = false, expanded = false }: { value: ThemeId; onChange: (theme: ThemeId) => void; compact?: boolean; expanded?: boolean }) {
  if (compact) {
    return (
      <div className="theme-picker-compact" aria-label="快速切换页面主题">
        {themeOptions.map((theme) => (
          <button
            type="button"
            key={theme.id}
            className={value === theme.id ? "theme-swatch theme-swatch-active" : "theme-swatch"}
            style={{ "--swatch-main": theme.colors[0], "--swatch-soft": theme.colors[1] } as React.CSSProperties}
            onClick={() => onChange(theme.id)}
            aria-label={`使用${theme.name}主题`}
            aria-pressed={value === theme.id}
            title={theme.name}
          />
        ))}
      </div>
    );
  }

  return (
    <div className={expanded ? "theme-picker theme-picker-expanded" : "theme-picker"}>
      {themeOptions.map((theme) => {
        const ThemeIcon = theme.icon;
        return (
          <button
            type="button"
            key={theme.id}
            className={value === theme.id ? "theme-choice theme-choice-active" : "theme-choice"}
            onClick={() => onChange(theme.id)}
            aria-pressed={value === theme.id}
          >
            <span className="theme-choice-icon" style={{ backgroundColor: theme.colors[1], color: theme.colors[0] }}><ThemeIcon size={22} /></span>
            <span><strong>{theme.name}</strong>{expanded && <small>{theme.description}</small>}</span>
          </button>
        );
      })}
    </div>
  );
}

type StudyTimelineEntry = {
  id: string;
  title: string;
  category: string;
  startMinute: number;
  endMinute: number;
  startLabel: string;
  endLabel: string;
  duration: string;
  estimated: boolean;
  running: boolean;
};

type StudyTimelineDay = { date: string; entries: StudyTimelineEntry[] };

function StudyTimeline({ days, subjects }: { days: StudyTimelineDay[]; subjects: Subject[] }) {
  const [tooltip, setTooltip] = useState<{ entry: StudyTimelineEntry; x: number; y: number } | null>(null);
  const entries = days.flatMap((day) => day.entries);
  if (entries.length === 0) return <EmptyText text="这个范围内还没有可显示的计时记录。开始作业计时后，这里会出现具体时间段。" />;

  const earliest = Math.min(...entries.map((entry) => entry.startMinute));
  const latest = Math.max(...entries.map((entry) => entry.endMinute));
  let rangeStart = Math.max(0, Math.floor(earliest / 60) * 60);
  let rangeEnd = Math.min(1440, Math.ceil(latest / 60) * 60);
  if (rangeEnd - rangeStart < 360) {
    const padding = 360 - (rangeEnd - rangeStart);
    rangeStart = Math.max(0, rangeStart - Math.floor(padding / 2));
    rangeEnd = Math.min(1440, rangeStart + 360);
    rangeStart = Math.max(0, rangeEnd - 360);
  }
  const ticks = Array.from({ length: 5 }, (_, index) => rangeStart + ((rangeEnd - rangeStart) * index) / 4);

  return (
    <div>
      <div className="timeline-note">
        <Clock size={18} /> 实线为实际计时，虚线为补录或估算。「未分科」只计总时间。
      </div>
      <div className="timeline-scroll">
        <div className="study-timeline">
          <div className="timeline-axis-label" />
          <div className="timeline-axis">
            {ticks.map((minute) => <span key={minute} style={{ left: `${((minute - rangeStart) / (rangeEnd - rangeStart)) * 100}%` }}>{formatClockMinute(minute)}</span>)}
          </div>
          {days.map((day) => (
            <div className="timeline-row" key={day.date}>
              <div className="timeline-day-label">
                <strong>{day.date.slice(5)}</strong>
                <span>{getChineseWeekday(day.date)}</span>
              </div>
              <div className="timeline-track">
                {ticks.map((minute) => <i className="timeline-gridline" key={minute} style={{ left: `${((minute - rangeStart) / (rangeEnd - rangeStart)) * 100}%` }} />)}
                {day.entries.map((entry) => {
                  const left = ((Math.max(entry.startMinute, rangeStart) - rangeStart) / (rangeEnd - rangeStart)) * 100;
                  const width = Math.max(1.5, ((Math.min(entry.endMinute, rangeEnd) - Math.max(entry.startMinute, rangeStart)) / (rangeEnd - rangeStart)) * 100);
                  return (
                    <div
                      className={`timeline-block ${entry.estimated ? "timeline-block-estimated" : ""} ${entry.running ? "timeline-block-running" : ""}`}
                      key={entry.id}
                      style={{ left: `${left}%`, width: `${width}%`, backgroundColor: getSubjectColor(subjects, entry.category) ?? "#6366f1" }}
                      tabIndex={0}
                      role="img"
                      aria-label={`${entry.title}，${entry.category}，${entry.startLabel} 到 ${entry.endLabel}，${entry.duration}`}
                      onMouseEnter={(event) => setTooltip({ entry, x: clampTimelineTooltipX(event.clientX), y: event.clientY - 12 })}
                      onMouseMove={(event) => setTooltip({ entry, x: clampTimelineTooltipX(event.clientX), y: event.clientY - 12 })}
                      onMouseLeave={() => setTooltip(null)}
                      onFocus={(event) => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        setTooltip({ entry, x: clampTimelineTooltipX(rect.left + rect.width / 2), y: rect.top - 12 });
                      }}
                      onBlur={() => setTooltip(null)}
                    >
                      <span>{entry.title}</span><small>{entry.startLabel}–{entry.endLabel}</small>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {tooltip && (
        <div className="timeline-tooltip" role="tooltip" style={{ left: tooltip.x, top: tooltip.y }}>
          <strong>{tooltip.entry.title}</strong>
          <span>{tooltip.entry.category} · {tooltip.entry.running ? "进行中" : "已记录"}</span>
          <span>{tooltip.entry.startLabel}–{tooltip.entry.endLabel} · {tooltip.entry.duration}</span>
          <small>{tooltip.entry.estimated ? "估算时间 · 补录或按耗时回推" : "计时记录：准确开始和结束时间"}</small>
        </div>
      )}
    </div>
  );
}

function clampTimelineTooltipX(x: number) {
  return Math.min(window.innerWidth - 150, Math.max(150, x));
}

function EmptyText({ text }: { text: string }) {
  return <p className="rounded-2xl bg-slate-50 p-4 text-slate-500">{text}</p>;
}

function NumberInput({ value, onChange, suffix, className = "" }: { value: number; onChange: (value: number) => void; suffix?: string; className?: string }) {
  return (
    <label className={`input flex items-center gap-2 ${className}`}>
      <input className="w-full bg-transparent outline-none" type="number" min="0" value={value} onChange={(event) => onChange(Number(event.target.value))} />
      {suffix && <span className="shrink-0 text-sm text-slate-500">{suffix}</span>}
    </label>
  );
}

function sortTasks(tasks: Task[], sort: TaskSort, subjects: Subject[]) {
  return [...tasks].sort((left, right) => compareTasks(left, right, sort, subjects));
}

function compareTasks(left: Task, right: Task, sort: TaskSort, subjects: Subject[]) {
  const fallback = () => compareTaskStart(left, right) || left.title.localeCompare(right.title, "zh-Hans-CN") || left.id.localeCompare(right.id);
  if (sort === "time") return compareTaskStart(left, right) || compareTaskStatus(left, right) || fallback();
  if (sort === "subject") return compareTaskSubject(left, right, subjects) || compareTaskDefault(left, right) || fallback();
  if (sort === "type") return compareTaskType(left, right) || compareTaskDefault(left, right) || fallback();
  if (sort === "status") return compareTaskStatus(left, right) || fallback();
  return compareTaskDefault(left, right) || fallback();
}

function compareTaskDefault(left: Task, right: Task) {
  return compareTaskCompletion(left, right) || compareTaskStart(left, right);
}

function compareTaskCompletion(left: Task, right: Task) {
  return getTaskCompletionRank(left) - getTaskCompletionRank(right);
}

function compareTaskStatus(left: Task, right: Task) {
  return getTaskStatusRank(left) - getTaskStatusRank(right);
}

function compareTaskStart(left: Task, right: Task) {
  return getTaskStartSortValue(left).localeCompare(getTaskStartSortValue(right));
}

function compareTaskSubject(left: Task, right: Task, subjects: Subject[]) {
  return getSubjectSortRank(subjects, left.category) - getSubjectSortRank(subjects, right.category) || left.category.localeCompare(right.category, "zh-Hans-CN");
}

function compareTaskType(left: Task, right: Task) {
  return (left.assignmentType ?? "").localeCompare(right.assignmentType ?? "", "zh-Hans-CN");
}

function getTaskCompletionRank(task: Task) {
  return task.status === "completed" ? 1 : 0;
}

function getTaskStatusRank(task: Task) {
  const ranks: Record<Task["status"], number> = { running: 0, paused: 1, pending: 2, expired: 3, completed: 4 };
  return ranks[task.status] ?? 99;
}

function getTaskStartSortValue(task: Task) {
  return `${task.startDate}T${getTaskLocalTimePart(task.startTime) ?? "00:00:00"}`;
}

function getTaskLocalTimePart(value?: string) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.includes("T") ? value.split("T")[1]?.slice(0, 8) : value.slice(0, 8);
  return date.toTimeString().slice(0, 8);
}

function getSubjectSortRank(subjects: Subject[], name: string) {
  return subjects.find((subject) => subject.name === name)?.sortOrder ?? 999;
}

function getNextTaskDraft(draft: Omit<Task, "id" | "createdAt">, currentDate = today()): Omit<Task, "id" | "createdAt"> {
  const points = normalizeTaskPoints(draft);
  const startDate = draft.startDate < currentDate ? currentDate : draft.startDate;
  return {
    ...points,
    title: "",
    description: "",
    actualMinutes: 0,
    startTime: undefined,
    endTime: undefined,
    status: "pending",
    startDate,
    endDate: draft.endDate && draft.endDate < startDate ? undefined : draft.endDate,
  };
}

function toggleTaskPoints(draft: Omit<Task, "id" | "createdAt">): Omit<Task, "id" | "createdAt"> {
  if (draft.autoComplete) {
    return { ...draft, autoComplete: false, rewardPoints: 0, penaltyPoints: 0, overduePoints: 0 };
  }
  return { ...draft, autoComplete: true, rewardPoints: draft.rewardPoints || 1, penaltyPoints: draft.penaltyPoints || 1, overduePoints: draft.overduePoints || 0 };
}

function normalizeTaskPoints<T extends Pick<Task, "autoComplete" | "rewardPoints" | "penaltyPoints" | "overduePoints">>(task: T): T {
  if (task.autoComplete) {
    return {
      ...task,
      rewardPoints: Number(task.rewardPoints) || 0,
      penaltyPoints: Number(task.penaltyPoints) || 0,
      overduePoints: Number(task.overduePoints) || 0,
    };
  }
  return { ...task, rewardPoints: 0, penaltyPoints: 0, overduePoints: 0 };
}

function filterLedger(ledger: PointLedger[], range: LedgerRange, customFrom: string, customTo: string) {
  const sorted = [...ledger].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  if (range === "all") return sorted;
  const todayDate = today();
  const from = range === "custom" ? customFrom : addLocalDays(todayDate, range === "30d" ? -29 : -6);
  const to = range === "custom" ? customTo : todayDate;
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  return sorted.filter((row) => {
    const date = getLocalDateFromIso(row.createdAt);
    return start <= date && date <= end;
  });
}

function getTaskPlannedMinutesForDate(task: Task, date: string) {
  const plannedMinutes = task.plannedMinutes ?? 0;
  if (!isMultiDaySingleTask(task)) return task.startDate === date ? plannedMinutes : 0;
  if (task.dailyPlans?.[date] !== undefined) return task.dailyPlans[date];
  if (getTaskEffectivePlanDate(task) !== date) return 0;
  if (task.status === "completed") return plannedMinutes;
  return Math.max(0, plannedMinutes - (task.actualMinutes ?? 0));
}

function getTaskTodoCountForDate(task: Task, date: string) {
  if (!isMultiDaySingleTask(task)) return task.startDate === date ? 1 : 0;
  return getTaskEffectivePlanDate(task) === date ? 1 : 0;
}

function getTaskEffectivePlanDate(task: Task) {
  if (!isMultiDaySingleTask(task)) return task.startDate;
  const completedDate = getTaskCompletedDate(task);
  if (completedDate) return completedDate;
  const dueDate = task.endDate ?? task.startDate;
  const todayDate = today();
  if (todayDate < task.startDate) return task.startDate;
  if (todayDate > dueDate) return dueDate;
  return todayDate;
}

function isMultiDaySingleTask(task: Task) {
  return task.repeatType === "none" && Boolean(task.endDate && task.endDate > task.startDate);
}

function taskOverlapsDate(task: Task, date: string, deletedTaskIds: Set<string> = new Set()) {
  if (isRepeatOccurrenceDeletedOnDate(task, date, deletedTaskIds)) return false;
  if (task.repeatType !== "none") return task.startDate === date;
  const endDate = getTaskVisibleEndDate(task);
  return task.startDate <= date && date <= endDate;
}

function isTaskCompletedOnDate(task: Task, date: string) {
  return task.status === "completed" && getTaskCompletedDate(task) === date;
}

function getTaskCompletedDate(task: Task) {
  if (task.status !== "completed") return undefined;
  return task.endTime ? getLocalDateFromIso(task.endTime) : task.startDate;
}

function getTaskVisibleEndDate(task: Task) {
  const scheduledEndDate = task.endDate || task.startDate;
  const completedDate = getTaskCompletedDate(task);
  if (completedDate && completedDate < scheduledEndDate) return completedDate;
  return scheduledEndDate;
}

function getLocalDateFromIso(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return toLocalDateInputValue(date);
}

function getRepeatOccurrenceDates(task: Task, todayDate: string) {
  if (task.repeatType === "none") return [];
  const endDate = task.endDate && task.endDate < todayDate ? task.endDate : todayDate;
  if (endDate <= task.startDate) return [];
  const dates: string[] = [];
  for (let date = addLocalDays(task.startDate, 1); date <= endDate; date = addLocalDays(date, 1)) {
    if (isRepeatDate(task, date)) {
      dates.push(date);
    }
  }
  return dates;
}

function buildRepeatSeriesTasks(task: Task) {
  if (task.repeatType === "none") return [task];
  const dates = [...(isRepeatDate(task, task.startDate) ? [task.startDate] : []), ...getRepeatOccurrenceDates(task, getRepeatSeriesEndDate(task))];
  return (dates.length > 0 ? dates : [task.startDate]).map((date, index) => ({
    ...task,
    id: index === 0 ? task.id : getRepeatInstanceId(task, date),
    startDate: date,
    status: "pending" as const,
    actualMinutes: 0,
    startTime: undefined,
    endTime: undefined,
    createdAt: index === 0 ? task.createdAt : nowIso(),
  }));
}

function getRepeatSeriesEndDate(task: Task) {
  return task.endDate ?? addLocalDays(task.startDate, defaultRepeatHorizonDays);
}

function isRepeatDate(task: Task, date: string) {
  if (task.repeatType === "daily") return true;
  if (task.repeatType !== "weekly") return false;
  if (!task.repeatDays || task.repeatDays.length === 0) return date === task.startDate;
  const mondayFirstWeekday = (parseLocalDate(date).getDay() + 6) % 7;
  return task.repeatDays.includes(mondayFirstWeekday);
}

function getRepeatInstanceId(task: Task, date: string) {
  return `repeat:${task.id}:${date}`;
}

function getRepeatSeriesId(task: Task) {
  if (!task.id.startsWith("repeat:")) return undefined;
  const [, templateId] = task.id.split(":");
  return templateId || undefined;
}

function getRepeatRootId(task: Task) {
  return getRepeatSeriesId(task) ?? (task.repeatType !== "none" ? task.id : undefined);
}

function getRepeatTemplateForTask(task: Task, tasks: Task[]) {
  const rootId = getRepeatRootId(task);
  return rootId ? tasks.find((item) => item.id === rootId) : undefined;
}

function isRepeatGeneratedInstanceTask(task: Task) {
  return task.id.startsWith("repeat:");
}

function isRepeatTemplateTask(task: Task) {
  return false;
}

function isRepeatInstanceTask(task: Task) {
  return task.id.startsWith("repeat:");
}

function isRepeatRelatedTask(task: Task, tasks: Task[]) {
  const rootId = getRepeatRootId(task);
  if (!rootId) return false;
  return task.repeatType !== "none" || tasks.some((item) => item.id !== task.id && (item.id === rootId || item.id.startsWith(`repeat:${rootId}:`)));
}

function getRepeatSeriesTasks(task: Task, tasks: Task[], fromDate = task.startDate) {
  const rootId = getRepeatRootId(task);
  if (!rootId) return [task];
  return tasks.filter((item) => (item.id === rootId || item.id.startsWith(`repeat:${rootId}:`)) && item.startDate >= fromDate);
}

function getRepeatDeletionIdForTask(task: Task) {
  return getRepeatRootId(task) ? task.id : undefined;
}

function isRepeatOccurrenceDeletedOnDate(task: Task, date: string, deletedTaskIds: Set<string>) {
  if (deletedTaskIds.size === 0) return false;
  return task.startDate === date && deletedTaskIds.has(task.id);
}

function getRepeatCycleLabel(task: Task, tasks: Task[]) {
  const template = getRepeatTemplateForTask(task, tasks) ?? task;
  if (template.repeatType === "daily") return "每天";
  if (template.repeatType === "weekly") return `每周${getRepeatWeekdaysLabel(template.repeatDays)}`;
  return "重复";
}

function getRepeatWeekdaysLabel(days?: number[]) {
  if (!days || days.length === 0) return "";
  const labels = ["一", "二", "三", "四", "五", "六", "日"];
  return days.map((day) => labels[day] ?? "").join("、");
}

function toLocalDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDate(dateText: string) {
  const [year, month, day] = dateText.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

function addLocalDays(dateText: string, days: number) {
  const date = parseLocalDate(dateText);
  date.setDate(date.getDate() + days);
  return toLocalDateInputValue(date);
}

function buildStudyTimeline(tasks: Task[], dates: string[], deletedTaskIds: Set<string>): StudyTimelineDay[] {
  const map = new Map(dates.map((date) => [date, [] as StudyTimelineEntry[]]));

  for (const task of tasks) {
    for (const range of studyRanges(task)) {
      const start = new Date(range.start);
      const end = new Date(range.end);
      for (const date of dates) {
        if (date < toLocalDateInputValue(start) || date > toLocalDateInputValue(end) || isRepeatOccurrenceDeletedOnDate(task, date, deletedTaskIds)) continue;
        const dayStart = parseLocalDate(date);
        const dayEnd = new Date(dayStart);
        dayEnd.setDate(dayEnd.getDate() + 1);
        const segmentStart = new Date(Math.max(start.getTime(), dayStart.getTime()));
        const segmentEnd = new Date(Math.min(end.getTime(), dayEnd.getTime()));
        if (segmentEnd <= segmentStart) continue;
        const startMinute = segmentStart.getHours() * 60 + segmentStart.getMinutes() + segmentStart.getSeconds() / 60;
        const isMidnightEnd = segmentEnd.getTime() === dayEnd.getTime();
        const endMinute = isMidnightEnd ? 1440 : segmentEnd.getHours() * 60 + segmentEnd.getMinutes() + segmentEnd.getSeconds() / 60;
        const seconds = Math.floor((segmentEnd.getTime() - segmentStart.getTime()) / 1000);
        map.get(date)?.push({
          id: `${task.id}-${date}-${range.start}`,
          title: task.title,
          category: task.category,
          startMinute,
          endMinute: Math.max(startMinute + 1 / 60, endMinute),
          startLabel: seconds < 60 ? segmentStart.toTimeString().slice(0, 8) : formatClockMinute(startMinute),
          endLabel: seconds < 60 && !isMidnightEnd ? segmentEnd.toTimeString().slice(0, 8) : formatClockMinute(endMinute),
          duration: seconds < 1 ? "不足 1 秒" : seconds < 60 ? seconds + " 秒" : Math.floor(seconds / 60) + " 分钟",
          estimated: !!range.estimated,
          running: !!range.running,
        });
      }
    }
  }

  return dates.map((date) => ({ date, entries: (map.get(date) ?? []).sort((left, right) => left.startMinute - right.startMinute) }));
}

function formatClockMinute(minute: number) {
  if (minute >= 1440) return "24:00";
  const hour = Math.floor(minute / 60);
  const minutes = Math.floor(minute % 60);
  return `${`${hour}`.padStart(2, "0")}:${`${minutes}`.padStart(2, "0")}`;
}

function getChineseWeekday(dateText: string) {
  return `周${["日", "一", "二", "三", "四", "五", "六"][parseLocalDate(dateText).getDay()]}`;
}

function getStatsWindow(dateText: string, range: "day" | "week" | "month") {
  const date = parseLocalDate(dateText);
  if (range === "day") return { start: toLocalDateInputValue(date), end: toLocalDateInputValue(date) };
  if (range === "week") {
    const day = date.getDay();
    const monday = new Date(date);
    monday.setDate(date.getDate() - ((day + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return { start: toLocalDateInputValue(monday), end: toLocalDateInputValue(sunday) };
  }
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return { start: toLocalDateInputValue(start), end: toLocalDateInputValue(end) };
}

function getDateRange(start: string, end: string) {
  const days: string[] = [];
  for (let day = start; day <= end; day = addLocalDays(day, 1)) {
    days.push(day);
  }
  return days;
}

function formatDateTime(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${toLocalDateInputValue(date)} ${date.toTimeString().slice(0, 5)}`;
}

function getWeekDays(dateText: string) {
  const date = parseLocalDate(dateText);
  const day = date.getDay();
  const monday = new Date(date);
  monday.setDate(date.getDate() - ((day + 6) % 7));
  return ["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((label, index) => {
    const item = new Date(monday);
    item.setDate(monday.getDate() + index);
    return { label, date: toLocalDateInputValue(item) };
  });
}

function formatPercent(score: number, total: number) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((score / total) * 100)));
}

function getTaskStatusLabel(status: Task["status"]) {
  if (status === "running") return "进行中";
  if (status === "paused") return "已暂停";
  if (status === "completed") return "已完成";
  if (status === "expired") return "已过期";
  return "未开始";
}

function getTaskStatusClass(status: Task["status"]) {
  if (status === "running") return "status-running";
  if (status === "paused") return "status-paused";
  if (status === "completed") return "status-completed";
  return "status-pending";
}

function getSubjectColor(subjects: Subject[], name: string) {
  if (name === "未分科") return "#64748b";
  return subjects.find((subject) => subject.name === name)?.color ?? "#2563eb";
}

function normalizeTheme(value: string | null): ThemeId {
  return themeOptions.some((theme) => theme.id === value) ? value as ThemeId : "cloud";
}

export default App;
