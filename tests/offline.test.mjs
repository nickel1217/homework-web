import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPending, cachedFamily, discardPending, flushPending, pendingWrites,
  queueNew, queuePatch, queuePlan, remember, resolveConflict, safeSnapshot,
  syncBackups, syncConflicts,
} from "../src/offline.ts";
import { decodeStudyData } from "../src/studyData.ts";
import { blankPlanner } from "../src/longPlan.ts";

const day = "2026-05-10";
const at = time => new Date(day+"T"+time).toISOString();
const item = {
  id:"a", title:"口算", category:"数学", assignmentType:"课外作业", description:"",
  startDate:day, createdAt:at("16:57"), plannedMinutes:20, actualMinutes:0,
  status:"pending", repeatType:"none", autoComplete:true, rewardPoints:2, penaltyPoints:1, overduePoints:0,
};
const start = {status:"running",startTime:at("17:00")};
const finished = {status:"completed",actualMinutes:15,endTime:at("17:15"),segments:[{start:start.startTime,end:at("17:15")}]};
const credit = {id:"complete:demo:a",type:"earn",points:2,reason:"按时完成作业：口算",createdAt:at("17:15")};
const backup = {
  tasks:[item],badges:[],exams:[],rewards:[],ledger:[],exportedAt:at("17:20"),
  settings:[{
    id:"default",childName:"小星",badgeStartDate:day,wishId:"bike",
    companion:{name:"小月",adoptedAt:at("15:00"),days:[day],outfit:"plain"},
    parentPassword:"no-local-copy",baiduOcr:{mode:"local",apiKey:"no-local-key",secretKey:"no-local-secret"},
  }],
};

function replaceGlobal(t,name,value) {
  const original = Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,name,original);
    else delete globalThis[name];
  });
}

function setup(t) {
  const storage = new Map();
  replaceGlobal(t,"localStorage",{
    getItem:key=>storage.get(key) ?? null,
    setItem:(key,value)=>storage.set(key,String(value)),
    removeItem:key=>storage.delete(key),
  });
  const calls = [];
  const state = { calls, storage, failTable:"", race:false, ignored:new Set(), planAccepted:true };
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    const query = Object.fromEntries(url.searchParams);
    const body = init.body && JSON.parse(init.body);
    const prefer = new Headers(init.headers).get("prefer");
    calls.push({method:init.method,table,query,body,prefer});
    if (table===state.failTable) return Response.json({message:"interrupted"},{status:400});
    if (table==="homework_plan_write") return Response.json(state.planAccepted);
    if (init.method==="PATCH") return Response.json(state.race ? [] : [{id:query.id.slice(3)}]);
    if (table==="family_tasks" && init.method==="POST" && query.select==="id") {
      return Response.json(body.filter(row=>!state.ignored.has(row.id)).map(({id})=>({id})));
    }
    return new Response(null,{status:204});
  });
  return state;
}

test("local overlays stay in their family, replace credits by ID and keep unrelated pending edits", t=>{
  const {storage,calls} = setup(t);
  queueNew("other",[{ ...item,id:"other" }]);
  queuePatch("demo",item,start);
  queuePatch("demo",{ ...item,...start },{ ...finished,startTime:null },credit);
  const edits = pendingWrites("demo");
  assert.equal(edits.length,2);
  assert.deepEqual(pendingWrites("other").map(op=>op.after.id),["other"]);
  const local = applyPending({ ...backup,ledger:[credit] },edits);
  assert.equal(local.tasks[0].status,"completed");
  assert.equal(local.tasks[0].startTime,undefined);
  assert.equal(local.ledger.length,1);
  assert.equal(backup.tasks[0].status,"pending");
  assert.equal(backup.ledger.length,0);
  queueNew("demo",[{ ...item,id:"another" }]);
  discardPending("demo",edits.map(op=>op.id));
  assert.deepEqual(pendingWrites("demo").map(op=>op.after.id),["another"]);
  assert.equal(storage.size,2);
  assert.equal(calls.length,0);
});

