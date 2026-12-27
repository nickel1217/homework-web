import { isStudyDate } from "./studyData.ts";
import type { ExamRecord } from "./types";

export const examTypes = ["单元测试", "随堂测试", "月考", "期中期末考试"];
export const grades = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级", "初一", "初二", "初三", "高一", "高二", "高三"];
export const semesters = ["上学期", "下学期"];
export const unset = "未设置";

export function examDraft(subject:string, today:string, existing?:ExamRecord) {
  return {
    id: existing?.id ?? crypto.randomUUID(),
    subject: existing?.subject ?? subject,
    examDate: existing?.examDate ?? today,
    examType: existing?.examType ?? examTypes[0],
    grade: existing?.grade ?? unset,
    semester: existing?.semester ?? unset,
    examName: existing?.examName ?? "",
    score: existing?.score?.toString() ?? "",
    totalScore: existing?.totalScore?.toString() ?? "100",
    averageScore: existing?.averageScore?.toString() ?? "",
    classRank: existing?.classRank?.toString() ?? "",
    gradeRank: existing?.gradeRank?.toString() ?? "",
    rewardPoints: existing?.rewardPoints ?? 0,
  };
}

type Draft = ReturnType<typeof examDraft>;

export function automaticName(draft:Draft) {
  const [, month, day] = draft.examDate.split("-");
  return month && day ? Number(month)+"月"+Number(day)+"日"+draft.examType : draft.examType;
}

function decimal(raw:string) {
  const value = raw.trim();
  return /^(?:\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : NaN;
}

export function readExam(draft: Draft): {exam:ExamRecord} | {error:string} {
  if (!draft.subject.trim()) return {error:"请选择科目。"};
  if (!isStudyDate(draft.examDate)) return {error:"请选择有效的考试日期。"};
  const score = decimal(draft.score);
  const totalScore = decimal(draft.totalScore);
  const averageScore = draft.averageScore.trim() ? decimal(draft.averageScore) : undefined;
  const classRank = draft.classRank.trim() ? decimal(draft.classRank) : undefined;
  const gradeRank = draft.gradeRank.trim() ? decimal(draft.gradeRank) : undefined;
  if (!Number.isFinite(totalScore) || totalScore<=0) return {error:"满分必须大于 0。"};
  if (!draft.score.trim()) return {error:"请填写本次得分。"};
  if (!Number.isFinite(score) || score<0 || score>totalScore) return {error:"得分应在 0 到 "+totalScore+" 之间。"};
  if (averageScore!==undefined && (!Number.isFinite(averageScore) || averageScore<0 || averageScore>totalScore)) {
    return {error:"平均分应在 0 到 "+totalScore+" 之间。"};
  }
  for (const rank of [classRank,gradeRank]) {
    if (rank!==undefined && (!Number.isInteger(rank) || rank<1 || rank>2147483647)) {
      return {error:"名次请填写正整数，或者留空。"};
    }
  }
  return {exam:{...draft, examName:draft.examName.trim() || automaticName(draft),
    score, totalScore, averageScore, classRank, gradeRank}};
}
