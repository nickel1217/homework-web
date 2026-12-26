import test from "node:test";
import assert from "node:assert/strict";
import { buildScoreTrend, scoreTicks } from "../src/scoreTrendData.ts";

const math = { id: "math", name: "数学" };
const language = { id: "language", name: "语文" };
const exam = (examDate, score, totalScore = 100, subject = math) => ({
  examDate, subject: subject.name, score, totalScore,
});

test("同日同科先换算再取平均，只在最后保留一位小数，顺序不影响结果", () => {
  const records = [exam("2026-06-01", 45, 50), exam("2026-06-01", 98.5), exam("2026-06-01", 17, 20)];
  for (const exams of [records, records.toReversed()]) {
    const { rows, series } = buildScoreTrend(exams, [math]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].scores[0].score, 91.2);
    assert.equal(series[0].latest.exams.length, 3);
    assert.equal(series[0].delta, null);
  }
});

test("各科保持独立，忽略无效成绩和未在首页显示的科目，跨年也按日期排序", () => {
  const exams = [
    exam("2026-01-01", 98.5), exam("2026-01-02", 90, 100, language),
    exam("2025-12-31", 93), exam("2026-01-01", 100),
    exam("2026-01-03", 19, 20, { name: "其他" }), exam("2026-01-03", 0, 0),
    exam("2026-01-03", 101), exam("2026-01-03", NaN), exam("2026-01-03", -2),
  ];
  const { rows, series } = buildScoreTrend(exams, [math, language]);
  assert.deepEqual(rows.map((row) => row.date), ["2025-12-31", "2026-01-01", "2026-01-02"]);
  assert.deepEqual(rows.map((row) => row.scores.map((entry) => entry?.score)), [[93, undefined], [99.3, undefined], [undefined, 90]]);
  assert.deepEqual(series.map((item) => item.delta), [6.3, null]);
});

test("保留最近 12 个完整考试日，单科仍可与窗口外的上一次比较", () => {
  const daily = Array.from({ length: 12 }, (_, index) => exam(`2026-05-${String(index + 1).padStart(2, "0")}`, 80, 100, language));
  const exams = [...daily, exam("2026-05-01", 90, 100, language), exam("2026-05-12", 89), exam("2026-04-30", 94)];
  const { rows, series } = buildScoreTrend(exams, [math, language]);
  assert.equal(rows.length, 12);
  assert.equal(rows[0].scores[1].score, 85);
  assert.equal(series[0].delta, -5);
  assert.deepEqual(series[0].days.map(({ date }) => date), ["2026-04-30", "2026-05-12"]);
});

test("科目名不会覆盖日期或破坏图表键名", () => {
  const oddNames = [{ name: "date" }, { name: "A.1" }, { name: "__proto__" }];
  const exams = oddNames.map((subject, index) => exam("2026-05-01", index, 100, subject));
  const { rows } = buildScoreTrend(exams, oddNames);
  assert.equal(rows[0].date, "2026-05-01");
  assert.deepEqual(rows[0].scores.map((entry) => entry.score), [0, 1, 2]);
  assert.deepEqual(buildScoreTrend([], oddNames), { rows: [], series: [] });
});

test("坐标覆盖满分、零分、窄区间及宽区间", () => {
  for (const values of [[0], [100], [84, 89], [0, 100], [25, 62.5]]) {
    const ticks = scoreTicks(values);
    assert.ok(ticks.length >= 4 && ticks.length <= 7);
    assert.ok(ticks[0] >= 0 && ticks[0] <= Math.min(...values));
    assert.ok(ticks.at(-1) <= 100 && ticks.at(-1) >= Math.max(...values));
  }
});
