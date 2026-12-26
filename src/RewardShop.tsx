import { useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, ChevronRight, Clock3, Gift, Heart, Pencil, PiggyBank, Plus, Sparkles, Star, Trash2, X } from "lucide-react";
import { RewardEditor } from "./RewardEditor";
import { RewardIcon } from "./RewardIcon";
import { categoryOf, groupForIcon, rewardGroups } from "./rewardCatalog";
import { redemptionGroups, wishProgress, type RedemptionRow } from "./redemptions";
import { deleteCloudReward, upsertCloudReward } from "./supabase";
import type { PointLedger, Reward } from "./types";
import "./rewardShop.css";

type Props = {
  familyCode: string;
  rewards: Reward[];
  points: number;
  ledger: PointLedger[];
  wishId?: string;
  onWish: (id: string) => Promise<void>;
  onResolve: (row: PointLedger, status: "fulfilled" | "cancelled") => Promise<void>;
  parent: boolean;
  posting: boolean;
  syncFailed: boolean;
  onRedeem: (reward: Reward) => void;
  reload: () => Promise<void>;
  notify: (message: string) => void;
};

type Wish = NonNullable<ReturnType<typeof wishProgress>>;

function WishMeter({ wish }: { wish: Wish }) {
  const { reward, saved, gap, percent } = wish;
  return <span className="wish-meter">
    <span><strong>{reward.title}</strong><b>{gap ? "还差 " + gap + " 分" : "可以兑换啦！"}</b></span>
    <span className="wish-track" role="progressbar" aria-label={reward.title + "的心愿进度"}
      aria-valuenow={percent} aria-valuetext={saved + " / " + reward.pointsCost + " 积分"}>
      <i style={{ width: percent + "%" }} />
    </span>
    <small>{saved} / {reward.pointsCost} 积分 · {percent}%</small>
  </span>;
}

type WishGoalProps = Pick<Props, "rewards" | "points" | "wishId"> & {
  ledger?: PointLedger[]; parent?: boolean; onVisit: () => void;
};

export function WishGoal({ rewards, points, wishId, ledger = [], parent, onVisit }: WishGoalProps) {
  const { pending } = redemptionGroups(ledger);
  const wish = !pending.some(row => row.redemption.rewardId === wishId) && wishProgress(rewards, points, wishId);
  if (!wish && !pending.length && !rewards.some(r => r.enabled)) return null;
  return <button className="wish-home app-panel shadow-soft" onClick={onVisit}>
    {wish ? <RewardIcon name={wish.reward.icon} size={54} /> : <PiggyBank size={34} />}
    <span className="wish-home-copy">
      <span className="wish-label">心愿储蓄罐</span>
      {wish ? <WishMeter wish={wish} /> : !pending.length && <small>去奖励页挑一个心愿吧！</small>}
      {!!pending.length && <span className="wish-reminder"><Clock3 size={16}/>
        {pending.length} 份奖励{parent ? "等你兑现" : "等家长兑现"}
      </span>}
    </span>
    <ChevronRight size={21} />
  </button>;
}

const timestamp = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

function RedemptionItem({ row, busy, parent, onResolve }: Pick<Props, "parent" | "onResolve"> & { row: RedemptionRow; busy: boolean }) {
  const { title, cost, status, icon, resolvedAt } = row.redemption;
  const requestTime = timestamp.format(new Date(row.createdAt));
  const cancelled = status === "cancelled";

  function resolve(next: "fulfilled" | "cancelled") {
    if (!parent || busy || status !== "pending") return;
    const question = next === "fulfilled"
      ? "已将「" + title + "」交给孩子了吗？确认后不会再扣分。"
      : "取消「" + title + "」并原额退回 " + cost + " 积分吗？";
    if (window.confirm(question + "\n兑换时间：" + requestTime)) void onResolve(row, next);
  }

  return <li className="redemption-line">
    <RewardIcon name={icon} size={44}/>
    <div className="redemption-copy">
      <strong>{title}</strong>
      <p>{requestTime} 兑换 · {cost} 积分</p>
    </div>
    {status === "pending" ? parent && <div className="redemption-actions">
      <button className="secondary-button" disabled={busy} onClick={() => resolve("cancelled")}>取消并退分</button>
      <button className="primary-button" disabled={busy} onClick={() => resolve("fulfilled")}><Check size={17}/>确认兑现</button>
    </div> : <div className={"redemption-status" + (cancelled ? " cancelled" : "")}>
      <b>{cancelled ? "已取消 · 已退 " + cost + " 积分" : "已兑现"}</b>
      {resolvedAt && <p>{timestamp.format(new Date(resolvedAt))}</p>}
    </div>}
  </li>;
}

