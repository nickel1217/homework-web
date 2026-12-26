import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPending, cachedFamily, discardPending, flushPending, pendingWrites,
  queueNew, queuePatch, remember, safeSnapshot,
} from "../src/offline.ts";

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
  const state = { calls, storage, failTable:"", race:false };
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    const query = Object.fromEntries(url.searchParams);
    const body = init.body && JSON.parse(init.body);
    const prefer = new Headers(init.headers).get("prefer");
    calls.push({method:init.method,table,query,body,prefer});
    if (table===state.failTable) return Response.json({message:"interrupted"},{status:400});
    if (init.method==="PATCH") return Response.json(state.race ? [] : [{id:item.id}]);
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

test("repeat tasks are uploaded in batches, stopping before a deleted task",async t=>{
  const {calls} = setup(t);
  const tasks = Array.from({length:105},(_,i)=>({...item,id:"day-"+i}));
  queueNew("demo",tasks);
  const result = await flushPending("demo",backup,new Set(["day-103"]));
  assert.equal(result.conflict.after.id,"day-103");
  assert.deepEqual(calls.map(c=>c.body.length),[100,3]);
  assert.deepEqual(pendingWrites("demo").map(op=>op.after.id),["day-103","day-104"]);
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
  const db = {
    transaction() {
      const tx = {
        objectStore:()=>({
          get(key) {
            const req = {result:structuredClone(records.get(key))};
            queueMicrotask(()=>{ req.onsuccess();tx.oncomplete?.(); });
            return req;
          },
          put(value,key) { records.set(key,structuredClone(value)); },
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
