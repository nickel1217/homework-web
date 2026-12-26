import { extraConditions } from "./badgeMetrics.ts";
import { badgeCategory, badgeValue, periodLabels, validBadgeTarget } from "./badgeRules.ts";
import type { Badge, BadgeLevel } from "./types";

export const badgeIcons = [
  { name: "Medal", label: "勋章" }, { name: "Star", label: "星星" },
  { name: "Clock", label: "时钟" }, { name: "Trophy", label: "奖杯" },
  { name: "Target", label: "靶心" }, { name: "CalendarCheck", label: "日历" },
  { name: "Rocket", label: "火箭" }, { name: "BookOpen", label: "书本" },
  { name: "Flame", label: "火焰" }, { name: "Heart", label: "爱心" },
  { name: "Crown", label: "皇冠" }, { name: "Sparkles", label: "星光" },
  { name: "Sunrise", label: "日出" }, { name: "Moon", label: "月亮" },
  { name: "Pen", label: "铅笔" }, { name: "Calculator", label: "计算器" },
  { name: "Globe", label: "地球" }, { name: "Flask", label: "实验瓶" },
  { name: "Camera", label: "相机" }, { name: "Lightbulb", label: "灯泡" },
  { name: "Sprout", label: "嫩芽" }, { name: "Search", label: "放大镜" },
  { name: "Planet", label: "星球" }, { name: "Gem", label: "宝石" },
] as const;

const learningHint = "完成作业或保存至少 1 分钟学习时间就算一天。只记总时间和补记都算，同一天不重复。";
export const badgeConditions = [
  { value: "activeDays", label: "累计学习天数", unit: "天", hint: learningHint },
  { value: "bestWeekDays", label: "一周内学习天数", unit: "天", hint: "取周一至周日内学习天数最多的一周，不用连续。只记总时间也算。" },
  { value: "activeStreak", label: "最长连续学习天数", unit: "天", hint: "计算连续学习的最好纪录，中断也会保留。只记总时间也算。" },
  { value: "studyMinutes", label: "累计学习时间", unit: "分钟", hint: "累计已保存的学习时间，含总计时和补记，不含休息。" },
  { value: "manual", label: "家长手动颁发", unit: "", hint: "把你想鼓励的行为写在说明里，看到孩子做到后，再来颁发。" },
  { value: "completedTasks", label: "累计完成作业", unit: "项", hint: "每完成一项作业记一次，总计时结束时勾选的也算。" },
  { value: "perfectDays", label: "作业全部完成的天数", unit: "天", hint: "按作业的开始日期分组，当天安排的作业全部完成算一天。" },
  { value: "completedDays", label: "累计完成作业天数", unit: "天", hint: "每天至少完成一项作业，仅记录时间不计入。" },
  { value: "consecutiveDays", label: "最长连续完成作业天数", unit: "天", hint: "连续每天都完成作业的最好纪录，仅记录时间不计入。" },
  { value: "examsAbove90", label: "成绩达到 90 分", unit: "次", hint: "按百分制换算，达到 90 分就计入。" },
  { value: "examsAbove95", label: "成绩达到 95 分", unit: "次", hint: "按百分制换算，达到 95 分就计入。" },
  { value: "pointsEarned", label: "累计获得积分", unit: "分", hint: "只累计获得的积分，兑换后不会减少。" },
  { value: "currentPoints", label: "可用积分达到", unit: "分", hint: "按当前余额计算。已经拿到的勋章不会因兑换而消失。" },
  { value: "rewardsRedeemed", label: "兑换奖励", unit: "次", hint: "每成功兑换一次奖励就计入一次。" },
  ...extraConditions,
  { value: "collectedBadges", label: "收集不同勋章", unit: "枚", hint: "同一系列升级或重复挑战，只算一枚。" },
  { value: "allBasic", label: "集齐基础勋章", unit: "次", hint: "至少设置一枚基础勋章，每枚都获得过就算集齐。隐藏、暂停和收集类目标不计。" },
];

export const blankBadge: Badge = {
  id: "", name: "", description: "", icon: "Medal", conditionType: "activeDays", conditionValue: 1, unlocked: false,
};

type Icon = typeof badgeIcons[number]["name"];

function initiative(name: string, icon: Icon, description: string, rewardPoints: number): Badge {
  return { ...blankBadge, name, icon, description, rewardPoints, conditionType: "manual", category: "自主能力" };
}

function series(name: string, icon: Icon, description: string, conditionType: string, levels: BadgeLevel[]): Badge {
  return {
    ...blankBadge, name, icon, description, conditionType, levels,
    category: conditionType.startsWith("subject:") ? "学科成就" : "学习习惯",
    conditionValue: levels[0].target, rewardPoints: levels[0].points,
  };
}

