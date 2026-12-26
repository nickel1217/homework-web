import {
  Award,
  Camera,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
  X,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock,
  CloudSun,
  Cookie,
  Download,
  Gift,
  GraduationCap,
  Gamepad2,
  Home,
  IceCreamBowl,
  Leaf,
  Loader2,
  Medal,
  Music,
  Palette,
  Pencil,
  Plus,
  Popcorn,
  RotateCcw,
  Rocket,
  Save,
  Settings,
  Sparkles,
  Star,
  Sun,
  Target,
  Ticket,
  Timer,
  Trash2,
  Trophy,
  Tv,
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
import { ScoreTrend } from "./ScoreTrend";
import { PlanetScene } from "./PlanetScene";
import { Welcome } from "./Welcome";
import { parseBackup } from "./backup";
import { completionPoints, elapsedSeconds, formatClock, getTaskDueDate, getTaskElapsedMinutes, toEditableTaskPatch } from "./taskLogic";
import "./workspace.css";
import { DEFAULT_OCR_PROXY_URL, parseHomeworkText, recognizeHomeworkWithBaidu, testBaiduOcrConfig, type OcrDraftTask } from "./ocr";
import {
  addCloudExam,
  addCloudLedger,
  addCloudTask,
  addCloudTasks,
  addCloudTaskDeletion,
  DEFAULT_FAMILY_CODE,
  deleteCloudBadge,
  deleteCloudLedger,
  deleteCloudReward,
  deleteCloudTask,
  deleteCloudTaskDailyPlans,
  ensureCloudSeedData,
  fetchCloudData,
  fetchCloudTaskDeletionIds,
  getPointBalance,
  getBadgeRewardPoints,
  getBadgeStats,
  refreshCloudBadges,
  restoreCloudBackup,
  updateCloudSettings,
  updateCloudTask,
  updateCloudTaskIfUnchanged,
  deleteCloudExam,
  deleteCloudSubject,
  updateCloudExam,
  upsertCloudBadge,
  upsertCloudSubject,
  upsertCloudReward,
  upsertCloudTaskDailyPlans,
} from "./supabase";
import type { AppSettings, BackupData, Badge, ExamRecord, PointLedger, Reward, Subject, Task } from "./types";

type Tab = "dashboard" | "tasks" | "exams" | "stats" | "badges" | "rewards" | "subjects" | "settings";
type TaskSort = "default" | "time" | "subject" | "type" | "status";
type LedgerRange = "7d" | "30d" | "all" | "custom";
type ThemeId = "cloud" | "candy" | "forest" | "space" | "sunshine";
type TaskStartConflict = { runningTask: Task; nextTask: Task };
type RepeatTaskAction = { action: "edit" | "delete"; task: Task };
type OcrDraftItem = OcrDraftTask & { draftId: string };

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
const rewardIconOptions = [
  { name: "Gift", label: "礼物", icon: Gift },
  { name: "Tv", label: "动画", icon: Tv },
  { name: "Gamepad2", label: "游戏", icon: Gamepad2 },
  { name: "Popcorn", label: "电影", icon: Popcorn },
  { name: "Cookie", label: "饼干", icon: Cookie },
  { name: "IceCreamBowl", label: "零食", icon: IceCreamBowl },
  { name: "BookOpen", label: "阅读", icon: BookOpen },
  { name: "Palette", label: "画画", icon: Palette },
  { name: "Music", label: "音乐", icon: Music },
  { name: "Ticket", label: "门票", icon: Ticket },
  { name: "Trophy", label: "挑战", icon: Trophy },
] as const;
const badgeIconOptions = [
  { name: "Medal", label: "勋章", icon: Medal },
  { name: "Star", label: "星星", icon: Star },
  { name: "Clock", label: "时间", icon: Clock },
  { name: "Trophy", label: "奖杯", icon: Trophy },
  { name: "Target", label: "目标", icon: Target },
  { name: "CalendarCheck", label: "连续", icon: CalendarCheck },
] as const;
const badgeConditionOptions = [
  { value: "completedTasks", label: "累计完成作业" },
  { value: "studyMinutes", label: "累计学习分钟" },
  { value: "completedDays", label: "有完成记录的天数" },
  { value: "perfectDays", label: "当天作业全部完成" },
  { value: "consecutiveDays", label: "最长连续学习天数" },
  { value: "examsAbove90", label: "90 分以上考试次数" },
  { value: "examsAbove95", label: "95 分以上考试次数" },
  { value: "pointsEarned", label: "累计获得积分" },
  { value: "currentPoints", label: "当前积分达到" },
  { value: "rewardsRedeemed", label: "兑换奖励次数" },
] as const;
const badgeTemplates: Array<Omit<Badge, "id" | "unlocked">> = [
  { name: "今日小勇士", description: "第一次把当天作业全部完成", icon: "Star", conditionType: "perfectDays", conditionValue: 1 },
  { name: "连续打卡王", description: "连续 7 天都有学习完成记录", icon: "CalendarCheck", conditionType: "consecutiveDays", conditionValue: 7 },
  { name: "专注小达人", description: "累计专注学习 300 分钟", icon: "Clock", conditionType: "studyMinutes", conditionValue: 300 },
  { name: "进步之星", description: "获得 3 次 90 分以上成绩", icon: "Trophy", conditionType: "examsAbove90", conditionValue: 3 },
  { name: "积分收藏家", description: "累计获得 100 积分", icon: "Target", conditionType: "pointsEarned", conditionValue: 100 },
  { name: "愿望实现家", description: "用积分兑换 3 次喜欢的奖励", icon: "Medal", conditionType: "rewardsRedeemed", conditionValue: 3 },
];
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
const ocrSettingsKey = "homework-web-local-ocr";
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
  const [taskForm, setTaskForm] = useState<"manual" | "ocr" | null>(null);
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
  const [badgeDraft, setBadgeDraft] = useState<Badge>({ id: "", name: "", description: "", icon: "Medal", unlocked: false, conditionType: "completedTasks", conditionValue: 1 });
  const [editingBadgeId, setEditingBadgeId] = useState<string | null>(null);
  const [ledgerDraft, setLedgerDraft] = useState({ reason: "", points: 0 });
  const [ledgerRange, setLedgerRange] = useState<LedgerRange>("7d");
  const [ledgerDateFrom, setLedgerDateFrom] = useState(() => addLocalDays(today(), -6));
  const [ledgerDateTo, setLedgerDateTo] = useState(today());
  const [rewardDraft, setRewardDraft] = useState<Reward>({ id: "", title: "", description: "", pointsCost: 20, icon: "Gift", enabled: true });
  const [editingRewardId, setEditingRewardId] = useState<string | null>(null);
  const [statsDate, setStatsDate] = useState(today());
  const [statsRange, setStatsRange] = useState<"day" | "week" | "month">("week");
  const [ocrWarning, setOcrWarning] = useState("");
  const [ocrStatus, setOcrStatus] = useState("");
  const [ocrDrafts, setOcrDrafts] = useState<OcrDraftItem[]>([]);
  const [ocrText, setOcrText] = useState("");
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const focusTask = state.tasks.find((task) => task.id === focusTaskId && task.status !== "completed");
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [taskStartConflict, setTaskStartConflict] = useState<TaskStartConflict | null>(null);
  const [repeatTaskAction, setRepeatTaskAction] = useState<RepeatTaskAction | null>(null);
  const [editingRepeatSeriesFrom, setEditingRepeatSeriesFrom] = useState<string | null>(null);
  const [deletedTaskIds, setDeletedTaskIds] = useState<Set<string>>(new Set());
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>({
    id: "default",
    childName: "小朋友",
    parentPassword: "admin",
    badgeStartDate: today(),
    baiduOcr: loadLocalOcrSettings(),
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

  const load = async () => {
    if (importing.current) return;
    const version = ++syncVersion.current;
    syncing.current = true;
    setIsCloudBusy(true);
    try {
      const [initial, deletions] = await Promise.all([fetchCloudData(familyCode), fetchCloudTaskDeletionIds(familyCode)]);
      if (version !== syncVersion.current) return;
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
      const settings = data.settings[0] ?? { id: "default", childName: "小朋友", badgeStartDate: today() };
      setDeletedTaskIds(deletions);
      setState({
        tasks: data.tasks,
        exams: data.exams,
        badges: data.badges,
        rewards: data.rewards,
        subjects: data.subjects ?? [],
        ledger: data.ledger ?? [],
        settings,
        points: getPointBalance(data.ledger ?? []),
      });
      setSyncFailed(false);
      setCloudStatus("家庭数据已同步");
    } catch {
      if (version !== syncVersion.current) return;
      setSyncFailed(true);
      setCloudStatus("同步失败，请检查网络后重试。");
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
          status: expired ? "expired" : "paused",
          ...(stale ? { actualMinutes: getTaskElapsedMinutes(task), startTime: null } : {}),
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
      } else if (userRole && !isCloudBusy && !busyTaskId && !savingTask && state.settings) {
        void load();
      }
    };
    const interval = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [currentDate, userRole, isCloudBusy, busyTaskId, savingTask, state.settings]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 5500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!focusTaskId) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !taskStartConflict) setFocusTaskId(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [focusTaskId, taskStartConflict]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(themeKey, theme);
  }, [theme]);

  useEffect(() => {
    if (state.settings) {
      setSettingsDraft({
        ...state.settings,
        baiduOcr: loadLocalOcrSettings(),
      });
    }
  }, [state.settings?.id, state.settings?.childName, state.settings?.parentPassword, state.settings?.badgeStartDate]);

  useEffect(() => {
    if (userRole !== "parent" && ["subjects", "settings"].includes(activeTab)) {
      setActiveTab("dashboard");
    }
  }, [activeTab, userRole]);

  const todayTasks = state.tasks.filter((task) => taskOverlapsDate(task, today(), deletedTaskIds));
  const subjects = state.subjects.length > 0 ? state.subjects : fallbackSubjects;
  const visibleSubjects = useMemo(() => subjects.filter((subject) => subject.showOnHome), [subjects]);
  const visibleTabs = tabs.filter((tab) => userRole === "parent" || !["subjects", "settings"].includes(tab.id));
  const completedToday = todayTasks.filter((task) => isTaskCompletedOnDate(task, today()));
  const studyMinutesToday = todayTasks.reduce((sum, task) => sum + getTaskMinutesForDate(task, today()), 0);
  const completionRate = todayTasks.length === 0 ? 0 : Math.round((completedToday.length / todayTasks.length) * 100);
  const filteredTasks = sortTasks(
    state.tasks.filter(
      (task) =>
        taskOverlapsDate(task, selectedTaskDate, deletedTaskIds) &&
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

  const badgeStats = useMemo(
    () => getBadgeStats(state.tasks, state.exams, state.ledger, state.settings?.badgeStartDate),
    [state.tasks, state.exams, state.ledger, state.settings?.badgeStartDate],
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
        if (!taskOverlapsDate(task, date, deletedTaskIds)) continue;
        const item = map.get(date);
        if (!item) continue;
        item.minutes += getTaskMinutesForDate(task, date);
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
      if (!taskOverlapsDate(task, statsDate, deletedTaskIds)) continue;
      const item = map.get(task.category) ?? { label: task.category, date: statsDate, subject: task.category, minutes: 0, planned: 0, completed: 0, total: 0 };
      item.minutes += getTaskMinutesForDate(task, statsDate);
      item.planned += getTaskPlannedMinutesForDate(task, statsDate);
      item.total += getTaskTodoCountForDate(task, statsDate);
      if (isTaskCompletedOnDate(task, statsDate)) item.completed += 1;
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
        if (!taskOverlapsDate(task, date, deletedTaskIds)) continue;
        map.set(task.category, (map.get(task.category) ?? 0) + getTaskMinutesForDate(task, date));
      }
    }
    return [...map.entries()].map(([name, value]) => ({ name, value }));
  }, [state.tasks, statsDates, deletedTaskIds]);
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
      if (current && editingRepeatSeriesFrom) {
        const series = getRepeatSeriesTasks(current, state.tasks, editingRepeatSeriesFrom);
        await Promise.all(series.map((item) =>
          updateCloudTask(familyCode, item.id, toEditableTaskPatch({ ...task, startDate: item.startDate })),
        ));
      } else if (current) {
        await updateCloudTask(familyCode, current.id, toEditableTaskPatch(task));
      } else {
        await addCloudTasks(familyCode, buildRepeatSeriesTasks(task));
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
    if (!state.settings || password.trim() !== (state.settings.parentPassword || "admin")) return false;
    localStorage.setItem(userRoleKey, "parent");
    setUserRole("parent");
    return true;
  };

  const switchRole = () => {
    localStorage.removeItem(userRoleKey);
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
      if (focusTask && tasksToDelete.some((item) => item.id === focusTask.id)) setFocusTaskId(null);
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

  const runTaskAction = async (task: Task, action: "start" | "pause" | "finish", switchFrom?: Task) => {
    if (busyTaskId || task.status === "completed") return;
    const running = state.tasks.find((item) => item.status === "running" && item.id !== task.id);
    if (action === "start" && running && running.id !== switchFrom?.id) {
      setTaskStartConflict({ runningTask: running, nextTask: task });
      return;
    }
    let pointsPending = false;
    setBusyTaskId(task.id);
    const conflict = () => setNotice("作业状态已变动，正在同步，请确认后再试。");
    try {
      if (switchFrom) {
        const paused = await updateCloudTaskIfUnchanged(familyCode, switchFrom, {
          status: "paused", startTime: null, actualMinutes: getTaskElapsedMinutes(switchFrom),
        });
        if (!paused) return conflict();
      }
      const now = new Date();
      const date = toLocalDateInputValue(now);
      const actualMinutes = getTaskElapsedMinutes(task, now.getTime());
      const patch = action === "start"
        ? { status: "running" as const, startTime: now.toISOString() }
        : action === "pause"
          ? { status: "paused" as const, startTime: null, actualMinutes }
          : { status: "completed" as const, startTime: task.status === "running" ? task.startTime : null, endTime: now.toISOString(), actualMinutes };
      if (!await updateCloudTaskIfUnchanged(familyCode, task, patch)) return conflict();
      setState((current) => ({
        ...current,
        tasks: current.tasks.map((item) => item.id === task.id ? { ...item, ...patch, startTime: patch.startTime ?? undefined } : item),
      }));
      if (action === "start") setFocusTaskId(task.id);
      if (action === "finish") {
        setFocusTaskId(null);
        const points = completionPoints(task, date);
        if (points) {
          pointsPending = true;
          await addCloudLedger(familyCode, points > 0 ? "earn" : "adjust", points,
            (getTaskDueDate(task) < date ? "逾期完成" : "按时完成") + "作业：" + task.title, "complete:" + familyCode + ":" + task.id);
          pointsPending = false;
        }
        setNotice("完成了「" + task.title + "」" + (points ? "，积分 " + (points > 0 ? "+" : "") + points : ""));
      }
    } catch {
      setNotice(pointsPending ? "作业已完成，积分写入未确认。请家长核对积分明细。" : "操作未确认，请检查网络和最新作业状态。");
    } finally {
      setTaskStartConflict(null);
      await load();
      setBusyTaskId(null);
    }
  };

  const startTask = (task: Task) => runTaskAction(task, "start");
  const pauseTask = (task: Task) => runTaskAction(task, "pause");
  const completeTask = (task: Task) => runTaskAction(task, "finish");

  const addExam = async () => {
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
    await deleteCloudExam(familyCode, id);
    await load();
  };

  const saveSubject = async () => {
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
    if (state.tasks.some((task) => task.category === subject.name) || state.exams.some((exam) => exam.subject === subject.name)) {
      setNotice("这个科目已有任务或成绩，暂时不能删除。");
      return;
    }
    await deleteCloudSubject(familyCode, subject.id);
    await load();
  };

  const saveBadge = async () => {
    if (!badgeDraft.name.trim()) return;
    const badge: Badge = {
      ...badgeDraft,
      id: editingBadgeId ?? (badgeDraft.id || crypto.randomUUID()),
      name: badgeDraft.name.trim(),
      description: badgeDraft.description.trim(),
      icon: badgeDraft.icon || "Medal",
      conditionValue: Math.max(1, Number(badgeDraft.conditionValue) || 1),
      unlocked: editingBadgeId ? badgeDraft.unlocked : false,
    };
    await upsertCloudBadge(familyCode, badge);
    setBadgeDraft({ id: "", name: "", description: "", icon: "Medal", unlocked: false, conditionType: "completedTasks", conditionValue: 1 });
    setEditingBadgeId(null);
    await load();
  };

  const editBadge = (badge: Badge) => {
    setEditingBadgeId(badge.id);
    setBadgeDraft({ ...badge, icon: badge.icon || "Medal" });
  };

  const removeBadge = async (id: string) => {
    await deleteCloudBadge(familyCode, id);
    if (editingBadgeId === id) {
      setEditingBadgeId(null);
      setBadgeDraft({ id: "", name: "", description: "", icon: "Medal", unlocked: false, conditionType: "completedTasks", conditionValue: 1 });
    }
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

  const redeemReward = (reward: Reward) => {
    if (posting || !reward.enabled || state.points < reward.pointsCost) return;
    if (!window.confirm("用 " + reward.pointsCost + " 积分兑换「" + reward.title + "」吗？")) return;
    return postLedger("spend", -reward.pointsCost, "兑换奖励：" + reward.title);
  };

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

  const saveReward = async () => {
    if (!rewardDraft.title.trim()) return;
    const reward: Reward = {
      ...rewardDraft,
      id: editingRewardId ?? (rewardDraft.id || crypto.randomUUID()),
      title: rewardDraft.title.trim(),
      description: rewardDraft.description?.trim(),
      pointsCost: Math.max(0, Number(rewardDraft.pointsCost) || 0),
      icon: rewardDraft.icon || "Gift",
      enabled: rewardDraft.enabled,
    };
    await upsertCloudReward(familyCode, reward);
    setRewardDraft({ id: "", title: "", description: "", pointsCost: 20, icon: "Gift", enabled: true });
    setEditingRewardId(null);
    await load();
  };

  const editReward = (reward: Reward) => {
    setEditingRewardId(reward.id);
    setRewardDraft({ ...reward, icon: reward.icon || "Gift" });
  };

  const removeReward = async (id: string) => {
    await deleteCloudReward(familyCode, id);
    if (editingRewardId === id) {
      setEditingRewardId(null);
      setRewardDraft({ id: "", title: "", description: "", pointsCost: 20, icon: "Gift", enabled: true });
    }
    await load();
  };

  const downloadBackup = async () => {
    const backup: BackupData = {
      tasks: state.tasks.filter((task) => !deletedTaskIds.has(task.id)),
      deletedTaskIds: [...deletedTaskIds],
      exams: state.exams,
      badges: state.badges,
      rewards: state.rewards,
      subjects: state.subjects,
      settings: state.settings ? [{ id: state.settings.id, childName: state.settings.childName, parentPassword: state.settings.parentPassword ?? "admin", badgeStartDate: state.settings.badgeStartDate ?? today() }] : [],
      ledger: state.ledger,
      exportedAt: nowIso(),
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `homework-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importBackup = async (file: File, mode: "overwrite" | "merge") => {
    try {
      const backup = parseBackup(await file.text());
      const counts = [backup.tasks.length + " 项作业", backup.exams.length + " 条成绩", backup.ledger ? backup.ledger.length + " 条积分记录" : "保留现有积分记录"];
      const warning = mode === "overwrite" ? "将覆盖当前家庭的数据，空列表也会覆盖原记录。建议先导出现有备份。确认继续吗？" : "要把这些记录合并到当前家庭吗？";
      if (!window.confirm(counts.join("，") + "。\n" + warning)) return;
      if (syncing.current || importing.current) return setNotice("正在同步，请稍后重试。");
      importing.current = true;
      setRestoring(true);
      try {
        await restoreCloudBackup(familyCode, backup, mode);
      } finally {
        importing.current = false;
        setRestoring(false);
      }
      setNotice("备份已导入");
      await load();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "导入失败，请检查当前数据后重试。");
    }
  };

  const saveSettings = async () => {
    const parentPassword = settingsDraft.parentPassword?.trim();
    if (!parentPassword) return setNotice("家长密码不能为空。");
    if (!settingsDraft.childName.trim()) return setNotice("请填写孩子的称呼。");
    const nextSettings = { ...settingsDraft, parentPassword, childName: settingsDraft.childName.trim(), baiduOcr: normalizeOcrSettings(settingsDraft.baiduOcr) };
    try {
      await updateCloudSettings(familyCode, nextSettings);
      localStorage.setItem(ocrSettingsKey, JSON.stringify(nextSettings.baiduOcr));
      setSettingsDraft(nextSettings);
      setNotice("设置已保存");
      await load();
    } catch {
      setNotice("设置保存失败，请检查网络后再试。");
    }
  };

  const testOcrSettings = async () => {
    const config = normalizeOcrSettings(settingsDraft.baiduOcr ?? loadLocalOcrSettings());
    if (!config) return;
    setOcrWarning("正在测试百度云 OCR 配置...");
    try {
      const result = await testBaiduOcrConfig(
        config.mode === "local"
          ? { mode: "local", apiKey: config.apiKey ?? "", secretKey: config.secretKey ?? "" }
          : { mode: "proxy", proxyUrl: config.proxyUrl ?? DEFAULT_OCR_PROXY_URL },
      );
      setOcrWarning(result);
    } catch (error) {
      setOcrWarning(
        error instanceof TypeError
          ? "浏览器直连百度 OCR 被拦截或网络不可达。若保存的密钥正确，可能需要使用代理接口模式。"
          : error instanceof Error
            ? error.message
            : "OCR 配置测试失败",
      );
    }
  };

  const saveFamilyCode = async () => {
    const nextCode = familyCodeDraft.trim();
    if (!nextCode) return;
    localStorage.setItem(familyCodeKey, nextCode);
    if (nextCode === familyCode) return void load();
    localStorage.removeItem(userRoleKey);
    window.location.reload();
  };

  const recognizeImage = async (file: File) => {
    const config = normalizeOcrSettings(settingsDraft.baiduOcr ?? loadLocalOcrSettings());
    if (!config) {
      setOcrStatus("请先到设置页保存百度云 OCR 配置。");
      return;
    }
    if (config.mode === "local" && (!config.apiKey || !config.secretKey)) {
      setOcrStatus("请先填写 API Key 和 Secret Key。");
      return;
    }
    if (config.mode === "proxy" && !config.proxyUrl) {
      setOcrStatus("请先填写 OCR 代理接口 URL。");
      return;
    }
    const ocrConfig =
      config.mode === "local"
        ? { mode: "local" as const, apiKey: config.apiKey ?? "", secretKey: config.secretKey ?? "" }
        : { mode: "proxy" as const, proxyUrl: config.proxyUrl ?? DEFAULT_OCR_PROXY_URL };

    setIsRecognizing(true);
    setOcrStatus("正在识别图片...");
    try {
      const drafts = withOcrDraftIds(await recognizeHomeworkWithBaidu(file, ocrConfig));
      setOcrDrafts(drafts);
      setOcrStatus(drafts.length > 0 ? `识别到 ${drafts.length} 条内容，请确认后添加。` : "没有识别到可用文字。");
    } catch (error) {
      setOcrStatus(error instanceof Error ? error.message : "OCR 识别失败");
    } finally {
      setIsRecognizing(false);
    }
  };

  const parseManualText = () => {
    const drafts = withOcrDraftIds(parseHomeworkText(ocrText));
    setOcrDrafts(drafts);
    setOcrStatus(drafts.length > 0 ? `拆解出 ${drafts.length} 条任务，请确认后添加。` : "没有拆解出可用任务。");
  };

  const addOcrDraft = async (draft: OcrDraftItem) => {
    if (savingTask) return;
    if (!draft.title.trim()) return setOcrStatus("请填写作业名称。");
    setSavingTask(true);
    try {
      await addCloudTask(familyCode, {
        ...emptyTask(selectedTaskDate),
        id: crypto.randomUUID(),
        category: draft.category,
        assignmentType: draft.assignmentType ?? "课堂作业",
        title: draft.title.trim(),
        description: draft.description,
        plannedMinutes: draft.plannedMinutes ?? 25,
        rewardPoints: 1,
        createdAt: nowIso(),
      });
      setOcrDrafts((items) => items.filter((item) => item !== draft));
      resetTaskFilters();
      setNotice("作业已添加到 " + selectedTaskDate);
      await load();
    } catch {
      setOcrStatus("添加失败，请检查网络后再试。");
    } finally {
      setSavingTask(false);
    }
  };

  const updateOcrDraft = (draftId: string, changes: Partial<OcrDraftTask>) => {
    setOcrDrafts((items) => items.map((item) => (item.draftId === draftId ? { ...item, ...changes } : item)));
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

  const outstanding = sortTasks(todayTasks.filter((task) => task.status !== "completed"), "status", subjects);
  const unlocked = state.badges.filter((badge) => badge.unlocked).sort((a, b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? ""));
  const progress = (badge: Badge) => Math.max(0, badgeStats[badge.conditionType] ?? 0) / Math.max(1, badge.conditionValue);
  const nextBadge = state.badges.filter((badge) => !badge.unlocked).sort((a, b) => progress(b) - progress(a))[0];
  const featured = nextBadge ?? unlocked[0];
  const BadgeIcon = featured ? getBadgeIcon(featured.icon) : Trophy;
  const heroDate = parseLocalDate(currentDate);

  return (
    <main className="app-shell min-h-screen text-slate-900" data-theme={theme}>
      {notice && <button role="status" className="app-notice" onClick={() => setNotice("")}>{notice}<X size={16} /></button>}
      {restoring && <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/60 text-lg font-bold text-white" role="status">正在恢复备份，请勿关闭页面…</div>}
      <div className="study-space" inert={!!(restoring || focusTask || taskToDelete || taskStartConflict || repeatTaskAction)}>
        <header className="app-sidebar site-bar shadow-soft">
          <h1><span className="theme-logo"><Rocket size={24} /></span>成长星球</h1>
          <nav aria-label="主导航">
            {visibleTabs.map(({ id, icon: Icon, label }) => (
              <button key={id} className={activeTab === id ? "nav-button nav-button-active" : "nav-button"}
                aria-current={activeTab === id ? "page" : undefined} onClick={() => setActiveTab(id)}>
                <Icon size={20} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="site-tools">
            {themes}
            <button className="role-button" onClick={switchRole} title="切换身份">
              <GraduationCap size={19} />{userRole === "parent" ? "家长" : "学生"}<span> · 切换</span>
            </button>
          </div>
        </header>
        <section className="min-w-0 pb-10">
          {syncFailed && (
            <div className="sync-error" role="alert">
              <span>{cloudStatus}当前显示的是上次同步的数据。</span>
              <button disabled={isCloudBusy} onClick={() => void load()}>重新同步</button>
            </div>
          )}
          {activeTab === "dashboard" && (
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
                        onClick={() => running ? setFocusTaskId(task.id) : void startTask(task)}>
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
              <section className="home-card badge-goal app-panel shadow-soft">
                <div className="home-heading">
                  <h2><Medal size={22} />{nextBadge ? "下一枚勋章" : "我的勋章"}</h2>
                  <button onClick={() => setActiveTab("badges")}>全部勋章<ChevronRight size={17} /></button>
                </div>
                {featured ? (
                  <div className="goal-content">
                    <div className="goal-intro">
                      <span><BadgeIcon size={32} /></span>
                      <div>
                        <h3>{featured.name}</h3>
                        <p>{featured.unlocked ? "已解锁全部勋章" : "解锁奖励 +" + getBadgeRewardPoints(featured) + " 积分"}</p>
                      </div>
                    </div>
                    <div className="goal-progress">
                      <span>{getBadgeConditionLabel(featured.conditionType)}</span>
                      <b>{featured.unlocked ? "已达成" : (badgeStats[featured.conditionType] ?? 0) + " / " + featured.conditionValue}</b>
                    </div>
                    <div className="hero-track"><i style={{ width: (featured.unlocked ? 100 : Math.min(100, progress(featured) * 100)) + "%" }} /></div>
                  </div>
                ) : <p className="home-empty">还没有勋章，请家长设置一个小目标。</p>}
              </section>
              <ScoreTrend exams={state.exams} subjects={visibleSubjects} />
            </div>
          )}

          {activeTab === "tasks" && (
            <div className="space-y-5">
              <div className="plan-heading">
                <h2>学习计划</h2>
                <div>
                  <button className="secondary-button" aria-expanded={taskForm === "ocr"} onClick={() => setTaskForm(taskForm === "ocr" ? null : "ocr")}>
                    <Camera size={20} />{taskForm === "ocr" ? "收起录入" : "拍照录入"}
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
              {taskForm === "ocr" && (
              <Panel title={"拍照或粘贴作业 · " + selectedTaskDate}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="secondary-button cursor-pointer">
                      {isRecognizing ? <Loader2 className="animate-spin" size={20} /> : <Upload size={20} />} 上传作业图片
                      <input className="hidden" type="file" accept="image/*" onChange={(event) => event.target.files?.[0] && void recognizeImage(event.target.files[0])} />
                    </label>
                    {ocrStatus && <span className="font-bold text-slate-600">{ocrStatus}</span>}
                  </div>
                  <div className="grid gap-3 lg:grid-cols-[1fr_160px]">
                    <textarea
                      className="input min-h-28 py-3"
                      placeholder="也可以把老师发的作业文字粘贴到这里，一键拆成任务"
                      value={ocrText}
                      onChange={(event) => setOcrText(event.target.value)}
                    />
                    <button className="primary-button self-start" onClick={parseManualText}>
                      <Sparkles size={20} /> 智能拆解
                    </button>
                  </div>
                  {ocrDrafts.length > 0 && (
                    <div className="grid gap-3">
                      {ocrDrafts.map((draft, index) => (
                        <div className="ocr-row" key={draft.draftId}>
                          <div className="grid flex-1 gap-2 md:grid-cols-[120px_120px_1fr_110px]">
                            <select className="input" value={draft.category} onChange={(event) => updateOcrDraft(draft.draftId, { category: event.target.value })}>
                              {subjects.map((subject) => (
                                <option key={subject.id}>{subject.name}</option>
                              ))}
                            </select>
                            <select className="input" value={draft.assignmentType ?? "课堂作业"} onChange={(event) => updateOcrDraft(draft.draftId, { assignmentType: event.target.value as Task["assignmentType"] })}>
                              {assignmentTypes.map((type) => (
                                <option key={type}>{type}</option>
                              ))}
                            </select>
                            <input className="input" value={draft.title} onChange={(event) => updateOcrDraft(draft.draftId, { title: event.target.value })} />
                            <NumberInput value={draft.plannedMinutes ?? 25} suffix="分钟" onChange={(value) => updateOcrDraft(draft.draftId, { plannedMinutes: value })} />
                          </div>
                          <button className="primary-button" disabled={savingTask} onClick={() => addOcrDraft(draft)}>
                            <Plus size={20} /> 添加
                          </button>
                          <button className="danger-button" onClick={() => setOcrDrafts((items) => items.filter((_, itemIndex) => itemIndex !== index))}>
                            <Trash2 size={20} /> 删除
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>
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
                        计划 {getTaskPlannedMinutesForDate(task, selectedTaskDate)} 分钟 · 已学 {task.status === "running" ? <LiveClock task={task} /> : getTaskElapsedMinutes(task) + " 分钟"}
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
                          <button className={task.status === "running" ? "primary-button" : "secondary-button"} disabled={busyTaskId !== null || task.status === "running"} onClick={() => startTask(task)}>
                            {busyTaskId === task.id ? <Loader2 className="animate-spin" size={20} /> : <Clock size={20} />}
                            {task.status === "paused" ? "继续" : task.status === "running" ? "已开始" : "开始"}
                          </button>
                          {task.status === "running" && (
                            <button className="secondary-button" disabled={busyTaskId !== null} onClick={() => pauseTask(task)}>
                              {busyTaskId === task.id ? <Loader2 className="animate-spin" size={20} /> : <Clock size={20} />} 暂停
                            </button>
                          )}
                          <button className="secondary-button" onClick={() => setFocusTaskId(task.id)}>
                            <Target size={20} /> 专注
                          </button>
                          <button className="success-button" disabled={busyTaskId !== null} onClick={() => completeTask(task)}>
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
            <div className="space-y-5">
              <Header title="成就星图" subtitle="看得见进度、拿得到积分，每个小进步都有回应。" />
              {userRole === "parent" && (
                <Panel title={editingBadgeId ? "修改勋章规则" : "添加勋章规则"}>
                  {!editingBadgeId && (
                    <div className="achievement-templates">
                      <div className="achievement-guide">
                        <Sparkles size={22} />
                        <div><strong>成就会自动奖励积分</strong><span>奖励分值会根据目标难度自动计算，解锁只发放一次。</span></div>
                      </div>
                      <p>从模板开始</p>
                      <div className="achievement-template-grid">
                        {badgeTemplates.map((template) => {
                          const TemplateIcon = getBadgeIcon(template.icon);
                          return (
                            <button
                              type="button"
                              key={template.name}
                              onClick={() => setBadgeDraft({ ...template, id: "", unlocked: false })}
                            >
                              <TemplateIcon size={20} />
                              <span><strong>{template.name}</strong><small>{getBadgeConditionLabel(template.conditionType)} · {template.conditionValue}</small></span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="badge-form">
                    <input className="input" placeholder="勋章名称" value={badgeDraft.name} onChange={(event) => setBadgeDraft({ ...badgeDraft, name: event.target.value })} />
                    <select className="input" value={badgeDraft.conditionType} onChange={(event) => setBadgeDraft({ ...badgeDraft, conditionType: event.target.value })}>
                      {badgeConditionOptions.map((item) => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </select>
                    <NumberInput value={badgeDraft.conditionValue} suffix="目标" onChange={(value) => setBadgeDraft({ ...badgeDraft, conditionValue: value })} />
                    <button className="primary-button" onClick={saveBadge}>
                      <Save size={20} /> {editingBadgeId ? "更新" : "添加"}
                    </button>
                  </div>
                  <div className="achievement-reward-preview">
                    <Star size={18} /> 达成后自动获得 <strong>+{getBadgeRewardPoints(badgeDraft)} 积分</strong>
                  </div>
                  <textarea
                    className="input mt-3 min-h-24 w-full py-3"
                    placeholder="勋章说明，例如：连续一周认真完成学习计划"
                    value={badgeDraft.description}
                    onChange={(event) => setBadgeDraft({ ...badgeDraft, description: event.target.value })}
                  />
                  <div className="icon-picker">
                    {badgeIconOptions.map((item) => {
                      const Icon = item.icon;
                      const selected = (badgeDraft.icon ?? "Medal") === item.name;
                      return (
                        <button className={selected ? "icon-choice icon-choice-active" : "icon-choice"} key={item.name} onClick={() => setBadgeDraft({ ...badgeDraft, icon: item.name })} title={item.label}>
                          <Icon size={20} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </Panel>
              )}
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {state.badges.map((badge) => {
                  const BadgeIcon = getBadgeIcon(badge.icon);
                  const current = badgeStats[badge.conditionType] ?? 0;
                  const progress = badge.unlocked ? 100 : Math.min(100, Math.round((current / Math.max(1, badge.conditionValue)) * 100));
                  return (
                    <article className={`badge-card ${badge.unlocked ? "badge-unlocked" : ""}`} key={badge.id}>
                      <div className="achievement-card-heading">
                        <span><BadgeIcon size={34} /></span>
                        <em>{badge.unlocked ? "已达成" : `+${getBadgeRewardPoints(badge)} 积分`}</em>
                      </div>
                      <h3>{badge.name}</h3>
                      <p>{badge.description}</p>
                      <div className="achievement-progress-label">
                        <strong>{badge.unlocked ? "已解锁" : getBadgeConditionLabel(badge.conditionType)}</strong>
                        <span>{badge.unlocked ? "目标达成" : `${Math.min(current, badge.conditionValue)} / ${badge.conditionValue}`}</span>
                      </div>
                      <div className="achievement-progress" role="progressbar" aria-label={`${badge.name}进度`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                        <i style={{ width: `${progress}%` }} />
                      </div>
                      {userRole === "parent" && (
                        <div className="mt-3 flex gap-2">
                          <button className="secondary-button flex-1" onClick={() => editBadge(badge)}>
                            <Pencil size={18} /> 修改
                          </button>
                          <button className="icon-button" onClick={() => removeBadge(badge.id)} aria-label="删除勋章">
                            <Trash2 size={18} />
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "rewards" && (
            <div className="space-y-5">
              <Header title="积分奖励" subtitle={`当前有 ${state.points} 积分，可以兑换喜欢的小奖励。`} />
              {userRole === "parent" && (
                <Panel title={editingRewardId ? "修改奖励" : "添加奖励"}>
                  <div className="reward-form">
                    <input className="input" placeholder="奖励名称" value={rewardDraft.title} onChange={(event) => setRewardDraft({ ...rewardDraft, title: event.target.value })} />
                    <NumberInput value={rewardDraft.pointsCost} suffix="兑换分" onChange={(value) => setRewardDraft({ ...rewardDraft, pointsCost: value })} />
                    <button className={rewardDraft.enabled ? "primary-button" : "secondary-button"} onClick={() => setRewardDraft({ ...rewardDraft, enabled: !rewardDraft.enabled })}>
                      {rewardDraft.enabled ? "已启用" : "已停用"}
                    </button>
                    <button className="primary-button" onClick={saveReward}>
                      <Save size={20} /> {editingRewardId ? "更新" : "添加"}
                    </button>
                  </div>
                  <textarea
                    className="input mt-3 min-h-24 w-full py-3"
                    placeholder="奖励说明，例如：周末看一集动画、选择一次晚餐"
                    value={rewardDraft.description ?? ""}
                    onChange={(event) => setRewardDraft({ ...rewardDraft, description: event.target.value })}
                  />
                  <div className="icon-picker">
                    {rewardIconOptions.map((item) => {
                      const Icon = item.icon;
                      const selected = (rewardDraft.icon ?? "Gift") === item.name;
                      return (
                        <button className={selected ? "icon-choice icon-choice-active" : "icon-choice"} key={item.name} onClick={() => setRewardDraft({ ...rewardDraft, icon: item.name })} title={item.label}>
                          <Icon size={20} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </Panel>
              )}
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {state.rewards.map((reward) => {
                  const RewardIcon = getRewardIcon(reward.icon);
                  return (
                    <article className={`reward-card ${reward.enabled ? "" : "reward-disabled"}`} key={reward.id}>
                      <RewardIcon size={32} />
                      <h3>{reward.title}</h3>
                      <p>{reward.description ?? "完成学习任务后兑换"}</p>
                      <button className="primary-button" disabled={posting || syncFailed || !reward.enabled || state.points < reward.pointsCost} onClick={() => redeemReward(reward)}>
                        {reward.pointsCost} 分兑换
                      </button>
                      {userRole === "parent" && (
                        <div className="mt-3 flex gap-2">
                          <button className="secondary-button flex-1" onClick={() => editReward(reward)}>
                            <Pencil size={18} /> 修改
                          </button>
                          <button className="icon-button" onClick={() => removeReward(reward.id)} aria-label="删除奖励">
                            <Trash2 size={18} />
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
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
                        {userRole === "parent" && (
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
                  <button className="primary-button" onClick={downloadBackup}>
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
              <Panel title="百度云 OCR">
                <div className="space-y-4">
                  <p className="rounded-2xl bg-yellow-50 p-4 text-yellow-900">
                    GitHub Pages 浏览器直连百度云会被 CORS 拦截。当前使用 Supabase 云端代理识别，百度密钥保存在 Supabase secrets。
                  </p>
                  <input
                    className="input w-full"
                    placeholder={DEFAULT_OCR_PROXY_URL}
                    value={normalizeOcrSettings(settingsDraft.baiduOcr)?.proxyUrl ?? DEFAULT_OCR_PROXY_URL}
                    onChange={(event) => setSettingsDraft({ ...settingsDraft, baiduOcr: { mode: "proxy", proxyUrl: event.target.value || DEFAULT_OCR_PROXY_URL } })}
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <button className="primary-button" onClick={saveSettings}>
                      <Save size={20} /> 保存 OCR 配置
                    </button>
                    <button className="secondary-button" onClick={testOcrSettings}>
                      测试 OCR 配置
                    </button>
                  </div>
                  {ocrWarning && <p className="rounded-2xl theme-secondary-surface p-4">{ocrWarning}</p>}
                </div>
              </Panel>
            </div>
          )}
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
      {taskStartConflict && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-blue-950/70 p-4">
          <section className="w-full max-w-lg rounded-[28px] bg-white p-6 shadow-soft">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl theme-secondary-surface">
              <Clock size={28} />
            </div>
            <h2 className="mt-4 text-center text-2xl font-black">已有作业正在进行</h2>
            <p className="mt-3 rounded-2xl bg-slate-50 p-4 text-center font-bold text-slate-600">
              是否暂停「{taskStartConflict.runningTask.title}」作业，并开始「{taskStartConflict.nextTask.title}」？
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button className="secondary-button justify-center" disabled={busyTaskId !== null} onClick={() => setTaskStartConflict(null)}>
                取消
              </button>
              <button className="primary-button justify-center" disabled={busyTaskId !== null} onClick={() => runTaskAction(taskStartConflict.nextTask, "start", taskStartConflict.runningTask)}>
                {busyTaskId !== null ? <Loader2 className="animate-spin" size={20} /> : <Clock size={20} />}
                {busyTaskId !== null ? "正在切换" : "暂停并开始"}
              </button>
            </div>
          </section>
        </div>
      )}
      {focusTask && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-auto bg-slate-950/60 p-4">
          <section className="focus-card shadow-soft" inert={!!taskStartConflict} role="dialog" aria-modal="true" aria-labelledby="focus-title">
            <button autoFocus className="focus-close" aria-label="收起专注窗口" onClick={() => setFocusTaskId(null)}><X size={20} />收起</button>
            <p>{focusTask.category} · {getTaskStatusLabel(focusTask.status)}</p>
            <h2 id="focus-title">{focusTask.title}</h2>
            {focusTask.description && <div className="mt-2 whitespace-pre-wrap text-slate-600">{focusTask.description}</div>}
            <LiveClock task={focusTask} dial />
            <p>计划 {focusTask.plannedMinutes ?? 0} 分钟
              {focusTask.autoComplete && " · 完成积分 " + (completionPoints(focusTask, today()) > 0 ? "+" : "") + completionPoints(focusTask, today())}
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              {focusTask.status === "running" ? (
                <button className="secondary-button" disabled={!!busyTaskId} onClick={() => pauseTask(focusTask)}><Pause size={18} />暂停</button>
              ) : (
                <button className="primary-button" disabled={!!busyTaskId} onClick={() => startTask(focusTask)}>
                  <Play size={18} />{focusTask.status === "paused" ? "继续" : "开始"}
                </button>
              )}
              <button className="success-button" disabled={!!busyTaskId} onClick={() => completeTask(focusTask)}>
                <CheckCircle2 size={20} />完成
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function LiveClock({ task, dial = false }: { task: Task; dial?: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (task.status !== "running") return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [task.status]);
  const seconds = elapsedSeconds(task);
  const clock = <span role="timer" className="tabular-nums">{formatClock(seconds)}</span>;
  if (!dial) return clock;
  const ratio = Math.min(1, seconds / (60 * Math.max(1, task.plannedMinutes ?? 0)));
  return (
    <div className="clock-ring" style={{ "--progress": ratio * 360 + "deg" } as React.CSSProperties}>
      {clock}
    </div>
  );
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
  durationMinutes: number;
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
        <Clock size={18} /> 色块表示实际计时区间；虚线色块为根据实际耗时回推的旧记录。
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
                      aria-label={`${entry.title}，${entry.category}，${entry.startLabel} 到 ${entry.endLabel}，${entry.durationMinutes} 分钟`}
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
          <span>{tooltip.entry.category} · {tooltip.entry.running ? "进行中" : "已完成"}</span>
          <span>{tooltip.entry.startLabel}–{tooltip.entry.endLabel} · {tooltip.entry.durationMinutes} 分钟</span>
          <small>{tooltip.entry.estimated ? "旧记录：时间段由实际耗时回推" : "计时记录：准确开始和结束时间"}</small>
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

function getRewardIcon(iconName?: string) {
  return rewardIconOptions.find((item) => item.name === iconName)?.icon ?? Gift;
}

function getBadgeIcon(iconName?: string) {
  return badgeIconOptions.find((item) => item.name === iconName)?.icon ?? Medal;
}

function getBadgeConditionLabel(conditionType: string) {
  return badgeConditionOptions.find((item) => item.value === conditionType)?.label ?? "目标";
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

function withOcrDraftIds(drafts: OcrDraftTask[]): OcrDraftItem[] {
  return drafts.map((draft) => ({
    ...draft,
    assignmentType: draft.assignmentType ?? "课堂作业",
    draftId: crypto.randomUUID(),
  }));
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

function getTaskMinutesForDate(task: Task, date: string) {
  if (task.status === "completed") {
    return isTaskCompletedOnDate(task, date) ? task.actualMinutes ?? 0 : 0;
  }
  if (task.status === "running" && task.startTime) {
    return getLocalDateFromIso(task.startTime) === date ? getTaskElapsedMinutes(task) : 0;
  }
  return task.startDate === date ? task.actualMinutes ?? 0 : 0;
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
  const dateSet = new Set(dates);
  const map = new Map(dates.map((date) => [date, [] as StudyTimelineEntry[]]));

  for (const task of tasks) {
    let start: Date | undefined;
    let end: Date | undefined;
    let estimated = false;
    let running = false;

    if (task.status === "running" && task.startTime) {
      start = new Date(task.startTime);
      end = new Date();
      running = true;
    } else if (task.status === "completed" && task.endTime) {
      end = new Date(task.endTime);
      if (task.startTime) start = new Date(task.startTime);
      const recordedMinutes = Math.max(1, task.actualMinutes ?? 0);
      const intervalMinutes = start && !Number.isNaN(start.getTime()) ? Math.floor((end.getTime() - start.getTime()) / 60000) : 0;
      if (!start || Number.isNaN(start.getTime()) || start > end || recordedMinutes > intervalMinutes + 1) {
        start = new Date(end.getTime() - recordedMinutes * 60000);
        estimated = true;
      }
    }

    if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) continue;

    for (let date = toLocalDateInputValue(start); date <= toLocalDateInputValue(end); date = addLocalDays(date, 1)) {
      if (!dateSet.has(date) || isRepeatOccurrenceDeletedOnDate(task, date, deletedTaskIds)) continue;
      const dayStart = parseLocalDate(date);
      const dayEnd = new Date(dayStart);
      dayEnd.setDate(dayEnd.getDate() + 1);
      const segmentStart = new Date(Math.max(start.getTime(), dayStart.getTime()));
      const segmentEnd = new Date(Math.min(end.getTime(), dayEnd.getTime()));
      if (segmentEnd <= segmentStart) continue;
      const startMinute = segmentStart.getHours() * 60 + segmentStart.getMinutes();
      const isMidnightEnd = segmentEnd.getTime() === dayEnd.getTime();
      const endMinute = isMidnightEnd ? 1440 : segmentEnd.getHours() * 60 + segmentEnd.getMinutes();
      map.get(date)?.push({
        id: `${task.id}-${date}`,
        title: task.title,
        category: task.category,
        startMinute,
        endMinute: Math.max(startMinute + 1, endMinute),
        startLabel: formatClockMinute(startMinute),
        endLabel: formatClockMinute(endMinute),
        durationMinutes: Math.max(1, Math.round((segmentEnd.getTime() - segmentStart.getTime()) / 60000)),
        estimated,
        running,
      });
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
  return subjects.find((subject) => subject.name === name)?.color ?? "#2563eb";
}

function normalizeTheme(value: string | null): ThemeId {
  return themeOptions.some((theme) => theme.id === value) ? value as ThemeId : "cloud";
}

function normalizeOcrSettings(config: AppSettings["baiduOcr"]): AppSettings["baiduOcr"] {
  if (!config || config.mode === "local") {
    return { mode: "proxy", proxyUrl: DEFAULT_OCR_PROXY_URL };
  }
  return { mode: "proxy", proxyUrl: config.proxyUrl || DEFAULT_OCR_PROXY_URL };
}

function loadLocalOcrSettings(): AppSettings["baiduOcr"] {
  try {
    const raw = localStorage.getItem(ocrSettingsKey);
    if (!raw) return { mode: "proxy", proxyUrl: DEFAULT_OCR_PROXY_URL };
    return normalizeOcrSettings(JSON.parse(raw) as AppSettings["baiduOcr"]);
  } catch {
    return { mode: "proxy", proxyUrl: DEFAULT_OCR_PROXY_URL };
  }
}

export default App;
