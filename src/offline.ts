import { insertPendingTasks, addCloudLedger, replaceCloudTaskIfUnchanged, savePlanWrite, updateCloudTaskIfUnchanged } from "./supabase.ts";
import { applyPlan, isLong, type PlanWrite } from "./longPlan.ts";
import { hasTimeOverlap, manualMergeTask, mergeTask, sameTask } from "./syncMerge.ts";
import { seriesId } from "./repeatSchedule.ts";
import { localDay } from "./studyLogic.ts";
import type { BackupData, PointLedger, Task } from "./types";

export type Changes = Parameters<typeof updateCloudTaskIfUnchanged>[2];
type Operation = {
  plan?:undefined;
  id:string; before?:Task; after:Task; change?:Changes; credit?:PointLedger;
} | {id:string; plan:PlanWrite; after:Pick<Task,"id"|"title">; before?:never; change?:never; credit?:never};
export type SyncChoice = "local" | "cloud" | "merge";
export type SyncConflict = {
  key:string; title:string; opIds:string[]; local?:Task; cloud?:Task; merged?:Task;
  localBlocked?:string; mergeBlocked?:string; plan?:boolean; revision?:string;
};
export type SyncBackup = {
  at:string; title:string; choice:SyncChoice|"auto"; local:BackupData; cloud:BackupData;
};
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

// Long-plan revisions and their daily rows are one ordered transaction chain.
// Ordinary tasks, including repeated occurrences, have independent queues.
function groupKey(op:Operation) {
  return op.plan || op.after.id.startsWith("long:") ? "planner" : "task:"+op.after.id;
}
function sameVersion(a?:Task,b?:Task) {
  return a && b ? sameTask(a,b) : a===b;
}
function continuousChain(chain:Operation[]) {
  return chain.every((op,i)=>{
    if (op.plan) return false;
    const previous = chain[i-1];
    return !previous || (!previous.plan && !!op.before && sameTask(op.before,previous.after));
  });
}

function dependsOnSession(task:Task, tasks:Map<string,Task>, queue:Operation[]) {
  const id = task.totalSessionId;
  return !!id && (tasks.get(id)?.status!=="completed" || queue.some(op=>op.after.id===id));
}

function localProblem(family:string, local:Task, cloud:Task|undefined, data:BackupData, queue:Operation[], others:Task[]) {
  if (!cloud) return "云端已删除或找不到这份作业，不能直接恢复。";
  if (isLong(local)) return "长期作业关联计划进度，不能单独覆盖。";
  if (dependsOnSession(local,new Map(others.map(t=>[t.id,t])),queue)) return "请先核对关联的总计时。";
  if ((cloud.status==="completed" || cloud.status==="expired") && local.status!==cloud.status)
    return "云端已结算，不能直接回退完成或过期状态。";
  if (cloud.totalSessionId!==local.totalSessionId && cloud.totalSessionId)
    return "云端已关联总计时，不能单独改写。";
  if (data.ledger?.some(e=>e.id==="complete:"+family+":"+local.id) && local.status!=="completed")
    return "这份作业已有完成积分，不能直接回退。";
  if (hasTimeOverlap(local,others)) return "本机计时与另一份作业冲突，请先核对时段。";
}

// Rebuild the choice from every outstanding operation for this ID, not the
// first failed transition (often a stale 'start' for an already paused task).
export function syncConflicts(family:string, data:BackupData, queue=pendingWrites(family)):SyncConflict[] {
  const groups = new Map<string,Operation[]>();
  for (const op of queue) {
    const key = groupKey(op);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(op);
  }
  const deleted = new Set(data.deletedTaskIds);
  const active = data.tasks.filter(t=>!deleted.has(t.id));
  return Array.from(groups,([key,ops])=>{
    const first = ops[0], last = ops[ops.length-1];
    const opIds = ops.map(op=>op.id);
    const title = last.after.title;
    if (first.plan || last.plan || ops.some(op=>op.plan) || ops.some(op=>op.after.id!==last.after.id))
      return {key,opIds,title,plan:true,revision:data.planner?.revision,
        localBlocked:"多台设备修改了长期计划，请下载本机副本后核对整个计划。"};
    const local = last.after;
    const cloud = active.find(t=>t.id===local.id);
    const others = active.filter(t=>t.id!==local.id);
    const localBlocked = localProblem(family,local,cloud,data,queue,others);
    const merged = !localBlocked && cloud && !ops.some(op=>op.credit)
      ? manualMergeTask(first.before,local,cloud,others) : undefined;
    const mergeBlocked = localBlocked || (ops.some(op=>op.credit) ? "完成积分需按一份记录结算，不能合并。" : undefined);
    return {key,opIds,title,local,cloud,merged,localBlocked,mergeBlocked};
  });
}

