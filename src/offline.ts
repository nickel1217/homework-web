import { addCloudTasks, addCloudLedger, savePlanWrite, updateCloudTaskIfUnchanged } from "./supabase.ts";
import { applyPlan, type PlanWrite } from "./longPlan.ts";
import { localDay } from "./studyLogic.ts";
import type { BackupData, PointLedger, Task } from "./types";

export type Changes = Parameters<typeof updateCloudTaskIfUnchanged>[2];
type Operation = {
  plan?:undefined;
  id:string; before?:Task; after:Task; change?:Changes; credit?:PointLedger;
} | {id:string; plan:PlanWrite; after:Pick<Task,"id"|"title">; before?:never; change?:never; credit?:never};
const key = (family:string)=>"homework-pending-v1:"+family;
export function pendingWrites(family:string):Operation[] {
  const queue = JSON.parse(localStorage.getItem(key(family)) || "[]");
  if (!Array.isArray(queue)) throw new Error("本机记录异常，请保留浏览器数据。");
  return queue;
}

function replace(family:string, operations:Operation[]) {
  if (operations.length) localStorage.setItem(key(family),JSON.stringify(operations));
  else localStorage.removeItem(key(family));
}

function append(family:string, items:Operation[]) {
  const current = pendingWrites(family);
  replace(family,[...current,...items]);
}

export function queueNew(family:string, tasks:Task[]) {
  append(family,tasks.map(after=>({id:crypto.randomUUID(),after})));
}

export function queuePlan(family:string,plan:PlanWrite) {
  append(family,[{id:plan.planner.revision,plan,after:{id:"planner",title:plan.label}}]);
}

export function queuePatch(family:string, before:Task, change:Changes, credit?:PointLedger) {
  const after = JSON.parse(JSON.stringify({...before,...change},(_,v)=>v===null?undefined:v)) as Task;
  append(family,[{id:crypto.randomUUID(),before,after,change,credit}]);
}

export function discardPending(family:string, ids:string[]) {
  replace(family,pendingWrites(family).filter(op=>!ids.includes(op.id)));
}

export function applyPending(snapshot:BackupData, items:Operation[]):BackupData {
  let planner=snapshot.planner;
  let tasks = new Map(snapshot.tasks.map(t=>[t.id,t]));
  const ledger = new Map(snapshot.ledger?.map(e=>[e.id,e]));
  const deleted = new Set(snapshot.deletedTaskIds);
  for (const op of items) {
    if (op.plan) {
      tasks=new Map(applyPlan([...tasks.values()],op.plan).map(t=>[t.id,t]));
      planner=op.plan.planner;
      continue;
    }
    const {after,credit}=op;
    // The downloadable local version must include records deleted elsewhere.
    deleted.delete(after.id);
    tasks.set(after.id,after);
    if (credit) ledger.set(credit.id,credit);
  }
  return {...snapshot,planner,deletedTaskIds:[...deleted],tasks:[...tasks.values()],ledger:[...ledger.values()]};
}

function sameTask(a:Task,b:Task) {
  const fields = (t:Task)=>[t.id,t.status,t.startTime||null,t.endTime,t.startDate,t.endDate,t.actualMinutes,
    t.repeatType,t.repeatDays,t.assignmentType ?? "课外作业",t.autoComplete,t.rewardPoints,t.penaltyPoints,t.overduePoints,t.title,t.category,
    t.description,t.segments,t.estimated,t.totalSessionId,t.plannedMinutes,t.remindAt];
  return JSON.stringify(fields(a))===JSON.stringify(fields(b));
}

// Replay in order before server-side midnight reconciliation. Never revive a
// deleted task or overwrite an edit by another device. A lost response is safe:
// the task already matches 'after', and completion payments have stable IDs.
export async function flushPending(family:string, cloud:BackupData, deleted:Set<string>) {
  const tasks = new Map(cloud.tasks.map(t=>[t.id,t]));
  let changed = false;
  const queue = pendingWrites(family);
  for (let i=0; i<queue.length; i++) {
    const op = queue[i];
    if (op.plan) {
      if (!await savePlanWrite(family,op.plan)) return {changed,conflict:op};
      for (const item of op.plan.before) tasks.delete(item.id);
      for (const item of op.plan.after) tasks.set(item.id,item);
      discardPending(family,[op.id]);
      changed=true;
      continue;
    }
    const {before,after,credit,change} = op;
    const current = tasks.get(after.id);
    if (deleted.has(after.id)) return {changed,conflict:op};
    if (!current || !sameTask(current,after)) {
      if (before && change) {
        if (!current || !sameTask(current,before)) return {changed,conflict:op};
        if (!await updateCloudTaskIfUnchanged(family,before,change)) return {changed,conflict:op};
      } else {
        if (current) return {changed,conflict:op};
        // Keep repeats and photo imports in batches without jumping over
        // a timer transition, duplicate, deletion or conflict.
        const batch = [op];
        const ids = new Set([after.id]);
        while (batch.length<100 && i+1<queue.length) {
          const next = queue[i+1];
          const id = next.after.id;
          if (next.plan || next.before || next.credit || tasks.has(id) || deleted.has(id) || ids.has(id)) break;
          ids.add(id);
          batch.push(next);
          i++;
        }
        await addCloudTasks(family,batch.map(entry=>entry.after),true);
        for (const entry of batch) tasks.set(entry.after.id,entry.after);
        discardPending(family,batch.map(entry=>entry.id));
        changed = true;
        continue;
      }
    }
    if (credit) await addCloudLedger(family,credit.type,credit.points,credit.reason,credit.id,credit.createdAt);
    tasks.set(after.id,after);
    discardPending(family,[op.id]);
    changed = true;
  }
  return {changed};
}

// Only non-secret learning data is cached. Local restores keep the live
// parent password; neither camera originals nor OCR credentials are included.
export function safeSnapshot(data:BackupData):BackupData {
  return {...data,settings:data.settings.map(({id,childName,badgeStartDate,companion,wishId})=>
    ({id,childName,badgeStartDate,companion,wishId}))};
}

type Cache = {latest:BackupData; daily:BackupData[]};
function localStore() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request = indexedDB.open("homework-safety-v1",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("families");
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function cachedFamily(family:string):Promise<Cache|undefined> {
  const db = await localStore();
  return new Promise((resolve,reject)=>{
    const request = db.transaction("families").objectStore("families").get(family);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    db.close();
  });
}
export async function remember(family:string,data:BackupData) {
  const latest = safeSnapshot(data);
  const db = await localStore();
  return new Promise<void>((resolve,reject)=>{
    const tx = db.transaction("families","readwrite");
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    const store = tx.objectStore("families");
    const request = store.get(family);
    request.onsuccess=()=>{
      const daily:BackupData[] = request.result?.daily ?? [];
      const date = localDay(Date.now());
      if (!daily.length || localDay(Date.parse(daily[0].exportedAt!))!==date) daily.unshift(latest);
      store.put({latest,daily:daily.slice(0,7)},family);
    };
    db.close();
  });
}