export function RewardShop({ familyCode, rewards, points, parent, posting, syncFailed, onRedeem, reload, notify,
  wishId, onWish, onResolve, ledger }: Props) {
  const [filter, setFilter] = useState("");
  const [affordable, setAffordable] = useState(false);
  const [editor, setEditor] = useState<Reward | null>(null);
  const [removing, setRemoving] = useState(false);
  const newId = useRef("");
  const visible = rewards.filter(item => parent || item.enabled).sort((a, b) =>
    Number(b.enabled) - Number(a.enabled) || a.pointsCost - b.pointsCost);
  const groups = [...new Set(visible.map(categoryOf))];
  const selected = groups.includes(filter) ? filter : "";
  const inGroup = visible.filter(item => !selected || categoryOf(item) === selected);
  const { pending, history } = redemptionGroups(ledger);
  const waiting = new Set(pending.map(row => row.redemption.rewardId));
  const available = inGroup.filter(item => item.enabled && item.pointsCost <= points && !waiting.has(item.id));
  const items = affordable ? available : inGroup;
  const busy = posting || removing || syncFailed;
  const wish = wishProgress(rewards, points, wishId && !waiting.has(wishId) ? wishId : undefined);

  function toggleWish(reward: Reward) {
    if (busy || !reward.enabled) return;
    void onWish(wish?.reward.id === reward.id ? "" : reward.id);
  }

  function create() {
    newId.current = crypto.randomUUID();
    const group = rewardGroups.find(g => g.name === selected);
    setEditor({
      id: "", title: "", description: "", pointsCost: 20, enabled: true,
      icon: group?.icons[0].name ?? "Gift", category: selected || undefined,
    });
  }

  async function save(next: Reward) {
    if (!parent || !editor || syncFailed) throw new Error("请等待同步恢复后重试。");
    if (editor.id && !rewards.some(item => item.id === editor.id)) {
      throw new Error("奖励已删除，请关闭后重试。");
    }
    const item = { ...next, id: editor.id || newId.current };
    try {
      await upsertCloudReward(familyCode, item);
    } catch {
      throw new Error("暂时未能确认保存结果，请检查网络后重试。");
    }
    await reload();
    setFilter(selected ? categoryOf(item) : "");
    setAffordable(false);
    setEditor(null);
    notify(editor.id ? "奖励已更新" : "已添加「" + item.title + "」");
  }

  async function remove(item: Reward) {
    if (!parent || busy || !window.confirm("删除「" + item.title + "」？之前的兑换记录会保留。")) return;
    setRemoving(true);
    try {
      await deleteCloudReward(familyCode, item.id);
      if (inGroup.length === 1) setFilter("");
      await reload();
      notify("奖励已删除");
    } catch {
      notify("未能确认删除结果，请重新同步。");
    } finally {
      setRemoving(false);
    }
  }

  return <section className="reward-shop" aria-label="积分奖励">
    <header className="shop-head">
      <div>
        <h2>积分奖励</h2>
        <p><Star size={19} fill="#ffca4f" stroke="#b66a04"/>可用 <b>{points}</b> 积分</p>
      </div>
      {parent && <button className="primary-button" disabled={busy} onClick={create}>
        <Plus size={20}/>添加奖励
      </button>}
    </header>

    {wish ? <section className="wish-box app-panel" aria-label="心愿储蓄罐">
      <RewardIcon name={wish.reward.icon} size={68}/>
      <div className="wish-info">
        <h3 className="wish-label"><PiggyBank size={18}/>心愿储蓄罐</h3>
        <WishMeter wish={wish}/>
      </div>
      {!wish.gap && <button className="primary-button" onClick={() => onRedeem(wish.reward)} disabled={busy}>兑换心愿</button>}
      <button className="wish-clear" disabled={busy} onClick={() => toggleWish(wish.reward)} aria-label="取消心愿" title="取消心愿">
        <X size={20}/>
      </button>
    </section> : rewards.some(r => r.enabled && !waiting.has(r.id)) && <p className="wish-intro">
      <PiggyBank size={22}/>点奖励上的爱心，放进心愿储蓄罐。许愿不扣积分。
    </p>}

    {(pending.length > 0 || history.length > 0) && <section className="redemptions app-panel" aria-label="奖励兑现">
      {pending.length > 0 && <>
        <h3><Clock3 size={19}/>待兑现 · {pending.length} 份</h3>
        <ul>{pending.map(row => <RedemptionItem key={row.id} row={row} busy={busy} parent={parent} onResolve={onResolve}/>)}</ul>
      </>}
      {history.length > 0 && <details>
        <summary>兑现记录 · {history.length} 份<ChevronDown size={18}/></summary>
        <ul>{history.map(row => <RedemptionItem key={row.id} row={row} busy={busy} parent={parent} onResolve={onResolve}/>)}</ul>
      </details>}
    </section>}

    {visible.length > 0 && <div className="shop-controls">
      <div role="group" aria-label="按奖励分类筛选">
        <button aria-pressed={!selected} onClick={() => setFilter("")}>全部 <small>{visible.length}</small></button>
        {groups.map(name => <button key={name} aria-pressed={selected === name} onClick={() => setFilter(name)}>
          {name}
        </button>)}
      </div>
      <button className="shop-ready" aria-pressed={affordable} onClick={() => setAffordable(!affordable)}>
        {affordable ? <Check size={17}/> : <Sparkles size={17}/>}可兑换 <small>{available.length}</small>
      </button>
    </div>}

    {items.length ? <div className="shop-grid">
      {items.map(item => {
        const category = categoryOf(item);
        const group = rewardGroups.find(g => g.name === category) ?? groupForIcon(item.icon);
        const gap = item.pointsCost - points;
        const wished = wish?.reward.id === item.id;
        const pendingDelivery = waiting.has(item.id);
        const blocked = pendingDelivery ? "待兑现" : !item.enabled ? "暂停兑换" : gap > 0 ? "还差 " + gap + " 分" : "";
        return <article className="shop-card app-panel shadow-soft" key={item.id}
          style={{ "--reward-ink": group.color, "--reward-soft": group.soft } as CSSProperties}>
          <div className="shop-art">
            <span>{category}</span>
            {item.enabled ? !pendingDelivery && <button className="shop-wish" disabled={busy} aria-pressed={wished}
              onClick={() => toggleWish(item)} aria-label={(wished ? "取消心愿：" : "设为心愿：") + item.title}
              title={wished ? "取消心愿" : "设为心愿"}>
              <Heart size={22} fill={wished ? "currentColor" : "none"} />
            </button> : <strong>已停用</strong>}
            <RewardIcon name={item.icon} size={76}/>
          </div>
          <div className="shop-details">
            <h3>{item.title}</h3>
            {item.description && <p>{item.description}</p>}
            <div className="shop-price">
              <span><Star size={18} fill="#ffca4f" stroke="#b66a04"/><b>{item.pointsCost}</b> 分</span>
              <button className="primary-button" disabled={busy || !!blocked}
                aria-label={item.title + "，" + (blocked || item.pointsCost + " 分兑换")}
                onClick={() => onRedeem(item)}>
                {blocked || "兑换"}
              </button>
            </div>
            {parent && <div className="shop-actions">
              <button disabled={busy} aria-label={"修改奖励：" + item.title} onClick={() => setEditor(item)}>
                <Pencil size={16}/>修改
              </button>
              <button disabled={busy} aria-label={"删除奖励：" + item.title} onClick={() => remove(item)}>
                <Trash2 size={17}/>
              </button>
            </div>}
          </div>
        </article>;
      })}
    </div> : <div className="shop-empty app-panel">
      <Gift size={35}/>
      <p>{affordable && visible.length ? "这里暂时没有能兑换的奖励。" :
        parent ? "从「添加奖励」选个模板，或者自己设计一份奖励。" : "和家长一起挑一份想要的奖励吧！"}</p>
      {affordable && visible.length > 0 && <button className="secondary-button" onClick={() => setAffordable(false)}>查看全部价格</button>}
    </div>}

    {parent && editor && <RewardEditor initial={editor} rewards={rewards} onSave={save} onClose={() => setEditor(null)} />}
  </section>;
}