function subjectJourney(subject: string, icon: Icon, names: [string, string, string]): Badge {
  return series(subject + "之旅", icon, "每完成一项" + subject + "作业，就离下一站更近一点。", "subject:" + subject, [
    { name: names[0], target: 10, points: 10 },
    { name: names[1], target: 30, points: 20 },
    { name: names[2], target: 100, points: 50 },
  ]);
}

const habit = { ...blankBadge, category: "学习习惯" } as const;
const progress = { ...blankBadge, category: "学习进步" } as const;
const surprise = { ...blankBadge, category: "隐藏成就" } as const;

export const badgeTemplates: Badge[] = [
  { ...blankBadge, name: "习惯小萌芽", icon: "Rocket", conditionType: "activeDays", conditionValue: 3, description: "每天学一点，慢慢养成好习惯。" },
  { ...blankBadge, name: "一周小勇士", icon: "CalendarCheck", conditionType: "bestWeekDays", conditionValue: 4, description: "周一到周日，每学一天就更进一步。" },
  { ...blankBadge, name: "检查小侦探", icon: "Target", conditionType: "manual", description: "写完作业，自己从头到尾检查一遍。" },
  { ...blankBadge, name: "书包小管家", icon: "Heart", conditionType: "manual", description: "睡前按课表收拾好明天的书包。", rewardPoints: 0 },
  { ...blankBadge, name: "专注小达人", icon: "Clock", conditionType: "studyMinutes", conditionValue: 120, description: "一次次专心学习，时间就这样积累起来了。" },
  { ...blankBadge, name: "今日小勇士", icon: "Star", conditionType: "perfectDays", description: "把一天的作业全部打勾。" },
  { ...blankBadge, name: "进步之星", icon: "Trophy", conditionType: "examsAbove90", conditionValue: 3, description: "认真复习，取得好成绩。" },
  { ...blankBadge, name: "愿望实现家", icon: "Crown", conditionType: "rewardsRedeemed", conditionValue: 3, description: "用积攒的积分兑换自己喜欢的奖励。" },

  series("坚持学习", "Sprout", "每个认真学习的日子都算数，不用连续。", "activeDays", [
    { name: "萌芽", target: 3, points: 5 },
    { name: "青铜", target: 7, points: 10 },
    { name: "白银", target: 15, points: 20 },
    { name: "黄金", target: 30, points: 35 },
    { name: "钻石", target: 60, points: 50 },
    { name: "王者", target: 100, points: 100 },
    { name: "传奇", target: 365, points: 300 },
  ]),
  { ...habit, name: "早鸟行动派", icon: "Sunrise", conditionType: "earlyStarts", earlyTime: "18:00", conditionValue: 5, rewardPoints: 10, description: "在约好的时间前，开始今天的学习。" },
  { ...habit, name: "说干就干", icon: "Flame", conditionType: "manual", rewardPoints: 10, description: "连续三天不用提醒，自己开始写作业。" },
  { ...habit, name: "睡前自由人", icon: "Moon", conditionType: "earlyFinishes", conditionValue: 5, rewardPoints: 15, description: "晚上八点前写完作业，给自己留点自由时间。" },
  { ...habit, name: "时间小管家", icon: "Clock", conditionType: "accuratePlans", conditionValue: 5, rewardPoints: 15, description: "试着估一估，实际用时和计划相差不超过 20%。" },
  { ...habit, name: "专注小超人", icon: "Target", conditionType: "focusSessions", conditionValue: 10, rewardPoints: 15, description: "一次专心学习至少 15 分钟，记得休息哦。" },
  { ...habit, name: "全勤小勇士", icon: "CalendarCheck", conditionType: "perfectWeeks", rewardPoints: 20, description: "这一周，所有布置的作业都打上了勾！" },
  { ...habit, name: "重新出发", icon: "Sprout", conditionType: "comebackDays", conditionValue: 3, rewardPoints: 10, description: "中间休息了也没关系，重新开始就很棒。" },

  { ...progress, name: "进步小火箭", icon: "Rocket", conditionType: "scoreGains", rewardPoints: 10, description: "同一科目、同类考试，百分制比上次提高至少 5 分。" },
  { ...progress, name: "突破自我", icon: "Trophy", conditionType: "personalBests", rewardPoints: 20, description: "打破自己之前的最好成绩。" },
  { ...progress, name: "节节高升", icon: "Sprout", conditionType: "risingStreak", conditionValue: 2, rewardPoints: 25, description: "一步一个脚印，成绩一次比一次好。" },
  { ...progress, name: "全面发展", icon: "Crown", conditionType: "subjectsImproved", conditionValue: 3, rewardPoints: 30, description: "语文、数学和英语都取得了进步。" },
  { ...progress, name: "不怕困难", icon: "Heart", conditionType: "scoreRebounds", rewardPoints: 15, description: "上次有点退步，这次又进步了！" },
  { ...progress, name: "稳定发挥", icon: "Target", conditionType: "stableScores", scoreThreshold: 85, conditionValue: 3, rewardPoints: 20, description: "连续几次都达到了和自己约好的分数。" },

  initiative("独立小勇士", "Medal", "不用提醒，自己开始学习。", 5),
  initiative("一拍搞定", "Camera", "第一次自己拍照录入作业，并核对内容。", 5),
  initiative("错题小侦探", "Search", "自己发现并订正错题。", 10),
  initiative("思考小达人", "Lightbulb", "碰到难题，先自己想想办法。", 10),
  initiative("今天我当老师", "BookOpen", "把一道题的解法讲给家人听。", 10),
  initiative("书写小明星", "Pen", "字迹清楚，作业整洁。", 5),
  initiative("诚实小卫士", "Heart", "主动承认小失误，并想办法改正。", 10),
  initiative("主动探索者", "Globe", "提出一个好奇的问题，主动去找答案。", 10),

  subjectJourney("语文", "Pen", ["识字小能手", "诗词小达人", "国学小大师"]),
  subjectJourney("数学", "Calculator", ["计算小能手", "解题小专家", "数学小博士"]),
  subjectJourney("英语", "Globe", ["单词小精灵", "听力小达人", "英语小外交官"]),
  subjectJourney("科学", "Flask", ["好奇宝宝", "实验小能手", "未来科学家"]),
  subjectJourney("阅读", "BookOpen", ["阅读小苗", "阅读大树", "博览群书"]),

  { ...surprise, name: "神秘彩蛋", icon: "Sparkles", conditionType: "completedTasks", rewardPoints: 5, description: "第一项作业完成啦，送你一颗小星星！" },
  { ...surprise, name: "记忆大师", icon: "BookOpen", conditionType: "recitations", conditionValue: 20, rewardPoints: 15, description: "一遍遍背诵，把知识装进口袋。" },
  { ...surprise, name: "龟兔赛跑", icon: "Clock", conditionType: "activeDays", conditionValue: 100, rewardPoints: 30, description: "慢一点也没关系，坚持就能走很远。" },
  { ...surprise, name: "百分收藏家", icon: "Gem", conditionType: "fullScores", rewardPoints: 15, description: "把第一次满分珍藏起来。" },
  { ...surprise, name: "成长周年纪念", icon: "CalendarCheck", conditionType: "anniversaries", rewardPoints: 50, description: "在成长星球度过了第一个春夏秋冬。" },
  { ...surprise, name: "星球收藏家", icon: "Planet", conditionType: "collectedBadges", conditionValue: 20, rewardPoints: 30, description: "每一枚勋章，都记着一段成长故事。" },
  { ...surprise, name: "传奇冒险家", icon: "Crown", conditionType: "allBasic", rewardPoints: 50, description: "基础勋章全部点亮，新的冒险等着你！" },

  { ...habit, name: "今日全打勾", icon: "Star", conditionType: "perfectDays", period: "daily", rewardPoints: 3, description: "完成今天的全部作业。" },
  { ...habit, name: "每周五颗星", icon: "CalendarCheck", conditionType: "activeDays", period: "weekly", conditionValue: 5, rewardPoints: 10, description: "一周学五天，不必连续，休息也很重要。" },
  { ...habit, name: "月度探险家", icon: "Planet", conditionType: "studyMinutes", period: "monthly", conditionValue: 300, rewardPoints: 20, description: "一点点攒起这个月的学习时间。" },
];

