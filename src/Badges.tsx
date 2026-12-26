import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Gift, Medal, Pencil, Pin, Plus, Star, Trash2, X } from "lucide-react";
import { getBadgeRewardPoints, awardCloudBadge, deleteCloudBadge, updateCloudBadgeIfUnchanged, upsertCloudBadge } from "./supabase";
import { Medallion } from "./Medallion";
import { BadgeEditor } from "./BadgeEditor";
import { badgeView, blankBadge, nextChallenge, orderBadges } from "./badgeCatalog";
import type { Badge, PointLedger } from "./types";
import "./badges.css";

type Wall = {
  badges: Badge[];
  stats: Record<string, number>;
  pinned: string;
  ledger: PointLedger[];
  familyCode: string;
};

function dateLabel(value?: string) {
  if (!value || Number.isNaN(Date.parse(value))) return "已收藏";
  return new Date(value).toLocaleDateString("zh-CN") + " 获得";
}

function rewardLabel(badge: Badge, wall: Wall) {
  if (!badge.unlocked) {
    const amount = getBadgeRewardPoints(badge);
    return amount ? "+" + amount + " 积分" : "纯荣誉";
  }
  // Old awards may predate the ledger. Don't promise points that weren't granted.
  const entry = wall.ledger.find(row => row.id === "badge-reward:" + wall.familyCode + ":" + badge.id);
  return entry ? "已获 +" + entry.points + " 积分" : badge.rewardPoints === 0 ? "纯荣誉" : "已获得";
}

function Progress({ badge, stats }: Pick<Wall, "stats"> & { badge: Badge }) {
  const { manual, ratio, counter, tip } = badgeView(badge, stats);
  if (badge.unlocked) return <p className="stamp-date"><Check size={16} />{dateLabel(badge.unlockedAt)}</p>;
  if (manual) return <p className="stamp-date manual">{tip}</p>;
  const percent = Math.floor(100 * ratio);
  return <div className="stamp-progress">
    <div><span>{tip}</span><b>{counter}</b></div>
    <div role="progressbar" aria-label={badge.name + "进度"} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={percent} aria-valuetext={counter}>
      <i style={{ width: percent + "%" }} />
    </div>
  </div>;
}

export function BadgeGoal({wall, student = false, onVisit}: {wall:Wall;student?:boolean;onVisit:()=>void}) {
  const { featured, targets } = orderBadges(wall.badges, wall.stats, wall.pinned);
  if (student && !featured) return null;
  if (student && featured) {
    const view = badgeView(featured,wall.stats);
    return <button className="child-goal app-panel shadow-soft" onClick={onVisit}>
      <Medallion icon={featured.icon} unlocked={featured.unlocked} size={52} />
      <span><strong>{featured.unlocked ? "最近获得" : "我的目标"} · {featured.name}</strong>
        <small>{featured.unlocked ? dateLabel(featured.unlockedAt) : view.manual ? featured.description || view.tip : view.tip}</small>
      </span><ChevronRight size={22} />
    </button>;
  }
  return <section className="home-card badge-goal app-panel shadow-soft">
    <div className="home-heading">
      <h2><Medal size={22} />{targets.length ? "下一枚勋章" : "我的勋章"}</h2>
      <button onClick={onVisit}>全部勋章<ChevronRight size={17} /></button>
    </div>
    {featured ? <div className="goal-content">
      <div className="goal-intro">
        <Medallion icon={featured.icon} unlocked={featured.unlocked} size={68} />
        <div><h3>{featured.name}</h3><p>{rewardLabel(featured,wall)}</p></div>
      </div>
      <Progress badge={featured} stats={wall.stats} />
    </div> : <p className="home-empty">从「全部勋章」添加一个小目标。</p>}
  </section>;
}

type Props = {
  filter: BadgeFilter; setFilter: (filter: BadgeFilter) => void;
  wall: Wall; parent:boolean; startDate?:string; points:number;
  onPin:(id:string)=>void; reload:()=>Promise<void>; onRewards:()=>void;
};
export type BadgeFilter = "all" | "targets" | "earned";
type Confirmation = { kind:"delete" | "award"; badge:Badge };