test("an offline task, start, completion and credit replay in order, retaining original payment date", async t=>{
  const {calls,storage} = setup(t);
  queueNew("demo",[item]);
  queuePatch("demo",item,start);
  queuePatch("demo",{ ...item,...start },finished,credit);
  const empty = { ...backup,tasks:[] };
  const result = await flushPending("demo",empty,new Set());
  assert.equal(result.changed,true);
  assert.equal(result.conflict,undefined);
  assert.deepEqual(calls.map(c=>[c.method,c.table]),[
    ["POST","family_tasks"],["PATCH","family_tasks"],["PATCH","family_tasks"],["POST","family_ledger"],
  ]);
  assert.equal(calls[0].body[0].family_code,"demo");
  assert.equal(calls[1].query.family_code,"eq.demo");
  assert.equal(calls[1].query.status,"eq.pending");
  assert.equal(calls[2].query.status,"eq.running");
  assert.equal(calls[2].query.start_time,"eq."+start.startTime);
  assert.equal(calls[3].body[0].created_at,credit.createdAt);
  assert.equal(calls[3].body[0].id,credit.id);
  for (const call of [calls[0],calls[3]]) assert.match(call.prefer,/resolution=ignore-duplicates/);
  assert.equal(storage.size,0);
  assert.equal((await flushPending("demo",empty,new Set())).changed,false);
  assert.equal(calls.length,4);
});

test("an interrupted replay only removes confirmed operations and retries the payment, not the task",async t=>{
  const state = setup(t);
  queuePatch("demo",item,start);
  queuePatch("demo",{...item,...start},finished,credit);
  state.failTable = "family_tasks";
  await assert.rejects(flushPending("demo",backup,new Set()));
  assert.equal(pendingWrites("demo").length,2);
  state.failTable = "family_ledger";
  await assert.rejects(flushPending("demo",backup,new Set()));
  const remaining = pendingWrites("demo");
  assert.equal(remaining.length,1);
  assert.equal(remaining[0].credit.id,credit.id);
  state.failTable = "";
  state.calls.length = 0;
  const synced = { ...backup,tasks:[{ ...item,...start,...finished }] };
  await flushPending("demo",synced,new Set());
  assert.deepEqual(state.calls.map(c=>c.table),["family_ledger"]);
  assert.equal(state.calls[0].body[0].id,credit.id);
  assert.match(state.calls[0].prefer,/resolution=ignore-duplicates/);
  assert.equal(pendingWrites("demo").length,0);
});

test("repeat batches skip deleted occurrences and continue with the next one",async t=>{
  const {calls} = setup(t);
  const tasks = Array.from({length:105},(_,i)=>({...item,id:"day-"+i}));
  queueNew("demo",tasks);
  const result = await flushPending("demo",backup,new Set(["day-103"]));
  assert.equal(result.conflict.after.id,"day-103");
  assert.deepEqual(calls.map(c=>c.body.length),[100,3,1]);
  assert.deepEqual(pendingWrites("demo").map(op=>op.after.id),["day-103"]);
});

test("an ignored insert and a cancelled series keep only their own pending operations", async t=>{
  const {calls,ignored} = setup(t);
  ignored.add("a");
  const repeat = {...item,id:"repeat:daily:"+day,repeatType:"daily"};
  queueNew("demo",[item,{...item,id:"b"},repeat]);
  queuePatch("demo",item,start);
  const result = await flushPending("demo",{...backup,tasks:[]},new Set(["stop:daily"]));
  assert.ok(result.changed);
  assert.deepEqual(calls.map(c=>c.body.map(row=>row.id)),[["a","b"]]);
  assert.deepEqual(pendingWrites("demo").map(op=>op.after.id),["a",repeat.id,"a"]);
});