export function badgeView(badge: Badge, stats: Record<string, number>) {
  const rule = badgeConditions.find(rule => rule.value === badge.conditionType);
  const manual = badge.conditionType === "manual";
  const target = Math.max(1, badge.conditionValue);
  const value = Math.max(0, badgeValue(badge, stats));
  const remaining = Math.max(0, target - value);
  const ratio = badge.unlocked ? 1 : manual ? 0 : Math.min(1, value / target);
  const unit = rule?.unit ?? "";
  const ruleLabel = badge.conditionType === "earlyStarts" ? (badge.earlyTime ?? "18:00") + " 前开始学习"
    : badge.conditionType === "stableScores" ? "连续达到 " + (badge.scoreThreshold ?? 85) + " 分"
    : rule?.label ?? "目标";
  const goal = (badge.period ? periodLabels[badge.period] + " · " : "")
    + (manual ? "家长颁发" : badge.conditionType === "allBasic" ? ruleLabel : ruleLabel + " " + target + " " + unit);
  const next: Record<string,string> = {
    activeDays: "再学习 " + remaining + " 天",
    completedTasks: "再完成 " + remaining + " 项作业",
    studyMinutes: "再学 " + remaining + " 分钟",
    completedDays: "再有 " + remaining + " 天完成作业",
    perfectDays: "再有 " + remaining + " 天全部完成",
    consecutiveDays: "连续完成作业 " + target + " 天",
    activeStreak: "连续学习 " + target + " 天",
    bestWeekDays: "一周学满 " + target + " 天，不用连续",
    examsAbove90: "再有 " + remaining + " 次达到 90 分",
    examsAbove95: "再有 " + remaining + " 次达到 95 分",
    pointsEarned: "再获得 " + remaining + " 积分",
    currentPoints: "再攒 " + remaining + " 积分",
    rewardsRedeemed: "再兑换 " + remaining + " 次奖励",
    earlyStarts: "再有 " + remaining + " 天在 " + (badge.earlyTime ?? "18:00") + " 前开始",
    earlyFinishes: "再有 " + remaining + " 天在晚八点前写完",
    accuratePlans: "再有 " + remaining + " 项用时接近计划",
    focusSessions: "再专注 " + remaining + " 次，每次至少 15 分钟",
    perfectWeeks: "再有 " + remaining + " 周写完所有作业",
    stableScores: ruleLabel + "，共 " + target + " 次",
    recitations: "再完成 " + remaining + " 项背诵作业",
    collectedBadges: "再收集 " + remaining + " 枚不同勋章",
  };
  const record = ["consecutiveDays","activeStreak","bestWeekDays","comebackDays","risingStreak","stableScores"].includes(badge.conditionType);
  const tip = badge.unlocked ? "已获得" : badge.awardingAt ? "正在颁发" : badge.paused ? "已暂停"
    : manual ? "由家长颁发" : !remaining ? "已达标，等待同步"
    : badge.conditionType.startsWith("subject:") ? "再完成 " + remaining + " 项" + badge.conditionType.slice(8) + "作业"
    : next[badge.conditionType] ?? goal;
  return { goal, manual, ratio, tip, hint: rule?.hint, counter: (record ? "最好 " : "") + (badge.unlocked ? target : Math.min(value, target)) + " / " + target + " " + unit };
}

