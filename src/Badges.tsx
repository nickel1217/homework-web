import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Gift, Medal, Pencil, Pin, Plus, Star, Trash2, X } from "lucide-react";
import { badgeCollection, showcaseBadges } from "./badgeCollection";
import { badgeCategories, badgeCategory, periodLabels, periodStart } from "./badgeRules";
import { getBadgeRewardPoints, pauseCloudBadge, showcaseCloudBadge, awardCloudBadge, deleteCloudBadge, updateCloudBadgeIfUnchanged, upsertCloudBadge } from "./supabase";
import { Medallion } from "./Medallion";
import { BadgeEditor } from "./BadgeEditor";
import { badgeView, blankBadge, nextChallenge } from "./badgeCatalog";
import type { Badge, PointLedger } from "./types";
import "./badges.css";

type Wall = {
  badges: Badge[];
  stats: Record<string, number>;
  getValue: (b:Badge)=>number;
  today:string;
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

function Showcase({items, onVisit}:{items:Badge[]; onVisit:()=>void}) {
  if (!items.length) return null;
  return <button className="prize-display" onClick={onVisit} aria-label="查看我的勋章展示柜">
    <strong>我的展示柜</strong>
    {items.map(b=><span key={b.id}>
      <Medallion icon={b.icon} level={b.level} unlocked size={46}/>{b.name}
    </span>)}
    <ChevronRight size={20}/>
  </button>;
}

export function BadgeGoal({wall, student = false, onVisit}: {wall:Wall;student?:boolean;onVisit:()=>void}) {
  const { featured, mysteryCount } = badgeCollection(wall.badges, wall.stats, wall.today, wall.pinned, !student);
  const favorites = showcaseBadges(wall.badges);
  if (student) {
    if (!featured && !mysteryCount) return null;
    const view = featured && badgeView(featured,wall.stats);
    return <section className="child-prizes app-panel shadow-soft">
      <button className="child-goal" onClick={onVisit}>
        <Medallion icon={featured?.icon ?? "Mystery"} level={featured?.level} unlocked={!!featured?.unlocked} size={52} />
        {featured && view ? <span><strong>{featured.unlocked ? "最近获得" : "我的目标"} · {featured.name}</strong>
          <small>{featured.unlocked ? dateLabel(featured.unlockedAt) :
            (featured.period ? periodLabels[featured.period]+" · " : "") + (view.manual ? featured.description || view.tip : view.tip)}</small>
        </span> : <span><strong>神秘勋章</strong><small>解锁后就能揭晓啦！</small></span>}
        <ChevronRight size={22} />
      </button>
      <Showcase items={favorites} onVisit={onVisit}/>
    </section>;
  }
  return <section className="home-card badge-goal app-panel shadow-soft">
    <div className="home-heading">
      <h2><Medal size={22} />{featured && !featured.unlocked ? "下一枚勋章" : "我的勋章"}</h2>
      <button onClick={onVisit}>全部勋章<ChevronRight size={17} /></button>
    </div>
    {featured ? <div className="goal-content">
      <div className="goal-intro">
        <Medallion icon={featured.icon} level={featured.level} unlocked={featured.unlocked} size={68} />
        <div><h3>{featured.name}</h3><p>{rewardLabel(featured,wall)}</p></div>
      </div>
      <Progress badge={featured} stats={wall.stats} />
    </div> : <p className="home-empty">{mysteryCount ? "神秘勋章等待解锁。" : "从「全部勋章」添加一个小目标。"}</p>}
    <Showcase items={favorites} onVisit={onVisit}/>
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
  const sorted = badgeCollection(badges,stats,wall.today,pinned,parent);
  const { rules, history, earned, featured, mysteryCount } = sorted;
  const favorites = showcaseBadges(badges);
  const [category,setCategory] = useState("全部分类");
  const [feedback,setFeedback] = useState("");
  const [expanded,setExpanded] = useState("");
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
      setCategory("全部分类");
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

  async function change(badge:Badge, action:"display"|"pause") {
    if (lock.current || (action === "pause" && !parent)) return;
    if (action === "display" && !badge.showcaseAt && favorites.length >= 3) {
      setFeedback("展示柜已满。先取下一枚喜欢的勋章，就能换上新的一枚。");
      return;
    }
    setBusy(true);
    lock.current = true;
    setFeedback("");
    try {
      const ok = action === "display"
        ? await showcaseCloudBadge(familyCode,badge,!badge.showcaseAt)
        : await pauseCloudBadge(familyCode,badge,!badge.paused);
      await reload();
      if (!ok) setFeedback("这枚勋章有变化，请看一下最新记录。");
      else if (action === "display") setFeedback(badge.showcaseAt ? "已从主页取下，勋章还在这里。" : "已放进主页展示柜。");
    } catch {
      setFeedback("暂时没能保存，请检查网络后重试。");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  function displayButton(badge:Badge) {
    const selected = !!badge.showcaseAt;
    const full = favorites.length >= 3 && !selected;
    return <button className="stamp-display" aria-pressed={selected} disabled={busy || full}
      aria-label={(selected ? "从展示柜取下：" : "放进展示柜：") + badge.name}
      onClick={()=>change(badge,"display")}>
      <Star fill={selected?"currentColor":"none"} size={16}/>{selected ? "取下" : full ? "展示柜已满" : "放进展示柜"}
    </button>;
  }

  const toShow = sorted[filter].filter(b=>category==="全部分类" || badgeCategory(b)===category);
  const earnedCount = earned.length;
  const progress = sorted.total ? earnedCount / sorted.total : 0;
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
        <strong>{earnedCount}<small> / {sorted.total} 种</small></strong>
        <div className="shelf-track"><i style={{width:progress*100+"%"}}/></div>
      </div>
      {featured ? <div className="shelf-next">
        <Medallion icon={featured.icon} level={featured.level} unlocked={featured.unlocked} size={102}/>
        <div>
          <p>{featured.unlocked ? "最近获得" : featured.id === pinned ? "我的目标" : "下一枚勋章"}</p>
          <h3>{featured.name}</h3>
          <span>{featured.unlocked ? dateLabel(featured.unlockedAt) : featured.conditionType==="manual"
            ? featured.description || "等待家长颁发" : badgeView(featured,stats).tip}</span>
        </div>
      </div> : <p>{mysteryCount ? "还有神秘勋章等你发现！" : parent ? "新建一枚勋章，给孩子一个小目标。" : "请家长一起设置第一枚勋章吧。"}</p>}
    </section>
    {earnedCount > 0 && <section className="wall-display app-panel">
      <div><h3>主页展示柜 <small>{favorites.length} / 3</small></h3>
        <p>{favorites.length === 3 ? "取下一枚就能换新。" : "从已获得的勋章里，挑出最喜欢的三枚。"}</p></div>
      <div className="display-slots">
        {[0,1,2].map(i=>{
          const b = favorites[i];
          return b ? <button key={b.id} disabled={busy} onClick={()=>change(b,"display")} aria-label={"取下展示勋章："+b.name}>
            <Medallion icon={b.icon} level={b.level} size={52} unlocked/><span>{b.name}</span><X size={16}/>
          </button> : <button key={i} className="empty-slot" aria-label="选择展示勋章"
            onClick={()=>{setCategory("全部分类");setFilter("earned");document.querySelector(".wall-controls")?.scrollIntoView({block:"start"});}}>
            <Plus size={20}/>挑选</button>;
        })}
      </div>
    </section>}
    {feedback && <p className="wall-feedback" role="status">{feedback}<button onClick={()=>setFeedback("")} aria-label="关闭提示"><X size={18}/></button></p>}
    <div className="wall-controls">
      <div role="group" aria-label="筛选勋章">{filters.map(item=><button key={item.id}
        aria-pressed={filter === item.id} onClick={()=>setFilter(item.id)}>
        {item.label}<span>{sorted[item.id].length}</span></button>)}</div>
      {parent && startDate && <span>统计起点 {startDate}</span>}
    </div>
    <div className="wall-categories" role="group" aria-label="勋章分类">
      {["全部分类",...badgeCategories].map(c=><button key={c} aria-pressed={c===category}
        onClick={()=>setCategory(c)}>{c}</button>)}
    </div>
    <div className="stamp-grid">
      {toShow.map(badge=>{
        const sourceId = badge.seriesId ?? badge.id;
        const source = rules.find(b=>b.id === sourceId) ?? badge;
        const list = history.get(sourceId) ?? [];
        const mystery = !parent && !badge.unlocked && badgeCategory(badge)==="隐藏成就";
        if (mystery) return <article className="stamp mystery app-panel shadow-soft" key={badge.id}>
          <Medallion icon="Mystery" unlocked={false} size={100}/>
          <h3>神秘勋章</h3><p className="stamp-description">等你解锁，再揭晓惊喜！</p>
        </article>;
        const view = badgeView(badge,stats);
        const selected = !badge.unlocked && badge.id === pinned;
        const next = parent && nextChallenge(badge,stats,rules);
        const ask = (kind: Confirmation["kind"])=>{setError("");setConfirm({kind,badge:source});};
        const canManage = parent && !source.awardingAt && !source.unlocked;
        const recurring = source.period || source.levels;
        const finished = source.levels && list.length >= source.levels.length;
        const inPeriod = source.period && source.lastAward === periodStart(source.period,wall.today);
        return <article key={badge.id} className={"stamp app-panel shadow-soft" + (badge.unlocked ? " earned" : selected ? " pinned" : "")}>
          <div className="stamp-top">
            <span className="stamp-reward"><Star size={15} fill="currentColor" />{rewardLabel(badge,wall)}</span>
            {!badge.unlocked && !badge.awardingAt && !badge.paused && badgeCategory(badge)!=="隐藏成就" &&
              <button className="stamp-pin" aria-pressed={selected}
              aria-label={(selected?"取消目标：":"设为目标：")+badge.name} title={selected?"取消目标":"设为目标"}
              onClick={()=>onPin(selected ? "" : badge.id)}><Pin size={15} fill={selected ? "currentColor" : "none"}/>{selected?"我的目标":"设为目标"}</button>}
            {badge.unlocked && displayButton(badge)}
          </div>
          <Medallion icon={badge.icon} level={badge.level} unlocked={badge.unlocked} size={95}/>
          <h3>{badge.name}</h3>
          <p className="stamp-kind">{badgeCategory(badge)}{source.levels && (" · 第 "+badge.level+" / "+source.levels.length+" 级")}
            {source.paused ? " · 已暂停" : inPeriod ? " · 本期已达成" : finished ? " · 全部达成" : ""}</p>
          <p className="stamp-goal">{view.goal}</p>
          {badge.description && <p className="stamp-description">{badge.description}</p>}
          <div className="stamp-bottom"><Progress badge={badge} stats={stats}/></div>
          {recurring && (list.length > 0 || source.levels) && <div className="stamp-history">
            <button aria-expanded={expanded===sourceId} onClick={()=>setExpanded(expanded===sourceId?"":sourceId)}>
              {source.levels && (parent || badgeCategory(source)!=="隐藏成就") ? "升级路线" : "获奖记录"} · 已获 {list.length} 次<ChevronRight size={16}/>
            </button>
            {expanded===sourceId && <div>
              {(parent || badgeCategory(source)!=="隐藏成就") && source.levels?.map((step,i)=><div key={step.target} className="step-row">
                <Medallion icon={source.icon} size={35} level={i+1} unlocked={list.some(b=>b.level===i+1)}/>
                <span>{step.name}<small>目标 {step.target} · {step.points} 分</small></span>
                {list.some(b=>b.level===i+1) && <Check size={17}/>}
              </div>)}
              {list.map(b=><div key={b.id} className="step-row">
                <span>{b.level ? source.levels?.[b.level-1]?.name : b.periodStart}<small>{dateLabel(b.unlockedAt)} · {rewardLabel(b,wall)}</small></span>
                {displayButton(b)}
              </div>)}
            </div>}
          </div>}
          {canManage && <div className="stamp-actions">
            {view.manual && !source.paused && !inPeriod && <button className="primary-button" onClick={()=>ask("award")}><Medal size={17}/>颁发</button>}
            {!source.lastAward && <>
              <button className="secondary-button" onClick={()=>edit(source)}><Pencil size={16}/>修改</button>
              <button className="icon-button" aria-label={"删除勋章："+source.name} onClick={()=>ask("delete")}><Trash2 size={17}/></button>
            </>}
            {source.lastAward && !finished && <button className="secondary-button" disabled={busy} onClick={()=>change(source,"pause")}>
              {source.paused ? "继续挑战" : "暂停挑战"}</button>}
          </div>}
          {next && <button className="next-challenge" onClick={()=>edit(next)}>设置下一阶<ChevronRight size={18}/></button>}
        </article>;
      })}
    </div>
    {!toShow.length && <p className="wall-empty">{category!=="全部分类" ? "这里暂时没有符合条件的勋章。" : filter === "earned" ? "第一枚勋章，等你来点亮！" : badges.length ? "全都集齐啦！" : "还没有勋章。"}</p>}
    {parent && <p className="wall-hint">只记总时间？试试「累计学习天数」或「一周内学习天数」。同一天只算一次，补记也算。</p>}
    <dialog className="wall-confirm" ref={dialog} aria-labelledby="confirm-title"
      onCancel={event=>{ if (busy) event.preventDefault(); else setConfirm(null); }}>
      {confirm && <>
        <Medallion icon={confirm.badge.icon} unlocked={confirm.kind==="award"} size={92} />
        <h3 id="confirm-title">{confirm.kind==="award" ? "颁发" : "删除"}「{confirm.badge.name}」？</h3>
        <p>{confirm.kind==="delete" ? "删除后，这个目标将从勋章墙移除。" :
          (confirm.badge.rewardPoints === 0 ? "这枚勋章只作鼓励，不增加积分。" : "同时奖励 " + getBadgeRewardPoints(confirm.badge) + " 积分。") + (confirm.badge.period ? "本期只能颁发一次。" : "颁发后不能修改或重复颁发。")}</p>
        {error && <p role="alert">{error}</p>}
        <div>
          <button className="secondary-button" disabled={busy} onClick={()=>setConfirm(null)}>取消</button>
          <button className="primary-button" disabled={busy || !!error} onClick={commit}>
            {busy ? "正在处理…" : confirm.kind==="award" ? "确认颁发" : "确认删除"}</button>
        </div>
      </>}
    </dialog>
    {editor && <BadgeEditor initial={editor} badges={rules} getValue={wall.getValue} onSave={save} onClose={()=>setEditor(null)}/>}
  </div>;
}

export function BadgeCelebration({wall,hidden,onVisit}:{wall:Wall;hidden:boolean;onVisit:()=>void}) {
  const seen = useRef<Set<string> | null>(null);
  const [recent,setRecent] = useState<string[]>([]);
  useEffect(()=>{
    const earned = wall.badges.filter(b=>b.unlocked).sort((a,b)=>(b.level??0)-(a.level??0)).map(b=>b.id);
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
    <Medallion icon={badge.icon} level={badge.level} unlocked size={58}/>
    <div><strong>{recent.length===1 ? "获得了「"+badge.name+"」" : "获得了 "+recent.length+" 枚新勋章！"}</strong>
      {recent.length===1 && <small>{rewardLabel(badge,wall)}</small>}</div>
    <button onClick={()=>{ setRecent([]); onVisit(); }}>去看看</button>
    <button aria-label="关闭获奖提示" onClick={()=>setRecent([])}><X size={18}/></button>
  </div>;
}