export function BadgeWall({wall,filter,setFilter,parent,startDate,points,onPin,reload,onRewards}:Props) {
  const { familyCode, badges, stats, pinned } = wall;
  const sorted = orderBadges(badges, stats, pinned);
  const { earned, targets, featured } = sorted;
  const [editor,setEditor] = useState<Badge | null>(null);
  const [confirm,setConfirm] = useState<Confirmation | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const newId = useRef("");
  const filters = [
    {id:"all",label:"全部"}, {id:"targets",label:"进行中"}, {id:"earned",label:"已获得"},
  ] as const;

  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);

  function edit(initial: Badge) {
    newId.current = crypto.randomUUID();
    setEditor(initial);
  }

  async function save(next:Badge) {
    if (!parent || !editor || lock.current) return;
    lock.current = true;
    try {
      if (editor.id) {
        if (!await updateCloudBadgeIfUnchanged(familyCode,editor,next)) {
          await reload();
          throw new Error("这枚勋章已有变化，请关闭后重新选择。");
        }
      } else {
        await upsertCloudBadge(familyCode,{...next,id:newId.current});
      }
      await reload();
      setFilter("all");
      setEditor(null);
    } finally {
      lock.current = false;
    }
  }

  async function commit() {
    if (!confirm || !parent || lock.current) return;
    setBusy(true);
    lock.current = true;
    const {kind,badge} = confirm;
    try {
      const ok = kind === "delete" ? await deleteCloudBadge(familyCode,badge.id,badge) : await awardCloudBadge(familyCode,badge);
      await reload();
      if (!ok) {
        setError("这枚勋章已有变化，请取消后查看最新记录。");
        return;
      }
      if (badge.id === pinned) onPin("");
      setFilter("all");
      setConfirm(null);
    } catch {
      setError("暂时无法确认结果，请检查网络和最新勋章记录。");
      await reload();
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  const toShow = sorted[filter];
  const earnedCount = earned.length;
  const progress = badges.length ? earnedCount / badges.length : 0;
  return <div className="badge-wall">
    <header className="wall-heading">
      <h2>我的勋章</h2>
      <div>
        <button className="wallet-link" onClick={onRewards}><Gift size={19}/>{points} 积分<ChevronRight size={17}/></button>
        {parent && <button className="primary-button" onClick={()=>edit(blankBadge)}><Plus size={19}/>新建勋章</button>}
      </div>
    </header>
    <section className="badge-shelf">
      <div className="shelf-count">
        <p>已收集</p>
        <strong>{earnedCount}<small> / {badges.length} 枚</small></strong>
        <div className="shelf-track"><i style={{width:progress*100+"%"}}/></div>
      </div>
      {featured ? <div className="shelf-next">
        <Medallion icon={featured.icon} unlocked={featured.unlocked} size={102}/>
        <div>
          <p>{targets.length ? featured.id === pinned ? "我的目标" : "下一枚勋章" : "全部集齐啦"}</p>
          <h3>{featured.name}</h3>
          <span>{featured.unlocked ? dateLabel(featured.unlockedAt) : featured.conditionType==="manual"
            ? featured.description || "等待家长颁发" : badgeView(featured,stats).tip}</span>
        </div>
      </div> : <p>{parent ? "新建一枚勋章，给孩子一个小目标。" : "请家长一起设置第一枚勋章吧。"}</p>}
    </section>
    <div className="wall-controls">
      <div role="group" aria-label="筛选勋章">{filters.map(item=><button key={item.id}
        aria-pressed={filter === item.id} onClick={()=>setFilter(item.id)}>
        {item.label}<span>{sorted[item.id].length}</span></button>)}</div>
      {parent && startDate && <span>统计起点 {startDate}</span>}
    </div>
    <div className="stamp-grid">
      {toShow.map(badge=>{
        const view = badgeView(badge,stats);
        const selected = !badge.unlocked && badge.id === pinned;
        const next = parent && nextChallenge(badge,stats,badges);
        const ask = (kind: Confirmation["kind"])=>{setError("");setConfirm({kind,badge});};
        return <article key={badge.id} className={"stamp app-panel shadow-soft" + (badge.unlocked ? " earned" : selected ? " pinned" : "")}>
          <div className="stamp-top">
            <span className="stamp-reward"><Star size={15} fill="currentColor" />{rewardLabel(badge,wall)}</span>
            {!badge.unlocked && !badge.awardingAt && <button className="stamp-pin" aria-pressed={selected}
              aria-label={(selected?"取消目标：":"设为目标：")+badge.name} title={selected?"取消目标":"设为目标"}
              onClick={()=>onPin(selected ? "" : badge.id)}><Pin size={15} fill={selected ? "currentColor" : "none"}/>{selected?"我的目标":"设为目标"}</button>}
            {badge.unlocked && <span className="stamp-check"><Check size={16}/>已收藏</span>}
          </div>
          <Medallion icon={badge.icon} unlocked={badge.unlocked} size={95}/>
          <h3>{badge.name}</h3>
          <p className="stamp-goal">{view.goal}</p>
          {badge.description && <p className="stamp-description">{badge.description}</p>}
          <div className="stamp-bottom"><Progress badge={badge} stats={stats}/></div>
          {parent && !badge.awardingAt && !badge.unlocked && <div className="stamp-actions">
            {view.manual && <button className="primary-button" onClick={()=>ask("award")}><Medal size={17}/>颁发</button>}
            <button className="secondary-button" onClick={()=>edit(badge)}><Pencil size={16}/>修改</button>
            <button className="icon-button" aria-label={"删除勋章："+badge.name} onClick={()=>ask("delete")}><Trash2 size={17}/></button>
          </div>}
          {next && <button className="next-challenge" onClick={()=>edit(next)}>设置下一阶<ChevronRight size={18}/></button>}
        </article>;
      })}
    </div>
    {!toShow.length && <p className="wall-empty">{filter === "earned" ? "第一枚勋章，等你来点亮！" : badges.length ? "全都集齐啦！" : "还没有勋章。"}</p>}
    {parent && <p className="wall-hint">只记总时间？试试「累计学习天数」或「一周内学习天数」。同一天只算一次，补记也算。</p>}
    <dialog className="wall-confirm" ref={dialog} aria-labelledby="confirm-title"
      onCancel={event=>{ if (busy) event.preventDefault(); else setConfirm(null); }}>
      {confirm && <>
        <Medallion icon={confirm.badge.icon} unlocked={confirm.kind==="award"} size={92} />
        <h3 id="confirm-title">{confirm.kind==="award" ? "颁发" : "删除"}「{confirm.badge.name}」？</h3>
        <p>{confirm.kind==="delete" ? "删除后，这个目标将从勋章墙移除。" :
          (confirm.badge.rewardPoints === 0 ? "这枚勋章只作鼓励，不增加积分。" : "同时奖励 " + getBadgeRewardPoints(confirm.badge) + " 积分。") + "颁发后不能修改或重复颁发。"}</p>
        {error && <p role="alert">{error}</p>}
        <div>
          <button className="secondary-button" disabled={busy} onClick={()=>setConfirm(null)}>取消</button>
          <button className="primary-button" disabled={busy || !!error} onClick={commit}>
            {busy ? "正在处理…" : confirm.kind==="award" ? "确认颁发" : "确认删除"}</button>
        </div>
      </>}
    </dialog>
    {editor && <BadgeEditor initial={editor} badges={badges} stats={stats} onSave={save} onClose={()=>setEditor(null)}/>}
  </div>;
}

export function BadgeCelebration({wall,hidden,onVisit}:{wall:Wall;hidden:boolean;onVisit:()=>void}) {
  const seen = useRef<Set<string> | null>(null);
  const [recent,setRecent] = useState<string[]>([]);
  useEffect(()=>{
    const earned = wall.badges.filter(b=>b.unlocked).map(b=>b.id);
    if (seen.current) {
      const previousIds = seen.current;
      const fresh = earned.filter(id=>!previousIds.has(id));
      if (fresh.length) setRecent(previous=>[...fresh,...previous]);
    }
    seen.current = new Set(earned);
  },[wall.badges]);
  useEffect(()=>{
    if (hidden || !recent.length) return;
    const timer = window.setTimeout(()=>setRecent([]),6000);
    return ()=>window.clearTimeout(timer);
  },[hidden,recent]);
  const badge = wall.badges.find(b=>b.id===recent[0] && b.unlocked);
  if (!badge || hidden) return null;
  return <div role="status" className="wall-celebration shadow-soft">
    <Medallion icon={badge.icon} unlocked size={58}/>
    <div><strong>{recent.length===1 ? "获得了「"+badge.name+"」" : "获得了 "+recent.length+" 枚新勋章！"}</strong>
      {recent.length===1 && <small>{rewardLabel(badge,wall)}</small>}</div>
    <button onClick={()=>{ setRecent([]); onVisit(); }}>去看看</button>
    <button aria-label="关闭获奖提示" onClick={()=>setRecent([])}><X size={18}/></button>
  </div>;
}
