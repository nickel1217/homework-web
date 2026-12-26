import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, Check, Loader2, Plus, Search, X } from "lucide-react";
import { badgeConditions, badgeIcons, badgeTemplates, blankBadge } from "./badgeCatalog";
import { allowedPeriods, badgeCategories, badgeCategory, getBadgeRewardPoints, maxBadgeTarget, periodLabels, validBadge } from "./badgeRules";
import { Medallion } from "./Medallion";
import type { Badge, BadgeCategory, BadgeLevel, BadgePeriod } from "./types";
import "./badgeEditor.css";

type Props = {
  initial: Badge;
  badges: Badge[];
  getValue: (badge: Badge) => number;
  onSave: (badge: Badge) => Promise<void>;
  onClose: () => void;
};

function normalizedName(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function integer(value: string, min: number, max: number) {
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;
}

const groups = ["全部", ...badgeCategories, "自动升级", "周期挑战"];
const periodHints = { daily: "每天零点", weekly: "每周一零点", monthly: "每月 1 日零点" };

function TemplatePicker({ onChoose }: { onChoose: (template: Badge) => void }) {
  const [filter, setFilter] = useState("全部");
  const [query, setQuery] = useState("");
  const matches = badgeTemplates.filter(b => {
    if (filter === "自动升级" ? !b.levels : filter === "周期挑战" ? !b.period
      : filter !== "全部" && filter !== badgeCategory(b)) return false;
    const rule = badgeConditions.find(c => c.value === b.conditionType);
    return normalizedName([b.name, b.description, badgeCategory(b), rule?.label,
      b.period && (periodLabels[b.period] + " 周期挑战"), b.levels && "自动升级",
      b.levels?.map(l => l.name).join(" ")].join(" ")).includes(normalizedName(query));
  });
  return <section className="be-picker">
    <div className="be-search">
      <Search size={20}/>
      <input type="search" className="input" placeholder="搜索勋章、学科或达成条件" aria-label="搜索模板"
        value={query} onChange={event => setQuery(event.target.value)}/>
    </div>
    <div role="group" aria-label="筛选勋章模板" className="be-groups">
      {groups.map(label => <button type="button" key={label} aria-pressed={filter === label}
        onClick={() => setFilter(label)}>{label}</button>)}
    </div>
    <div className="be-templates" key={filter + query}>
      {matches.map(b => {
        const rule = badgeConditions.find(c => c.value === b.conditionType);
        const tag = b.levels ? "自动升级 · " + b.levels.length + " 级"
          : b.period ? periodLabels[b.period] + "挑战"
          : b.conditionType === "manual" ? "家长颁发" : "自动解锁";
        const summary = b.levels ? b.levels.map(l => l.name).join(" → ")
          : b.conditionType === "manual" || b.conditionType === "allBasic" ? b.description
          : rule?.label + " " + b.conditionValue + " " + rule?.unit;
        const amount = getBadgeRewardPoints(b);
        return <button type="button" key={b.name} aria-label={b.name} title={summary} onClick={() => onChoose(b)}>
          <Medallion icon={b.icon} unlocked size={48}/>
          <span><strong>{b.name}</strong><small>{tag}{!b.levels && (amount ? " · +" + amount + " 分" : " · 纯荣誉")}</small>
            <span>{summary}</span></span>
        </button>;
      })}
      {!matches.length && <p role="status">没有找到模板。试试其他关键词，或自定义一枚勋章。</p>}
    </div>
  </section>;
}

type LevelInput = { name: string; target: string; points: string };
function levelInput({name, target, points}: BadgeLevel): LevelInput {
  return { name, target: String(target), points: String(points) };
}

const defaultNames = ["萌芽", "青铜", "白银", "黄金", "钻石", "王者", "传奇"];
function addLevel(rows: LevelInput[], max: number, type: string): LevelInput[] {
  const previous = Number(rows[rows.length - 1].target) || 0;
  const target = Math.min(max, previous < 3 ? previous + 1 : previous * 2);
  const name = defaultNames.find(title => !rows.some(row => row.name.trim() === title))!;
  const points = getBadgeRewardPoints({ conditionType: type, conditionValue: target });
  return [...rows, levelInput({ name, target, points })];
}

function sameRule(a: Badge, b: Badge) {
  return a.conditionType !== "manual" && a.conditionType === b.conditionType
    && a.period === b.period && a.conditionValue === b.conditionValue
    && (badgeCategory(a) === "隐藏成就") === (badgeCategory(b) === "隐藏成就")
    && (a.conditionType !== "earlyStarts" || (a.earlyTime ?? "18:00") === b.earlyTime)
    && (a.conditionType !== "stableScores" || (a.scoreThreshold ?? 85) === b.scoreThreshold)
    && a.levels?.map(l => l.target).join() === b.levels?.map(l => l.target).join();
}

export function BadgeEditor({ initial, badges, getValue, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const iconButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const editing = !!initial.id;
  const creating = !editing && !initial.name.trim();
  const [showTemplates, setShowTemplates] = useState(creating);
  const [showIcons, setShowIcons] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [target, setTarget] = useState(String(initial.conditionValue));
  const [custom, setCustom] = useState(initial.rewardPoints !== undefined);
  const [customPoints, setCustomPoints] = useState(initial.rewardPoints?.toString());
  const [threshold, setThreshold] = useState(String(initial.scoreThreshold ?? 85));
  const [levels, setLevels] = useState(initial.levels?.map(levelInput));
  const savedLevels = useRef<LevelInput[]>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const {conditionType: type, period} = draft;
  const category = badgeCategory(draft);
  const manual = type === "manual";
  const fixed = manual || type === "allBasic";
  const periods = allowedPeriods(type);
  const max = maxBadgeTarget(type, period);
  const condition = badgeConditions.find(x => x.value === type);
  const goal = fixed ? 1 : Number(levels?.[0].target ?? target);
  const goalOK = fixed || integer(levels?.[0].target ?? target, 1, max);
  const recommended = getBadgeRewardPoints({ conditionType: type, conditionValue: goalOK ? goal : 1 });
  const points = customPoints ?? String(recommended);
  const name = draft.name.trim();
  const next: Badge = {
    ...draft, name, category, description: draft.description.trim(), conditionValue: goal,
    earlyTime: type === "earlyStarts" ? draft.earlyTime ?? "18:00" : undefined,
    scoreThreshold: type === "stableScores" ? Number(threshold) : undefined,
    rewardPoints: levels ? Number(levels[0].points) : custom ? Number(points) : undefined,
    levels: levels?.map(l => ({ name: l.name.trim(), target: Number(l.target), points: Number(l.points) })),
  };
  const others = badges.filter(b => b.id !== initial.id);
  const duplicateName = !!name && others.some(b => normalizedName(b.name) === normalizedName(name));
  const duplicateRule = others.find(b => sameRule(b, next));
  const invalid = editing && !badges.some(b => b.id === initial.id && !b.unlocked && !b.awardingAt && !b.lastAward);
  const targetHint = max < 2147483647 ? "目标需为 1 到 " + max + " 的整数。" : "目标需为有效的正整数。";
  const problem = invalid ? "这枚勋章已解锁、正在颁发或已删除，不能再修改。"
    : duplicateName ? "已有同名勋章，请换个名字。"
    : !condition ? "请选择达成条件。"
    : type === "earlyStarts" && !next.earlyTime ? "请填写约定开始时间。"
    : type === "stableScores" && !integer(threshold, 1, 100) ? "达标分数请填 1 到 100 的整数。"
    : !goalOK || levels?.some(l => !integer(l.target, 1, max)) ? targetHint
    : levels?.some(l => !l.name.trim() || Array.from(l.name.trim()).length > 12) ? "每级名称需为 1 到 12 个字。"
    : levels && new Set(levels.map(l => normalizedName(l.name))).size < levels.length ? "每级请使用不同的名称。"
    : levels?.some((l, i) => i > 0 && Number(l.target) <= Number(levels[i - 1].target)) ? "每一级目标都要比上一级高。"
    : levels?.some(l => !integer(l.points, 0, 999)) ? "每级积分请填 0 到 999 的整数。"
    : !levels && custom && !integer(points, 0, 999) ? "请填写 0 到 999 的整数，0 表示只发勋章。"
    : duplicateRule ? "「" + duplicateRule.name + "」已有相同目标，请换个条件或数值。"
    : !validBadge(next) ? "请检查勋章的目标、等级和周期。" : "";

  function preview() {
    const reached = Math.max(0, getValue(next));
    const scope = period ? { daily: "今日", weekly: "本周", monthly: "本月" }[period] : "当前";
    const matched = !manual && reached >= goal;
    const steps = next.levels?.filter(l => l.target <= reached);
    const reward = steps?.length ? steps.reduce((sum, l) => sum + l.points, 0) : getBadgeRewardPoints(next);
    const progress = manual ? "家长颁发" : scope + " " + reached + (matched ? "" : " / " + goal) + " " + condition?.unit;
    const action = matched ? steps ? "保存后立即解锁 " + steps.length + " 级" : "保存后立即解锁"
      : steps ? "首级" : period ? periodLabels[period] + "奖励" : "";
    return progress + (action ? " · " + action : "") + (reward ? " +" + reward + " 积分" : " · 纯荣誉");
  }

  function applyTemplate(template: Badge) {
    savedLevels.current = undefined;
    setDraft(template);
    setTarget(String(template.conditionValue));
    setCustom(template.rewardPoints !== undefined);
    setCustomPoints(template.rewardPoints?.toString());
    setThreshold(String(template.scoreThreshold ?? 85));
    setLevels(template.levels?.map(levelInput));
    setShowTemplates(false);
    setShowIcons(false);
    setError("");
  }

  function changePeriod(period?: BadgePeriod) {
    if (levels) {
      savedLevels.current = levels;
      setTarget(levels[0].target);
      setCustom(true);
      setCustomPoints(levels[0].points);
      setLevels(undefined);
    }
    const limit = maxBadgeTarget(type, period);
    if (goal > limit) setTarget(String(limit));
    setDraft({ ...draft, period });
  }

  function startLevels() {
    if (levels) return;
    const cap = maxBadgeTarget(type);
    const first = goalOK && goal < cap ? goal : 1;
    const row = { name: defaultNames[0], target: String(first), points: custom ? points : String(recommended) };
    setDraft({ ...draft, period: undefined });
    setLevels(savedLevels.current ?? addLevel([row], cap, type));
  }

  function changeCondition(type: string) {
    savedLevels.current = undefined;
    const fixed = type === "manual" || type === "allBasic";
    if (fixed) setLevels(undefined);
    const nextPeriod = period && allowedPeriods(type).includes(period) ? period : undefined;
    const limit = maxBadgeTarget(type, nextPeriod);
    if (!fixed && Number(target) > limit) setTarget(String(limit));
    setDraft({ ...draft, conditionType: type, period: nextPeriod,
      category: type === "allBasic" ? "隐藏成就" : draft.category });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting || showTemplates || problem) return;
    if (!name) {
      setError("请填写勋章名称。");
      nameInput.current?.focus();
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSave(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "没能保存勋章，请检查网络后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog ref={dialog} className="badge-editor" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!submitting) onClose(); }}>
      <form onSubmit={submit} noValidate onChange={() => setError("")}>
        <header>
          {creating && !showTemplates && <button type="button" className="be-back" disabled={submitting}
            onClick={() => setShowTemplates(true)}><ChevronLeft size={18}/>模板库</button>}
          <h2 id={titleId}>{showTemplates ? "勋章模板库" : editing ? "修改勋章" : creating ? "新建勋章" : "设置下一阶段"}</h2>
          <button type="button" className="be-close" aria-label="关闭勋章设置" disabled={submitting} onClick={onClose}><X size={21}/></button>
        </header>
        {showTemplates ? <>
          <TemplatePicker onChoose={applyTemplate}/>
          <footer>
            <p>选好模板后，还能调整目标和积分。</p>
            <button className="primary-button" type="button" onClick={() => applyTemplate(blankBadge)}><Plus size={19}/>自定义勋章</button>
          </footer>
        </> : <>
        <fieldset className="be-body" disabled={submitting || invalid}>
          <div className="be-name">
            <button ref={iconButton} className="be-symbol" type="button" aria-expanded={showIcons} onClick={() => setShowIcons(!showIcons)}>
              <Medallion icon={draft.icon} size={54} unlocked/>换图案
            </button>
            <label>{levels ? "系列名称" : "勋章名称"}
              <input className="input" required ref={nameInput} value={draft.name} placeholder="例如：整理书包小能手"
                aria-invalid={duplicateName} onChange={e => setDraft({ ...draft, name: e.target.value })}/>
            </label>
            <label>勋章分类
              <select className="input" value={category} disabled={type === "allBasic"}
                onChange={e => setDraft({ ...draft, category: e.target.value as BadgeCategory })}>
                {badgeCategories.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
          {category === "隐藏成就" && <p className="be-secret">这是给孩子的惊喜，解锁前不展示名称和条件。</p>}
          {showIcons && <div className="be-icons" role="group" aria-label="勋章图案">
            {badgeIcons.map(icon => <button key={icon.name} type="button" title={icon.label} aria-label={icon.label}
              aria-pressed={draft.icon === icon.name} onClick={() => {
                setDraft({ ...draft, icon: icon.name });
                setShowIcons(false);
                iconButton.current?.focus();
              }}>
              <Medallion icon={icon.name} unlocked size={44}/>
            </button>)}
          </div>}
          <div>
            <div className="be-conditions">
              <label>达成条件
                <select className="input" value={type} onChange={e => changeCondition(e.target.value)}>
                  {badgeConditions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              {type === "earlyStarts" && <label>约定开始时间
                <input type="time" className="input" value={next.earlyTime}
                  onChange={e => setDraft({ ...draft, earlyTime: e.target.value })}/>
              </label>}
              {type === "stableScores" && <label>达标分数（百分制）
                <input type="number" className="input" inputMode="numeric" min="1" max="100" value={threshold}
                  onChange={e => setThreshold(e.target.value)}/>
              </label>}
              {!fixed && !levels && <label>目标数值
                <span className="input be-number">
                  <input type="number" inputMode="numeric" min="1" max={max} value={target} aria-invalid={!goalOK || !!duplicateRule}
                    aria-label="目标数值" onChange={e => setTarget(e.target.value)}/>
                  <span>{condition?.unit}</span>
                </span>
              </label>}
            </div>
            <p className="be-help">{condition?.hint}</p>
          </div>
          <div>
            <strong>挑战方式</strong>
            <div className="be-options" role="group" aria-label="挑战方式">
              <button type="button" aria-pressed={!period && !levels} onClick={() => changePeriod()}>一次性</button>
              <button type="button" aria-pressed={!!levels} disabled={fixed} onClick={startLevels}>自动升级</button>
              <button type="button" aria-pressed={!!period} disabled={!periods.length}
                onClick={() => changePeriod(period ?? periods.find(p => maxBadgeTarget(type, p) >= goal) ?? periods.at(-1))}>周期挑战</button>
            </div>
            {period && <>
              <div className="be-options" role="group" aria-label="重复周期">
                {periods.map(p => <button type="button" key={p} aria-pressed={period === p}
                  onClick={() => changePeriod(p)}>{periodLabels[p]}</button>)}
              </div>
              <p className="be-help">{periodHints[period]}重新开始，每期最多发奖一次，已获得的勋章保留。</p>
            </>}
            {!period && !levels && (fixed || !periods.length) && <p className="be-help">
              {fixed && !periods.length ? "此条件只颁发一次。" : fixed ? "家长颁发的勋章可按周期重复，不能自动升级。" : "此条件不支持周期挑战。"}
            </p>}
          </div>
          {levels && <section className="be-levels">
            <div><span>等级</span><span>名称</span><span>目标（{condition?.unit}）</span><span>积分</span></div>
            {levels.map((item, index) => {
              const update = (patch: Partial<LevelInput>) => setLevels(levels.map((l, i) => i === index ? { ...l, ...patch } : l));
              const label = "第" + (index + 1) + "级";
              return <div key={index}>
                <Medallion icon={draft.icon} level={index + 1} size={40} unlocked/>
                <input className="input" aria-label={label + "名称"} value={item.name} onChange={e => update({ name: e.target.value })}/>
                <input className="input" type="number" min="1" max={max} inputMode="numeric" aria-label={label + "目标"}
                  value={item.target} onChange={e => update({ target: e.target.value })}/>
                <input className="input" type="number" min="0" max="999" inputMode="numeric" aria-label={label + "积分"}
                  value={item.points} onChange={e => update({ points: e.target.value })}/>
                <button type="button" aria-label={"移除" + label} disabled={levels.length < 3}
                  onClick={() => setLevels(levels.filter((_, i) => i !== index))}><X size={18}/></button>
              </div>;
            })}
            <button type="button" className="be-add" disabled={levels.length >= 7 || Number(levels.at(-1)?.target) >= max}
              onClick={() => setLevels(addLevel(levels, max, type))}><Plus size={17}/>增加一级</button>
            <p className="be-help">可设 2 至 7 级，目标逐级提高，每级只奖励一次。积分填 0 只发勋章。</p>
          </section>}
          <label>勋章说明（选填）
            <input className="input" placeholder="写一句给孩子的鼓励" value={draft.description}
              onChange={e => setDraft({ ...draft, description: e.target.value })}/>
          </label>
          {!levels && <div>
            <strong>{period ? "每期奖励" : "解锁奖励"}</strong>
            <div className="be-rewards" role="group" aria-label="解锁奖励">
              <button type="button" aria-pressed={!custom} onClick={() => setCustom(false)}>自动推荐 · {recommended} 分</button>
              <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}>自定积分</button>
              {custom && <label className="input be-number">
                <input type="number" inputMode="numeric" aria-label="自定积分" min="0" max="999" value={points}
                  onChange={e => setCustomPoints(e.target.value)}/><span>分</span>
              </label>}
            </div>
            {custom && <p className="be-help">填 0 只颁发勋章，不发积分。</p>}
          </div>}
        </fieldset>
        <footer>
          {problem || error ? <p role="alert">{problem || error}</p> : <p aria-live="polite">{preview()}</p>}
          <div>
            <button className="secondary-button" type="button" onClick={onClose} disabled={submitting}>取消</button>
            <button className="primary-button" type="submit" disabled={submitting || !!problem}>
              {submitting ? <Loader2 className="animate-spin" size={18}/> : <Check size={18}/>}保存勋章
            </button>
          </div>
        </footer>
        </>}
      </form>
    </dialog>
  );
}