test("remote edits, deletions and late concurrent updates block replay before awarding points",async t=>{
  const state = setup(t);
  queuePatch("demo",item,{...start,...finished},credit);
  const [op] = pendingWrites("demo");
  for (const tasks of [[],[{...item,title:"已修改"}],[{...item,actualMinutes:1}],[{...item,assignmentType:"学校作业"}],[{...item,repeatDays:[1]}]]) {
    const result = await flushPending("demo",{...backup,tasks},new Set());
    assert.equal(result.conflict.id,op.id);
    assert.equal(result.changed,false);
  }
  const deleted = await flushPending("demo",backup,new Set([item.id]));
  assert.equal(deleted.conflict.id,op.id);
  const copy = applyPending({...backup,tasks:[],deletedTaskIds:[item.id,"deleted"]},[op]);
  assert.deepEqual(copy.deletedTaskIds,["deleted"]);
  assert.equal(copy.tasks[0].status,"completed");
  assert.equal(state.calls.length,0);
  state.race = true;
  const raced = await flushPending("demo",backup,new Set());
  assert.equal(raced.conflict.id,op.id);
  assert.deepEqual(state.calls.map(c=>c.table),["family_tasks"]);
  assert.deepEqual(pendingWrites("demo"),[op]);
  discardPending("demo",[op.id]);
  queueNew("demo",[item]);
  const collision = await flushPending("demo",{ ...backup,tasks:[{...item,category:"阅读"}] },new Set());
  assert.equal(collision.conflict.after.id,item.id);
  assert.equal(state.calls.length,1);
});

test("cached learning data retains companion and wish without copying credentials or mutating live settings",()=>{
  const snapshot = safeSnapshot(backup);
  const {parentPassword,baiduOcr,...visible} = backup.settings[0];
  assert.deepEqual(snapshot.settings,[visible]);
  assert.ok(parentPassword && baiduOcr.secretKey);
  assert.doesNotMatch(JSON.stringify(snapshot),/parentPassword|baiduOcr|no-local-/);
});

// Minimal asynchronous get / put behaviour; never read the user's real browser profile.
function mockIndexedDb(t) {
  const records = new Map();
  const state = { failWrites:false };
  const db = {
    transaction() {
      const tx = {
        objectStore:()=>({
          get(key) {
            const req = {result:structuredClone(records.get(JSON.stringify(key)))};
            queueMicrotask(()=>{
              req.onsuccess();
              if (tx.error) tx.onabort?.();
              else tx.oncomplete?.();
            });
            return req;
          },
          put(value,key) {
            if (state.failWrites) tx.error = new Error("Quota exceeded");
            else records.set(JSON.stringify(key),structuredClone(value));
          },
        }),
      };
      return tx;
    },
    close() {},
  };
  replaceGlobal(t,"indexedDB",{
    open() {
      const request = {result:db};
      queueMicrotask(()=>request.onsuccess());
      return request;
    },
  });
  return state;
}

test("automatic backups retain seven separate days and update the latest copy within the same day",async t=>{
  mockIndexedDb(t);
  const clock = t.mock.method(Date,"now");
  for (let i=1; i<=10; i++) {
    const when = new Date(2026,4,i,11).getTime();
    clock.mock.mockImplementation(()=>when);
    await remember("demo",{...backup,exportedAt:new Date(when).toISOString()});
  }
  assert.equal(await cachedFamily("other"),undefined);
  const later = new Date(2026,4,10,14).toISOString();
  await remember("demo",{...backup,exportedAt:later,ledger:[credit]});
  const cache = await cachedFamily("demo");
  assert.equal(cache.daily.length,7);
  assert.deepEqual(cache.daily.map(s=>new Date(s.exportedAt).getDate()),[10,9,8,7,6,5,4]);
  assert.equal(cache.latest.exportedAt,later);
  assert.deepEqual(cache.latest.ledger,[credit]);
  assert.doesNotMatch(JSON.stringify(cache),/no-local-|parentPassword|baiduOcr/);
});

const span = (from,to) => ({start:at(from),end:at(to)});
const first = span("17:00","17:15"), second = span("17:20","17:40"), third = span("18:00","18:10");
function paused(...segments) {
  const duration = segments.reduce((sum,s)=>sum+Date.parse(s.end)-Date.parse(s.start),0);
  return {...item,status:"paused",actualMinutes:Math.floor(duration/60000),segments};
}
const cloudWith = (...tasks)=>({...backup,tasks});
const ids = ()=>pendingWrites("demo").map(op=>op.after.id);

test("replaying a stopped timer never opens a live clock across another saved session",async t=>{
  const {calls}=setup(t);
  queuePatch("demo",item,start);
  queuePatch("demo",{...item,...start},{...paused(first),startTime:null});
  const other = {...paused(second),id:"b"};
  await flushPending("demo",cloudWith(item,other),new Set());
  assert.deepEqual(ids(),[]);
  assert.deepEqual(calls.map(c=>c.body.status),["paused"]);
  assert.equal(calls[0].body.actual_minutes,15);
});