function sameOps(queue:Operation[], key:string, ids:string[]) {
  const current = queue.filter(op=>groupKey(op)===key);
  return current.length===ids.length && current.every((op,i)=>op.id===ids[i]);
}
async function postCredit(family:string, op:Operation) {
  const c = op.credit;
  if (c) await addCloudLedger(family,c.type,c.points,c.reason,c.id,c.createdAt);
}

const stale = "记录刚刚发生变化，已停止处理，请重新核对。";
const noBackup = "无法完成本机备份，未处理冲突。请检查浏览器存储空间。";

// Call under the family lock with a freshly fetched cloud snapshot.
export async function resolveConflict(family:string, item:SyncConflict, choice:SyncChoice, data:BackupData) {
  const queue = pendingWrites(family);
  const current = syncConflicts(family,data,queue).find(c=>c.key===item.key);
  if (!current || !sameOps(queue,item.key,item.opIds) || current.revision!==item.revision
    || !sameVersion(current.cloud,item.cloud) || !sameVersion(current.local,item.local)
    || (choice==="merge" && !sameVersion(current.merged,item.merged))) return stale;
  const target = choice==="merge" ? current.merged : current.local;
  if (choice!=="cloud" && (!target || !current.cloud || current.localBlocked))
    return current.localBlocked || "当前版本无法安全合并，请重新核对。";
  try { await backupBoth(family,item.title,choice,data,queue); }
  catch { return noBackup; }
  if (!sameOps(pendingWrites(family),item.key,item.opIds)) return stale;
  if (choice!=="cloud" && target && current.cloud) {
    if (!sameTask(target,current.cloud) && !await replaceCloudTaskIfUnchanged(family,current.cloud,target)) return stale;
    // If the network drops between the task and its credit, the next replay
    // recognizes the final version and retries the same stable credit ID.
    for (const op of queue) if (item.opIds.includes(op.id)) await postCredit(family,op);
  }
  discardPending(family,item.opIds);
}

