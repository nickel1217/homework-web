import assert from "node:assert/strict";
import test from "node:test";
import { validateBackup } from "../src/backup.ts";
import { examDraft, readExam } from "../src/examBook.ts";
import { updateCloudExam } from "../src/supabase.ts";

const today = "2026-04-08";
const existing = {
  id: "exam-1", subject: "英语", examName: "听力练习", examDate: "2026-03-27",
  examType: "随堂测试", grade: "四年级", semester: "下学期",
  score: 38.5, totalScore: 40, averageScore: 31.25, classRank: 4, gradeRank: 10, rewardPoints: 7,
};

function saved(draft) {
  const result = readExam(draft);
  assert.ok("exam" in result, result.error);
  return result.exam;
}

test("快速记录仅填写分数即可保存，未填写和零分不同，生成的成绩可备份", () => {
  const draft = examDraft("数学", today);
  assert.equal(draft.score, "");
  assert.equal(draft.totalScore, "100");
  assert.ok(readExam(draft).error);
  const exam = saved({ ...draft, score: "0" });
  assert.ok(exam.id);
  assert.equal(exam.subject, "数学");
  assert.equal(exam.examDate, today);
  assert.equal(exam.score, 0);
  assert.equal(exam.totalScore, 100);
  assert.equal(exam.examType, "单元测试");
  assert.equal(exam.grade, "未设置");
  assert.equal(exam.semester, "未设置");
  assert.ok(exam.examName.trim());
  assert.equal(exam.averageScore, undefined);
  assert.equal(exam.classRank, undefined);
  assert.equal(exam.gradeRank, undefined);
  validateBackup({ tasks: [], exams: [exam], badges: [], rewards: [], settings: [] });
});

test("留空的考试名称随日期和类型生成，手动填写则保留自定义名称", () => {
  const draft = { ...examDraft("语文", today), score: "93", examDate: "2024-02-29", examType: "月考" };
  assert.equal(saved({ ...draft, examName: "  " }).examName, "2月29日月考");
  assert.equal(saved({ ...draft, examName: " 古诗文默写 " }).examName, "古诗文默写");
});

test("满分、得分和平均分可以有小数，平均分为 0 不代表留空", () => {
  const draft = { ...examDraft("科学", today), score: "44.25", totalScore: "50.5", averageScore: "32.75" };
  const exam = saved(draft);
  assert.equal(exam.score, 44.25);
  assert.equal(exam.totalScore, 50.5);
  assert.equal(exam.averageScore, 32.75);
  assert.equal(saved({ ...draft, averageScore: "0" }).averageScore, 0);
});

test("拒绝无效日期、超界分数和不合法的名次", () => {
  const draft = { ...examDraft("语文", today), score: "88" };
  for (const [key, values] of Object.entries({
    subject: [""], examDate: ["", "2026-02-29", "2026-04-31"],
    score: [" ", "-1", "100.1", "NaN"], totalScore: ["", "0", "-100", "Infinity"],
    averageScore: ["-0.1", "101", "NaN"], classRank: ["0", "-1", "1.5"], gradeRank: ["0", "-1", "2.5", "2147483648"],
  })) {
    for (const value of values) assert.ok(readExam({ ...draft, [key]: value }).error, key + "=" + value);
  }
});

test("仅修改分数时不覆盖原科目、日期、成绩详情、ID 和历史奖励", () => {
  const draft = examDraft("数学", today, existing);
  assert.deepEqual(saved({ ...draft, score: "39" }), { ...existing, score: 39 });
});

test("清空可选数字时向云端明确发送 null，避免合并写入保留旧值", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ path: new URL(url).pathname, method: init.method, rows: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  });
  const draft = examDraft("数学", today, existing);
  const exam = saved({ ...draft, averageScore: "", classRank: "", gradeRank: "" });
  assert.equal(exam.averageScore, undefined);
  assert.equal(exam.classRank, undefined);
  assert.equal(exam.gradeRank, undefined);
  await updateCloudExam("demo", exam);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/rest/v1/family_exams");
  assert.equal(calls[0].method, "POST");
  const [row] = calls[0].rows;
  assert.equal(row.id, existing.id);
  assert.equal(row.family_code, "demo");
  assert.equal(row.average_score, null);
  assert.equal(row.class_rank, null);
  assert.equal(row.grade_rank, null);
  assert.equal(row.reward_points, existing.rewardPoints);
});
