import test from "node:test";
import assert from "node:assert/strict";
import { taskDay, dailyPlan, overdue, overdueSince, visibleOn } from "../src/taskSchedule.ts";
import { buildRepeatSeriesTasks, reschedule, extendRepeats } from "../src/repeatSchedule.ts";
import { guardRun, recordedRuns, correctRun, creditedTasks, reminderStamp } from "../src/timerCare.ts";
import { closeRun } from "../src/studyLogic.ts";
import { encodeStudyData, decodeStudyData } from "../src/studyData.ts";
import { getBadgeStats } from "../src/badgeRules.ts";
import { weeklyReport, shiftDay } from "../src/reviewLogic.ts";

const a="2026-05-31", b="2026-06-01", c="2026-06-02";
const at=(d,h)=>Date.parse(d+"T"+h+":00");
const iso=(d,h)=>new Date(at(d,h)).toISOString();
const segment=(d,s,e)=>({start:iso(d,s),end:iso(d,e)});
const task={id:"x",title:"阅读",category:"语文",repeatType:"none",plannedMinutes:30,
  startDate:a,endDate:c,actualMinutes:0,status:"pending",autoComplete:false,
  createdAt:iso(a,"07:00"),rewardPoints:0,overduePoints:0,penaltyPoints:0};
const part={...task,status:"paused",segments:[segment(a,"18:00","18:10")],actualMinutes:10};
const sum=(t,days,today)=>days.map(d=>taskDay(t,d,today,true)).reduce(
  (r,v)=>r.map((n,i)=>n+v[["planned","minutes","total","completed"][i]]),[0,0,0,0]);

test("freeze today's balance, apportion planned minutes once across week and month boundaries",()=>{
  const t={...part,segments:[...part.segments,segment(b,"13:00","13:05")],actualMinutes:15};
  assert.equal(dailyPlan(t,b,b),20);
  assert.equal(dailyPlan(t,c,c),15);
  assert.deepEqual(sum(t,[a],b),[10,10,0,0]);
  assert.deepEqual(sum(t,[b,c],b),[20,5,1,0]);
  const finished={...t,status:"completed",endTime:iso(b,"13:05")};
  assert.deepEqual(sum(finished,[a,b,c],c),[30,15,1,1]);
  assert.equal(visibleOn(finished,c),false);
  assert.equal(dailyPlan(finished,b,c),20);
});

test("overrun and idle days never multiply a budget or create phantom time",()=>{
  const over={...part,segments:[segment(a,"18:00","18:40")],actualMinutes:40};
  assert.equal(dailyPlan(over,b,b),0);
  assert.deepEqual(sum(over,[a,b,c],b),[30,40,1,0]);
  const days=Array.from({length:60},(_,i)=>shiftDay(a,i));
  const long={...task,endDate:days.at(-1),plannedMinutes:600,dailyPlans:Object.fromEntries(days.map(d=>[d,600]))};
  assert.deepEqual(sum(long,days,days[40]),[600,0,1,0]);
});

test("late check-off counts once even for a repeat, never moves saved work",()=>{
  for (const repeatType of ["daily","none"]) {
    const t={...part,repeatType,endDate:undefined};
    assert.equal(overdue(t,b),true);
    assert.equal(overdue({...t,id:"session:test"},b),false);
    const finished={...t,status:"completed",endTime:iso(b,"11:00")};
    assert.equal(overdue(finished,b),false);
    assert.equal(visibleOn(finished,b),true);
    assert.deepEqual(sum(finished,[a,b],b),[30,10,1,1]);
    assert.deepEqual(taskDay(finished,b,b,false),{planned:0,minutes:0,total:1,completed:1});
    assert.equal(weeklyReport({tasks:[finished],exams:[],ledger:[],badges:[],today:b},b).now.homework,1);
  }
});