test("conflicted timer chains do not block unrelated completions or post the wrong credit", async t=>{
  const {calls} = setup(t);
  mockIndexedDb(t);
  const b = {...item,id:"b"}, c = {...item,id:"c"};
  const cloud = cloudWith(paused(span("17:03","17:08")),b,c);
  queuePatch("demo",item,start);
  queuePatch("demo",b,{...finished,segments:[second],actualMinutes:20,endTime:second.end},
    {...credit,id:"complete:demo:b"});
  queuePatch("demo",{...item,...start},{...finished,startTime:null},credit);
  queuePatch("demo",c,{...start,startTime:third.start});
  const result = await flushPending("demo",cloud,new Set(["c"]));
  assert.equal(result.changed,true);
  assert.deepEqual(calls.map(c=>c.table),["family_tasks","family_ledger"]);
  assert.equal(calls[0].query.id,"eq.b");
  assert.equal(calls[1].body[0].id,"complete:demo:b");
  assert.deepEqual(ids(),["a","a","c"]);
  const latest = {...cloud,deletedTaskIds:["c"]};
  const [a,deleted] = syncConflicts("demo",latest);
  assert.equal(a.local.status,"completed");
  assert.equal(a.opIds.length,2);
  assert.equal(a.cloud.status,"paused");
  assert.equal(a.merged,undefined);
  assert.equal(deleted.cloud,undefined);
  assert.ok(deleted.localBlocked);
  assert.ok(await resolveConflict("demo",deleted,"local",latest));
  assert.equal(await resolveConflict("demo",a,"cloud",latest),undefined);
  assert.deepEqual(ids(),["c"]);
  assert.equal(calls.length,2);
  const [copy] = await syncBackups("demo");
  assert.equal(copy.choice,"cloud");
  assert.equal(copy.local.tasks.find(row=>row.id==="a").status,"completed");
  assert.deepEqual(copy.local.ledger,[credit]);
  assert.ok(!copy.cloud.tasks.some(row=>row.id==="c"));
  assert.deepEqual(copy.cloud.deletedTaskIds,["c"]);
});

test("a failed planner revision holds its later daily timers and revisions, not ordinary homework",async t=>{
  const state = setup(t);
  mockIndexedDb(t);
  state.planAccepted=false;
  const long = {...item,id:"long:goal:"+day};
  const cloud = {...cloudWith(long),planner:blankPlanner()};
  const plan = {previous:"",planner:{...blankPlanner(),revision:"first"},label:"阅读计划",before:[],after:[]};
  queuePlan("demo",plan);
  queuePatch("demo",long,start);
  queuePlan("demo",{...plan,previous:"first",planner:{...plan.planner,revision:"second"}});
  queueNew("demo",[item]);
  await flushPending("demo",cloud,new Set());
  assert.deepEqual(state.calls.map(c=>c.table),["homework_plan_write","family_tasks"]);
  assert.deepEqual(ids(),["planner",long.id,"planner"]);
  const [review] = syncConflicts("demo",cloud);
  assert.ok(review.plan && review.localBlocked);
  assert.equal(review.opIds.length,3);
  assert.ok(await resolveConflict("demo",review,"cloud",{...cloud,planner:plan.planner}));
  assert.ok(await resolveConflict("demo",review,"local",cloud));
  assert.equal(await resolveConflict("demo",review,"cloud",cloud),undefined);
  assert.deepEqual(ids(),[]);
});