// Replay in queue order. Only the failing chain stays blocked. Unrelated
// homework can still upload and earn its own completion points.
export async function flushPending(family:string, cloud:BackupData, deleted:Set<string>) {
  const tasks = new Map(cloud.tasks.filter(t=>!deleted.has(t.id)).map(t=>[t.id,t]));
  const queue = pendingWrites(family);
  const blocked = new Set<string>(), done = new Set<string>();
  const ledger = new Map(cloud.ledger?.map(c=>[c.id,c]));
  let planner = cloud.planner;
  let conflict:Operation|undefined;
  let merged = 0, backupFailed = false;
  function block(op:Operation) {
    blocked.add(groupKey(op));
    conflict ??= op;
  }
  function accept(items:Operation[]) {
    const ids = items.map(op=>op.id);
    discardPending(family,ids);
    for (const id of ids) done.add(id);
    for (const op of items) if (op.credit) ledger.set(op.credit.id,op.credit);
  }
  const stopped = (t:Task)=>deleted.has(t.id) || (!tasks.has(t.id) && t.repeatType!=="none" && deleted.has("stop:"+seriesId(t)));
  for (let i=0; i<queue.length; i++) {
    const op = queue[i];
    const key = groupKey(op);
    if (done.has(op.id) || blocked.has(key)) continue;
    if (op.plan) {
      if (!await savePlanWrite(family,op.plan)) { block(op); continue; }
      for (const item of op.plan.before) tasks.delete(item.id);
      for (const item of op.plan.after) tasks.set(item.id,item);
      planner=op.plan.planner;
      accept([op]);
      continue;
    }
    const {before,after,change} = op;
    const current = tasks.get(after.id);
    if (stopped(after) || (after.totalSessionId && dependsOnSession(after,tasks,pendingWrites(family)))) { block(op); continue; }
    const chain = queue.slice(i).filter(entry=>groupKey(entry)===key);
    const last = chain[chain.length-1];
    const final = !last.plan && !isLong(after) ? last.after : after;
    if (final.totalSessionId && dependsOnSession(final,tasks,pendingWrites(family))) { block(op); continue; }
    const others = [...tasks.values()].filter(t=>t.id!==after.id);
    if (current && !isLong(after) && sameTask(current,final)) {
      for (const edit of chain) await postCredit(family,edit);
      accept(chain);
      continue;
    }
    if (!current || !sameTask(current,after)) {
      if (before && change && current && sameTask(current,before)) {
        // A replayed start must not temporarily run across a different
        // homework session if connectivity drops before its queued pause.
        if (after.status==="running" && final.status!=="running" && hasTimeOverlap(after,others)) {
          if (!continuousChain(chain) || hasTimeOverlap(final,others) || !await replaceCloudTaskIfUnchanged(family,current,final)) {
            block(op); continue;
          }
          for (const edit of chain) await postCredit(family,edit);
          tasks.set(final.id,final);
          accept(chain);
          continue;
        }
        if (hasTimeOverlap(final,others) || !await updateCloudTaskIfUnchanged(family,current,change)) {
          block(op); continue;
        }
      } else if (!before && !current) {
        if (hasTimeOverlap(final,others)) { block(op); continue; }
        const batch = [op];
        const ids = new Set([after.id]);
        while (batch.length<100 && i+1<queue.length) {
          const next = queue[i+1];
          if (next.plan || next.before || next.credit || blocked.has(groupKey(next)) || done.has(next.id)) break;
          const t = next.after;
          if (t.status!=="pending" || t.segments?.length || t.totalSessionId || tasks.has(t.id) || stopped(t) || ids.has(t.id)) break;
          ids.add(t.id);
          batch.push(next);
          i++;
        }
        const inserted = await insertPendingTasks(family,batch.map(entry=>entry.after));
        for (const entry of batch) {
          if (inserted.has(entry.after.id)) tasks.set(entry.after.id,entry.after);
          else block(entry);
        }
        accept(batch.filter(entry=>inserted.has(entry.after.id)));
        continue;
      } else {
        // Merge the terminal state of a continuous edit chain, never a
        // partially replayed 'start' or an edit involving completion points.
        const result = current && continuousChain(chain) && !chain.some(edit=>edit.credit)
          && mergeTask(before,final,current,others);
        if (!current || !result) { block(op); continue; }
        const pending = pendingWrites(family);
        const version = {...cloud,planner,tasks:[...tasks.values()],ledger:[...ledger.values()],deletedTaskIds:[...deleted]};
        try { await backupBoth(family,final.title,"auto",version,pending); }
        catch { backupFailed=true; block(op); continue; }
        if (!sameOps(pendingWrites(family),key,chain.map(edit=>edit.id))
          || (!sameTask(current,result) && !await replaceCloudTaskIfUnchanged(family,current,result))) {
          block(op); continue;
        }
        tasks.set(result.id,result);
        accept(chain);
        merged++;
        continue;
      }
    }
    await postCredit(family,op);
    tasks.set(after.id,after);
    accept([op]);
  }
  return {changed:done.size>0, conflict, merged, backupFailed};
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
async function readStore<T>(family:IDBValidKey):Promise<T|undefined> {
  const db = await localStore();
  return new Promise((resolve,reject)=>{
    const request = db.transaction("families").objectStore("families").get(family);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    db.close();
  });
}
export function cachedFamily(family:string) {
  return readStore<Cache>(family);
}

// An array key keeps the history separate even if a family name contains
// punctuation. A normal refresh or a daily snapshot must never replace it.
export function syncBackups(family:string) {
  return readStore<SyncBackup[]>(["sync",family]).then(records=>records ?? []);
}

async function backupBoth(family:string, title:string, choice:SyncBackup["choice"], data:BackupData, queue:Operation[]) {
  const at = new Date().toISOString();
  const deleted = new Set(data.deletedTaskIds);
  const cloud = safeSnapshot({...data,exportedAt:at,tasks:data.tasks.filter(task=>!deleted.has(task.id))});
  const local = applyPending(cloud,queue);
  const db = await localStore();
  await new Promise<void>((resolve,reject)=>{
    const tx = db.transaction("families","readwrite");
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    const store = tx.objectStore("families");
    const id = ["sync",family];
    const request = store.get(id);
    request.onsuccess=()=>{
      const prior:SyncBackup[] = request.result ?? [];
      store.put([{at,title,choice,cloud,local}, ...prior.slice(0,4)],id);
    };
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