test("no response pauses after ten minutes, even after browser sleep; confirmed time survives a round trip",()=>{
  const start=at(a,"18:00");
  const running={...task,status:"running",startTime:iso(a,"18:00"),remindAt:reminderStamp(task,[],start)};
  assert.equal(running.remindAt,iso(a,"18:35"));
  assert.equal(guardRun(running,at(a,"18:44")),undefined);
  const stopped={...running,...guardRun(running,at(b,"08:00"))};
  assert.equal(stopped.status,"paused");
  assert.equal(stopped.actualMinutes,45);
  assert.deepEqual(decodeStudyData(encodeStudyData(stopped)).segments,stopped.segments);
  assert.equal(creditedTasks([stopped])[0].actualMinutes,0);
  const [issue]=recordedRuns([stopped],b);
  assert.equal(issue.pending,true);
  const confirmed={...stopped,...correctRun([stopped],issue,issue.start,issue.end,at(b,"08:00"))};
  assert.equal(creditedTasks([confirmed])[0].actualMinutes,45);
  assert.equal(recordedRuns([confirmed],b)[0].pending,false);
  assert.equal(reminderStamp({...task,plannedMinutes:600},[],start),iso(a,"19:05"));
});

test("correct yesterday after continuing today; keep later segments, badges and opening plan consistent",()=>{
  const running={...task,status:"running",startTime:iso(a,"20:00")};
  const stale={...running,...guardRun(running,at(b,"09:00")),dailyPlans:{[b]:0}};
  const later={...stale,status:"running",startTime:iso(b,"09:00")};
  const next={...later,...closeRun(later,at(b,"09:05"),false)};
  assert.equal(next.actualMinutes,245);
  const original=structuredClone(next);
  const issue=recordedRuns([next],c).find(r=>r.pending);
  assert.ok(issue.midnight);
  assert.equal(getBadgeStats(creditedTasks([next]),[],[],undefined,b).studyMinutes,5);
  const fixed={...next,...correctRun([next],issue,issue.start,at(a,"20:10"),at(b,"10:00"))};
  assert.deepEqual(next,original);
  assert.equal(dailyPlan(fixed,b,b),20);
  assert.equal(fixed.actualMinutes,15);
  assert.deepEqual(fixed.segments[1],next.segments[1]);
  assert.equal(getBadgeStats(creditedTasks([fixed]),[],[],undefined,b).studyMinutes,15);
  assert.equal(recordedRuns([fixed],c).some(r=>r.pending),false);
});

test("history rejects overlap, reversed, future and different-day edits; extensions allowed",()=>{
  const other={...part,id:"other",segments:[segment(a,"18:15","18:25")]};
  const [run]=recordedRuns([part],a);
  for (const [s,e] of [[run.start,at(a,"18:16")],[run.end,run.start],[at(b,"08:00"),at(b,"08:10")],
    [run.start,at(a,"21:00")]]) assert.equal(correctRun([part,other],run,s,e,at(a,"20:00")),undefined);
  assert.equal(correctRun([part,other],run,run.start,at(a,"18:15"),at(a,"20:00")).actualMinutes,15);
});

const daily={...task,repeatType:"daily",endDate:"2026-06-07"};
test("shortening and switching frequency changes only this and later untouched occurrences",()=>{
  const all=buildRepeatSeriesTasks(daily,a);
  const next=all[1];
  const changed={...next,repeatType:"weekly",repeatDays:[0,2,4],endDate:"2026-06-04"};
  const done={...all[2],status:"completed",actualMinutes:5};
  all[2]=done;
  const result=reschedule(next,changed,all,new Set(),a);
  assert.deepEqual(result.updates.map(u=>u.task.startDate),[b,"2026-06-03"]);
  assert.deepEqual(result.remove.map(t=>t.startDate),["2026-06-04","2026-06-05","2026-06-06","2026-06-07"]);
  assert.equal(result.creates.length,0);
  assert.equal(result.updates[0].patch.repeatType,"weekly");
  assert.equal(extendRepeats([all[0],done],new Set(),c).length,0);
});

