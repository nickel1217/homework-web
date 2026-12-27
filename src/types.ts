export type TaskStatus = "pending" | "running" | "paused" | "completed" | "expired";
export type RepeatType = "none" | "daily" | "weekly";
export type AssignmentType = "课堂作业" | "课外作业";

export type Task = {
  id: string;
  category: string;
  assignmentType?: AssignmentType;
  title: string;
  description?: string;
  estimated?: boolean;
  totalSessionId?: string;
  segments?: Array<{ start: string; end: string; estimated?: boolean; review?: "pending" | "confirmed" }>;
  remindAt?: string;
  plannedMinutes?: number;
  actualMinutes?: number;
  dailyPlans?: Record<string, number>;
  startTime?: string;
  endTime?: string;
  status: TaskStatus;
  repeatType: RepeatType;
  repeatDays?: number[];
  startDate: string;
  endDate?: string;
  autoComplete: boolean;
  rewardPoints: number;
  penaltyPoints: number;
  overduePoints: number;
  createdAt: string;
};

export type ExamRecord = {
  id: string;
  subject: string;
  examType?: string;
  grade?: string;
  semester?: string;
  examName: string;
  score: number;
  totalScore: number;
  averageScore?: number;
  classRank?: number;
  gradeRank?: number;
  rewardPoints?: number;
  examDate: string;
};

export type BadgeCategory = "学习习惯" | "学习进步" | "自主能力" | "学科成就" | "隐藏成就";
export type BadgePeriod = "daily" | "weekly" | "monthly";
export type BadgeLevel = { name: string; target: number; points: number };

export type Badge = {
  category?: BadgeCategory;
  period?: BadgePeriod;
  levels?: BadgeLevel[];
  earlyTime?: string;
  scoreThreshold?: number;
  /** Repeatable rules keep a cursor. Each award is its own immutable badge. */
  lastAward?: string;
  pendingKey?: string;
  paused?: boolean;
  seriesId?: string;
  level?: number;
  periodStart?: string;
  showcaseAt?: string;
  id: string;
  name: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt?: string;
  /** Cloud award in progress. A retry finishes the same award, never a new one. */
  awardingAt?: string;
  /** Missing means suggested points, zero means recognition without points. */
  rewardPoints?: number;
  conditionType: string;
  conditionValue: number;
};

export type Reward = {
  id: string;
  title: string;
  category?: string;
  description?: string;
  pointsCost: number;
  icon?: string;
  enabled: boolean;
};

export type Subject = {
  id: string;
  name: string;
  color: string;
  showOnHome: boolean;
  sortOrder: number;
};

export type Redemption = {
  rewardId: string;
  title: string;
  icon?: string;
  cost: number;
  status: "pending" | "fulfilled" | "cancelled";
  resolvedAt?: string;
};

export type PointLedger = {
  redemption?: Redemption;
  id: string;
  type: "earn" | "spend" | "adjust";
  points: number;
  reason: string;
  createdAt: string;
};

export type AppSettings = {
  companion?: import("./companionLogic").CompanionProfile;
  wishId?: string;
  id: string;
  childName: string;
  parentPassword?: string;
  badgeStartDate?: string;
  baiduOcr?: {
    mode: "proxy" | "local";
    proxyUrl?: string;
    apiKey?: string;
    secretKey?: string;
  };
};

export type BackupData = {
  planner?: import("./longPlan").Planner;
  tasks: Task[];
  deletedTaskIds?: string[];
  exams: ExamRecord[];
  badges: Badge[];
  rewards: Reward[];
  subjects?: Subject[];
  settings: AppSettings[];
  ledger?: PointLedger[];
  exportedAt?: string;
};
