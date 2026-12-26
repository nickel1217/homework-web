import test from "node:test";
import assert from "node:assert/strict";
import { parseHomeworkText, recognizeHomeworkWithBaidu } from "../src/ocr.ts";

const titles = (text, names) => parseHomeworkText(text, names).map(({ category, title }) => [category, title]);

test("headings group assignments and override individual keywords", () => {
  assert.deepEqual(titles("6月30日 星期二\n今日作业\n一、语 文作业：\n１．完成练习册\n２．预习第5课\n【英语】默写单词；背诵课文\n数学：无"), [
    ["语文", "完成练习册"], ["语文", "预习第5课"], ["英语", "默写单词"], ["英语", "背诵课文"],
  ]);
  assert.deepEqual(titles("语：写生字 数：口算 英：跟读"), [["语文", "写生字"], ["数学", "口算"], ["英语", "跟读"]]);
  assert.deepEqual(titles("语文 读书30分钟 数学 口算5分钟"), [["语文", "读书30分钟"], ["数学", "口算5分钟"]]);
});

test("several subjects and list markers on one line preserve page numbers, decimals and question numbers", () => {
  assert.deepEqual(titles("语文：①朗读课文②背诵古诗，预习第3课。数学：1.读第1、2页 2.订正练习1.5（3）口算20题"), [
    ["语文", "朗读课文"], ["语文", "背诵古诗"], ["语文", "预习第3课"],
    ["数学", "读第1、2页"], ["数学", "订正练习1.5"], ["数学", "口算20题"],
  ]);
  assert.deepEqual(titles("编程(C++)：完成作品；测试作品", ["编程(C++)"]), [
    ["编程(C++)", "完成作品"], ["编程(C++)", "测试作品"],
  ]);
});

test("handwritten line wraps keep exercise details with their task", () => {
  assert.deepEqual(titles("数学\n完成练习册\r\nP10-12\n第3题\n订正错题\n语文:\n抄写\n生字词\n各两遍\n（家长签字）\n预习下一课"), [
    ["数学", "完成练习册 P10-12 第3题"], ["数学", "订正错题"],
    ["语文", "抄写 生字词 各两遍 （家长签字）"], ["语文", "预习下一课"],
  ]);
  assert.deepEqual(titles("今日作业\n语文：\n数学：无\n英语：没有作业"), []);
});

test("explicit durations take precedence; separate unlabelled tasks are inferred independently", () => {
  const tasks = parseHomeworkText("默写单词 １５分钟\n口算十分钟\n课外阅读\n30分钟");
  assert.deepEqual(tasks.map(({ category, plannedMinutes }) => [category, plannedMinutes]), [
    ["英语", 15], ["数学", 10], ["阅读", 30],
  ]);
});

test("unpunctuated labels, numbered tasks and abbreviations do not eat the assignment", () => {
  assert.deepEqual(titles("周四 6月30日 家庭作业\n语文1.抄写词语：复习、功课 2.阅读\n20分钟 数学1.完成第(1)(2)题\nP12、P13"), [
    ["语文", "抄写词语：复习、功课"], ["语文", "阅读 20分钟"], ["数学", "完成第(1)(2)题 P12、P13"],
  ]);
  assert.deepEqual(titles("英语\n1 朗读单词\n2 抄写单词\n第5页\n3 背诵课文"), [
    ["英语", "朗读单词"], ["英语", "抄写单词 第5页"], ["英语", "背诵课文"],
  ]);
});

test("the existing proxy accepts image form data, raw text and legacy draft arrays", async (t) => {
  const config = { mode: "proxy", proxyUrl: "https://example.invalid/ocr" };
  const image = new File(["test"], "test.png", { type: "image/png" });
  const { signal } = new AbortController();
  const drafts = [{ category: "英语", title: "听读", plannedMinutes: 12 }];
  const results = [{ text: "书法：临帖" }, { tasks: drafts }, { error: "识别失败" }];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, config.proxyUrl);
    assert.equal(options.method, "POST");
    assert.equal(options.body.get("image").name, "test.png");
    assert.equal(options.signal, signal);
    return Response.json(results.shift());
  });
  const run = () => recognizeHomeworkWithBaidu(image, config, ["书法"], signal);
  assert.equal((await run())[0].category, "书法");
  assert.deepEqual(await run(), drafts);
  await assert.rejects(run, /识别失败/);
});