test("extending a schedule avoids deleted dates and never inherits completed timer data",()=>{
  const all=buildRepeatSeriesTasks({...daily,endDate:b},a);
  const edited={...all[1],endDate:"2026-06-04"};
  const result=reschedule(all[1],edited,all,new Set(["repeat:x:"+c]),a);
  assert.deepEqual(result.creates.map(t=>t.startDate),["2026-06-03","2026-06-04"]);
  const open=buildRepeatSeriesTasks({...daily,endDate:undefined},a);
  assert.equal(open.length,91);
  const more=extendRepeats(open,new Set(),c);
  assert.equal(more.length,2);
  assert.equal(more[0].startDate,shiftDay(a,91));
  assert.equal(extendRepeats([...open,...more],new Set(),c).length,0);
  assert.equal(extendRepeats(open,new Set(["stop:x"]),c).length,0);
  assert.deepEqual(buildRepeatSeriesTasks({...daily,repeatType:"weekly",repeatDays:[0],endDate:a},a),[]);
});

test("legacy manually pruned schedules stay stopped, including future tombstoned tails",()=>{
  const open=buildRepeatSeriesTasks({...daily,endDate:undefined},a);
  assert.deepEqual(extendRepeats(open.slice(0,3),new Set(),shiftDay(a,45)),[]);
  assert.deepEqual(extendRepeats(open.slice(0,10),new Set(open.slice(10).map(t=>t.id)),a),[]);
});

test("a full summer schedule must not restart after months of inactivity",()=>{
  for (const rule of [{repeatType:"daily"},{repeatType:"weekly",repeatDays:[1,3,5]}]) {
    const batch=buildRepeatSeriesTasks({...daily,...rule,startDate:b,endDate:undefined},b);
    const last=batch.at(-1).startDate;
    assert.ok(last>shiftDay(b,77));
    assert.ok(extendRepeats(batch,new Set(),last).length>0);
    for (const status of ["expired","completed","pending"]) {
      const history=batch.map(t=>({...t,status}));
      assert.deepEqual(extendRepeats(history,new Set(),"2026-12-28"),[]);
    }
  }
});

test("overdue reminders use the last seven past due dates, preserving all history",()=>{
  const today="2027-01-03";
  const dates=[-90,-31,-30,-8,-7,-1,0,1];
  const tasks=dates.map(n=>({...task,endDate:shiftDay(today,n)}));
  const inRange=range=>tasks.filter(t=>overdue(t,today,overdueSince(today,range)));
  assert.deepEqual(inRange("7"),tasks.slice(4,6));
  assert.deepEqual(inRange("30"),tasks.slice(2,6));
  assert.deepEqual(inRange("all"),tasks.slice(0,6));
  assert.equal(overdue({...tasks[5],status:"completed"},today,overdueSince(today,"all")),false);
  assert.equal(overdue({...tasks[5],repeatType:"weekly"},today,overdueSince(today,"7")),false);
});

test("an acknowledged reminder postpones the guard, but not beyond midnight",()=>{
  const running={...task,status:"running",startTime:iso(a,"23:00"),remindAt:iso(a,"23:35")};
  assert.equal(guardRun(running,at(a,"23:45")).actualMinutes,45);
  const extended={...running,remindAt:iso(a,"23:52")};
  assert.equal(guardRun(extended,at(a,"23:45")),undefined);
  const guarded=guardRun(extended,at(b,"08:00"));
  assert.equal(guarded.actualMinutes,60);
  assert.equal(guarded.segments[0].review,"pending");
});

test("confirmed long records enter both the weekly average and badge progress",()=>{
  const record={...task,segments:[segment(a,"14:00","18:00")],actualMinutes:240,status:"paused"};
  const [run]=recordedRuns([record],a);
  const accepted={...record,...correctRun([record],run,run.start,run.end,at(a,"19:00"))};
  const tasks=creditedTasks([accepted]);
  assert.equal(weeklyReport({tasks,exams:[],ledger:[],badges:[],today:a},a).now.average,240);
  assert.equal(getBadgeStats(tasks,[],[],undefined,a).studyMinutes,240);
});