export function orderBadges(badges: Badge[], stats: Record<string,number>, pinned?: string) {
  // Several levels can be awarded at once. Lead with the highest of them.
  const earned = badges.filter(b => b.unlocked).sort((a,b) =>
    (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? "") || (b.level ?? 0) - (a.level ?? 0));
  const targets = badges.filter(b => !b.unlocked).map(b => ({ badge: b, ...badgeView(b,stats) }))
    .sort((a,b) => Number(b.badge.id === pinned) - Number(a.badge.id === pinned)
      || b.ratio - a.ratio || Number(a.manual) - Number(b.manual))
    .map(item => item.badge);
  const featured = targets.find(b => !b.paused && badgeCategory(b) !== "隐藏成就") ?? earned[0];
  return { targets, earned, all: [...targets,...earned], featured };
}

// Propose a new goal, never edit the badge the child has already earned.
export function nextChallenge(badge: Badge, stats: Record<string, number>, all: Badge[]): Badge | undefined {
  if (!badge.unlocked || badge.conditionType === "manual" || badge.period || badge.levels || badge.seriesId
      || badgeCategory(badge) === "隐藏成就") return;
  const best = Math.max(badge.conditionValue, badgeValue(badge, stats));
  const steps = badge.conditionType === "studyMinutes" ? [15,30,60,120,180,300,600,900,1200,1800]
    : badge.conditionType === "bestWeekDays" ? [2,3,4,5,6,7] : [1,3,5,7,10,15,20,30,50,75,100,150,200,300,500,1000];
  const target = steps.find(n => n > best && validBadgeTarget(badge.conditionType,n) && !all.some(other =>
    !other.period && !other.seriesId && other.conditionType === badge.conditionType
    && (other.earlyTime ?? "18:00") === (badge.earlyTime ?? "18:00")
    && (other.scoreThreshold ?? 85) === (badge.scoreThreshold ?? 85)
    && (other.conditionValue === n || other.levels?.some(level => level.target === n))));
  if (!target) return;
  const unit = badgeConditions.find(rule=>rule.value===badge.conditionType)?.unit ?? "";
  return {
    ...blankBadge, name: badge.name.split(" · ")[0] + " · " + target + unit, icon: badge.icon,
    conditionType: badge.conditionType, conditionValue: target, rewardPoints: badge.rewardPoints,
    category: badge.category, earlyTime: badge.earlyTime, scoreThreshold: badge.scoreThreshold,
  };
}
