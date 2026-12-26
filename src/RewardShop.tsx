import { useRef, useState, type CSSProperties } from "react";
import { Check, Gift, Pencil, Plus, Sparkles, Star, Trash2 } from "lucide-react";
import { RewardEditor } from "./RewardEditor";
import { RewardIcon } from "./RewardIcon";
import { categoryOf, groupForIcon, rewardGroups } from "./rewardCatalog";
import { deleteCloudReward, upsertCloudReward } from "./supabase";
import type { Reward } from "./types";
import "./rewardShop.css";

type Props = {
  familyCode: string;
  rewards: Reward[];
  points: number;
  parent: boolean;
  posting: boolean;
  syncFailed: boolean;
  onRedeem: (reward: Reward) => void;
  reload: () => Promise<void>;
  notify: (message: string) => void;
};

export function RewardShop({ familyCode, rewards, points, parent, posting, syncFailed, onRedeem, reload, notify }: Props) {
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
  const available = inGroup.filter(item => item.enabled && item.pointsCost <= points);
  const items = affordable ? available : inGroup;
  const busy = posting || removing || syncFailed;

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
        return <article className="shop-card app-panel shadow-soft" key={item.id}
          style={{ "--reward-ink": group.color, "--reward-soft": group.soft } as CSSProperties}>
          <div className="shop-art">
            <span>{category}</span>
            {!item.enabled && <strong>已停用</strong>}
            <RewardIcon name={item.icon} size={76}/>
          </div>
          <div className="shop-details">
            <h3>{item.title}</h3>
            {item.description && <p>{item.description}</p>}
            <div className="shop-price">
              <span><Star size={18} fill="#ffca4f" stroke="#b66a04"/><b>{item.pointsCost}</b> 分</span>
              <button className="primary-button" disabled={busy || !item.enabled || gap > 0}
                aria-label={item.title + (gap > 0 && item.enabled ? "，还差 " + gap + " 分" : "，" + item.pointsCost + " 分兑换")}
                onClick={() => onRedeem(item)}>
                {!item.enabled ? "暂停兑换" : gap > 0 ? "还差 " + gap + " 分" : "兑换"}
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