test("linked tasks wait for a conflicted total timer before posting completion points",async t=>{
  const {calls} = setup(t);
  mockIndexedDb(t);
  const session = {...item,id:"session:1",category:"未分科",title:"总计时",autoComplete:false,
    rewardPoints:0,penaltyPoints:0};
  const saved = {...session,...finished};
  const cloud = cloudWith(item,{...saved,segments:[second],actualMinutes:20,endTime:second.end});
  queuePatch("demo",session,finished);
  queuePatch("demo",item,{status:"completed",endTime:first.end,totalSessionId:session.id},credit);
  queueNew("demo",[{...item,id:"b"}]);
  await flushPending("demo",cloud,new Set());
  assert.deepEqual(calls.map(c=>c.table),["family_tasks"]);
  assert.deepEqual(ids(),[session.id,item.id]);
  const [timer,child] = syncConflicts("demo",cloud);
  assert.ok(child.localBlocked);
  assert.ok(await resolveConflict("demo",child,"local",cloud));
  assert.equal(await resolveConflict("demo",timer,"cloud",cloud),undefined);
  await flushPending("demo",cloud,new Set());
  assert.deepEqual(calls.slice(1).map(c=>c.table),["family_tasks","family_ledger"]);
  assert.equal(calls[2].body[0].id,credit.id);
  assert.deepEqual(ids(),[]);
});

test("automatic replay merges the last pause, deduplicates shared intervals and keeps both pre-merge snapshots",async t=>{
  const {calls} = setup(t);
  mockIndexedDb(t);
  const base = paused(first), remote = paused(first,third);
  const running = {...base,status:"running",startTime:second.start};
  queuePatch("demo",base,{status:"running",startTime:second.start});
  queuePatch("demo",running,{...paused(first,second),startTime:null});
  const result = await flushPending("demo",cloudWith(remote),new Set());
  assert.equal(result.merged,1);
  assert.equal(result.conflict,undefined);
  assert.deepEqual(ids(),[]);
  assert.equal(calls.length,1);
  assert.equal(calls[0].query.actual_minutes,"eq.25");
  assert.equal(calls[0].body.actual_minutes,45);
  assert.deepEqual(decodeStudyData(calls[0].body.description).segments,[first,second,third]);
  await remember("demo",backup);
  const [copy] = await syncBackups("demo");
  assert.equal(copy.choice,"auto");
  assert.deepEqual(copy.local.tasks[0].segments,[first,second]);
  assert.deepEqual(copy.cloud.tasks[0],remote);
  assert.doesNotMatch(JSON.stringify(copy),/no-local-|parentPassword|baiduOcr/);
  assert.deepEqual(await syncBackups("other"),[]);
  assert.equal((await flushPending("demo",cloudWith(paused(first,second,third)),new Set())).changed,false);
  assert.equal(calls.length,1);
});

test("with no common baseline, a parent can approve merging non-overlapping paused logs", async t=>{
  const {calls} = setup(t);
  mockIndexedDb(t);
  const cloud = cloudWith({...paused(second),title:"云端试卷"});
  queueNew("demo",[paused(first)]);
  const result = await flushPending("demo",cloud,new Set());
  assert.equal(result.changed,false);
  const [review] = syncConflicts("demo",cloud);
  assert.equal(review.merged.actualMinutes,35);
  assert.equal(await resolveConflict("demo",review,"merge",cloud),undefined);
  assert.deepEqual(ids(),[]);
  assert.equal(calls.length,1);
  assert.equal(calls[0].body.title,"云端试卷");
  assert.deepEqual(decodeStudyData(calls[0].body.description).segments,[first,second]);
  assert.equal((await syncBackups("demo"))[0].choice,"merge");
});

test("stale local chains, changed cloud snapshots, conflicts with other timers and failed CAS never discard edits", async t=>{
  const state = setup(t);
  mockIndexedDb(t);
  queueNew("demo",[paused(first)]);
  const cloud = cloudWith(paused(second));
  const [review] = syncConflicts("demo",cloud);
  assert.ok(await resolveConflict("demo",review,"cloud",cloudWith(paused(third))));
  const overlap = cloudWith(paused(second),{...paused(first),id:"b"});
  for (const choice of ["local","merge"]) assert.ok(await resolveConflict("demo",review,choice,overlap));
  assert.equal(state.calls.length,0);
  assert.equal((await syncBackups("demo")).length,0);
  state.race = true;
  assert.ok(await resolveConflict("demo",review,"local",cloud));
  assert.deepEqual(ids(),["a"]);
  assert.equal(state.calls.length,1);
  assert.equal((await syncBackups("demo")).length,1);
  queuePatch("demo",paused(first),{title:"本机新改动"});
  assert.ok(await resolveConflict("demo",review,"cloud",cloud));
  assert.deepEqual(ids(),["a","a"]);
  assert.equal(state.calls.length,1);
});

