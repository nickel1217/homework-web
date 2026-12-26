import type { Badge } from "./types";

export const badgeIcons = [
  { name: "Medal", label: "勋章" }, { name: "Star", label: "星星" },
  { name: "Clock", label: "时钟" }, { name: "Trophy", label: "奖杯" },
  { name: "Target", label: "靶心" }, { name: "CalendarCheck", label: "日历" },
  { name: "Rocket", label: "火箭" }, { name: "BookOpen", label: "书本" },
  { name: "Flame", label: "火焰" }, { name: "Heart", label: "爱心" },
  { name: "Crown", label: "皇冠" }, { name: "Sparkles", label: "星光" },
];

const learningHint = "完成作业或保存至少 1 分钟学习时间就算一天。只记总时间和补记都算，同一天不重复。";
export const badgeConditions = [
  { value: "activeDays", label: "累计学习天数", unit: "天", hint: learningHint },
  { value: "bestWeekDays", label: "一周内学习天数", unit: "天", hint: "取周一至周日内学习天数最多的一周，不用连续。只记总时间也算。每枚只发一次。" },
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
];

export const blankBadge: Badge = {
  id: "", name: "", description: "", icon: "Medal", conditionType: "activeDays", conditionValue: 1, unlocked: false,
};

export const badgeTemplates: Badge[] = [
  { ...blankBadge, name: "习惯小萌芽", icon: "Rocket", conditionType: "activeDays", conditionValue: 3, description: "每天学一点，慢慢养成好习惯。" },
  { ...blankBadge, name: "一周小勇士", icon: "CalendarCheck", conditionType: "bestWeekDays", conditionValue: 4, description: "周一到周日，每学一天就更进一步。" },
  { ...blankBadge, name: "检查小侦探", icon: "Target", conditionType: "manual", description: "写完作业，自己从头到尾检查一遍。" },
  { ...blankBadge, name: "书包小管家", icon: "Heart", conditionType: "manual", description: "睡前按课表收拾好明天的书包。", rewardPoints: 0 },
  { ...blankBadge, name: "专注小达人", icon: "Clock", conditionType: "studyMinutes", conditionValue: 120, description: "一次次专心学习，时间就这样积累起来了。" },
  { ...blankBadge, name: "今日小勇士", icon: "Star", conditionType: "perfectDays", description: "把一天的作业全部打勾。" },
  { ...blankBadge, name: "进步之星", icon: "Trophy", conditionType: "examsAbove90", conditionValue: 3, description: "认真复习，取得好成绩。" },
  { ...blankBadge, name: "愿望实现家", icon: "Crown", conditionType: "rewardsRedeemed", conditionValue: 3, description: "用积攒的积分兑换自己喜欢的奖励。" },
];

export function badgeView(badge: Badge, stats: Record<string, number>) {
  const rule = badgeConditions.find(rule => rule.value === badge.conditionType);
  const manual = badge.conditionType === "manual";
  const target = Math.max(1, badge.conditionValue);
  const value = Math.max(0, stats[badge.conditionType] ?? 0);
  const remaining = Math.max(0, target - value);
  const ratio = badge.unlocked ? 1 : manual ? 0 : Math.min(1, value / target);
  const unit = rule?.unit ?? "";
  const goal = manual ? "家长颁发" : (rule?.label ?? "目标") + " " + target + " " + unit;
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
  };
  const record = ["consecutiveDays","activeStreak","bestWeekDays"].includes(badge.conditionType);
  const tip = badge.unlocked ? "已获得" : badge.awardingAt ? "正在颁发" : manual ? "由家长颁发" : !remaining ? "已达标，等待同步" : next[badge.conditionType] ?? goal;
  return { goal, manual, ratio, tip, hint: rule?.hint, counter: (record ? "最好 " : "") + Math.min(value, target) + " / " + target + " " + unit };
}

export function orderBadges(badges: Badge[], stats: Record<string,number>, pinned?: string) {
  const earned = badges.filter(b => b.unlocked).sort((a,b) => (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? ""));
  const targets = badges.filter(b => !b.unlocked).map(b => ({ badge: b, ...badgeView(b,stats) }))
    .sort((a,b) => Number(b.badge.id === pinned) - Number(a.badge.id === pinned)
      || b.ratio - a.ratio || Number(a.manual) - Number(b.manual))
    .map(item => item.badge);
  return { targets, earned, all: [...targets,...earned], featured: targets[0] ?? earned[0] };
}

// Propose a new goal, never edit the badge the child has already earned.
export function nextChallenge(badge: Badge, stats: Record<string, number>, all: Badge[]): Badge | undefined {
  if (!badge.unlocked || badge.conditionType === "manual") return;
  const best = Math.max(badge.conditionValue, stats[badge.conditionType] ?? 0);
  const steps = badge.conditionType === "studyMinutes" ? [15,30,60,120,180,300,600,900,1200,1800]
    : badge.conditionType === "bestWeekDays" ? [2,3,4,5,6,7] : [1,3,5,7,10,15,20,30,50,75,100,150,200,300,500,1000];
  const target = steps.find(n => n > best && !all.some(other=>other.conditionType===badge.conditionType && other.conditionValue===n));
  if (!target) return;
  const unit = badgeConditions.find(rule=>rule.value===badge.conditionType)?.unit ?? "";
  return {
    ...blankBadge, name: badge.name.split(" · ")[0] + " · " + target + unit, icon: badge.icon,
    conditionType: badge.conditionType, conditionValue: target, rewardPoints: badge.rewardPoints,
  };
}
