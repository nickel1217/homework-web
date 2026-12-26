import test from "node:test";
import assert from "node:assert/strict";
import { shortenTimer, smartReminderMinutes, timerIssues } from "../src/timerCare.ts";
import { studyMinutesOn } from "../src/studyLogic.ts";

const today = "2026-03-04", yesterday = "2026-03-03";
const at = (date, clock) => new Date(date + "T" + clock).toISOString();
const range = (start, end) => ({ start: at(yesterday, start), end: at(yesterday, end) });
const task = {
  id: "one", title: "数学口算第5页", category: "数学", startDate: yesterday, plannedMinutes: 20,
  status: "completed", actualMinutes: 200, endTime: at(today,"00:00"), startTime: at(yesterday,"21:00"),
  segments: [range("20:00","20:20"), {start:at(yesterday,"21:00"),end:at(today,"00:00")}],
};
const sample = (actualMinutes, id, patch = {}) => ({
  id, actualMinutes, category: "数学", title: "口算第2页", status: "completed", startDate: yesterday, ...patch,
});

test("smart reminders need two reliable, matching samples before they replace the old fallback", () => {
  const history = [
    sample(10, "two"), sample(10, "one"), sample(8, "bad", { estimated:true }),
    sample(35,"session:test"), sample(36,"other",{category:"科学"}), sample(36,"linked",{totalSessionId:"session:x"}),
    sample(20,"draft",{status:"paused"}), sample(720, "overnight"),
    sample(37, "A", {title:"复习试卷"}), sample(38,"B",{title:"复习试卷"}),
  ];
  assert.equal(smartReminderMinutes(task,history),25);
  assert.equal(smartReminderMinutes({ ...task, plannedMinutes:0 },history),30);
  assert.equal(smartReminderMinutes(task,[...history,sample(15,"three")]),18);
  assert.equal(smartReminderMinutes({ ...task,title:"阅读一小时" },history),65);
});

test("total-only sessions use the recent median and exclude estimated or midnight stops", () => {
  const session = {...task, id:"session:current", plannedMinutes:0};
  const history = [sample(45,"session:a"),sample(40,"session:b"),sample(170,"session:c"),
    sample(1,"session:d",{endTime:at(today,"00:00")}), sample(90,"session:e",{estimated:true}),sample(12,"other")];
  assert.equal(smartReminderMinutes(session,[]),30);
  assert.equal(smartReminderMinutes(session,history),50);
});

test("timer review detects midnight and long saved sessions, not an open timer or a previous correction", () => {
  const unplanned = { ...task, actualMinutes:90, segments:[range("12:00","13:30")], endTime:at(yesterday,"13:30") };
  const shortOvernight = {...task, actualMinutes:10, segments:[{start:at(yesterday,"23:50"),end:at(today,"00:00")}]};
  assert.equal(timerIssues([shortOvernight],today)[0].midnight,true);
  const guessedStart = {...shortOvernight, estimated:true, segments:[{...shortOvernight.segments[0],estimated:true}]};
  assert.equal(timerIssues([guessedStart],today)[0].midnight,true);
  assert.equal(shortenTimer(guessedStart, "23:57").actualMinutes, 7);
  assert.equal(timerIssues([unplanned],today)[0].midnight,false);
  assert.equal(timerIssues([{ ...unplanned, plannedMinutes:60 }],today).length,0);
  assert.equal(timerIssues([task],"2026-03-17").length,0);
  assert.equal(timerIssues([{ ...task,status:"running" },{...task,totalSessionId:"session:linked"}],today).length,0);
  assert.equal(timerIssues([{ ...task,...shortenTimer(task,"23:59") }],today).length,0);
});

test("shortening only changes the last range, retains rest and earlier legacy time, and does not change status or points", () => {
  const total = {...task, id:"session:test", actualMinutes:211};
  const before = structuredClone(total);
  const patch = shortenTimer(total,"21:25");
  assert.deepEqual(total,before);
  assert.deepEqual(Object.keys(patch).sort(),["actualMinutes","endTime","estimated","segments"]);
  assert.deepEqual(patch.segments[0],task.segments[0]);
  assert.deepEqual(patch.segments[1],{...range("21:00","21:25"),estimated:true});
  assert.equal(patch.endTime,at(yesterday,"21:25"));
  assert.equal(patch.actualMinutes,56);
  assert.equal(studyMinutesOn({...total,...patch},yesterday),56);
  assert.equal(studyMinutesOn({...total,...patch},today),0);
});

test("paused and expired sessions preserve missing completion timestamps and sub-minute rounding", () => {
  for (const status of ["paused","expired"]) {
    const paused = {...task,status,endTime:undefined,actualMinutes:200,
      segments:[range("20:00","20:20:30"),range("20:40:30","23:40:30")]};
    const patch = shortenTimer(paused,"21:00");
    assert.ok(!Object.hasOwn(patch,"endTime"));
    assert.equal(patch.actualMinutes,40);
  }
});

test("legacy timers support exact ranges only; invalid inputs and extensions are rejected", () => {
  const legacy = {...task, segments:undefined,actualMinutes:180};
  assert.equal(shortenTimer(legacy,"21:20").actualMinutes,20);
  assert.equal(shortenTimer({...legacy, endTime:at(yesterday,"23:59:45")},"23:59"),undefined);
  assert.equal(shortenTimer({...task,segments:undefined},"21:20"),undefined);
  for (const clock of ["","21:00","20:00","25:00","00:00"]) {
    assert.equal(shortenTimer(task,clock),undefined);
  }
  assert.equal(shortenTimer({...task, status:"running"},"21:10"),undefined);
});