test("local selection cannot undo settled status, a linked session or a paid completion",async t=>{
  const {calls} = setup(t);
  mockIndexedDb(t);
  queueNew("demo",[paused(first)]);
  for (const cloud of [
    cloudWith({...item,...finished}),
    cloudWith({...item,status:"expired"}),
    cloudWith({...item,totalSessionId:"session:123"}),
    {...cloudWith(item),ledger:[credit]},
  ]) {
    const [review] = syncConflicts("demo",cloud);
    assert.ok(review.localBlocked);
    assert.ok(await resolveConflict("demo",review,"local",cloud));
    assert.ok(await resolveConflict("demo",review,"merge",cloud));
    assert.deepEqual(ids(),["a"]);
  }
  assert.deepEqual(calls,[]);
});

test("a concurrent write during auto-merge keeps both local operations and the pre-merge backup",async t=>{
  const state = setup(t);
  mockIndexedDb(t);
  state.race=true;
  const cloud = cloudWith(paused(second));
  queuePatch("demo",item,start);
  queuePatch("demo",{...item,...start},{...paused(first),startTime:null});
  const result = await flushPending("demo",cloud,new Set());
  assert.equal(result.changed,false);
  assert.equal(result.merged,0);
  assert.deepEqual(ids(),["a","a"]);
  assert.equal(state.calls.length,1);
  const [backup] = await syncBackups("demo");
  assert.deepEqual(backup.local.tasks[0],paused(first));
  assert.deepEqual(backup.cloud.tasks[0],paused(second));
  state.race=false;
  // A successful write followed by a lost response must not double the time.
  await flushPending("demo",cloudWith(paused(first,second)),new Set());
  assert.equal(state.calls.length,1);
  assert.deepEqual(ids(),[]);
});

test("when keeping a local completion, retry only its stable credit after a failed ledger request",async t=>{
  const state = setup(t);
  mockIndexedDb(t);
  const remote = {...paused(second),title:"新版",repeatDays:[1,2],remindAt:second.end};
  const cloud = cloudWith(remote);
  queuePatch("demo",item,start);
  queuePatch("demo",{...item,...start},{...finished,startTime:null},credit);
  const [review] = syncConflicts("demo",cloud);
  state.failTable="family_ledger";
  await assert.rejects(resolveConflict("demo",review,"local",cloud));
  assert.deepEqual(ids(),["a","a"]);
  const [write,payment] = state.calls;
  assert.equal(write.query.title,"eq.新版");
  assert.equal(write.query.repeat_days,"eq.{1,2}");
  assert.equal(write.body.start_time,null);
  assert.equal(write.body.repeat_days,null);
  assert.equal(decodeStudyData(write.body.description).remindAt,undefined);
  assert.equal(payment.body[0].id,credit.id);
  assert.equal((await syncBackups("demo"))[0].choice,"local");
  state.failTable="";
  state.calls.length=0;
  await flushPending("demo",cloudWith(review.local),new Set());
  assert.deepEqual(ids(),[]);
  assert.deepEqual(state.calls.map(c=>c.table),["family_ledger"]);
  assert.deepEqual(state.calls[0].body,payment.body);
  assert.match(state.calls[0].prefer,/resolution=ignore-duplicates/);
});

test("failed backup prevents automatic or parent resolution without blocking unrelated inserts",async t=>{
  const {calls} = setup(t);
  const db = mockIndexedDb(t);
  db.failWrites=true;
  queuePatch("demo",item,paused(first));
  queueNew("demo",[{...item,id:"b"}]);
  const cloud = cloudWith(paused(second));
  const result = await flushPending("demo",cloud,new Set());
  assert.equal(result.backupFailed,true);
  assert.equal(result.merged,0);
  assert.deepEqual(ids(),["a"]);
  const [review] = syncConflicts("demo",cloud);
  assert.ok(review.merged);
  for (const choice of ["local","cloud","merge"]) {
    assert.match(await resolveConflict("demo",review,choice,cloud),/备份/);
    assert.deepEqual(ids(),["a"]);
  }
  assert.equal(calls.length,1);
  assert.equal(calls[0].body[0].id,"b");
  assert.deepEqual(await syncBackups("demo"),[]);
});
