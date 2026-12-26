import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, Loader2, X } from "lucide-react";
import { badgeConditions, badgeIcons, badgeTemplates } from "./badgeCatalog";
import { Medallion } from "./Medallion";
import { getBadgeRewardPoints } from "./supabase";
import type { Badge } from "./types";
import "./badgeEditor.css";

type Props = {
  initial: Badge;
  badges: Badge[];
  stats: Record<string, number>;
  onSave: (badge: Badge) => Promise<void>;
  onClose: () => void;
};

function normalizedName(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function integer(value: string, min: number, max: number) {
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;
}

export function BadgeEditor({ initial, badges, stats, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const iconButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const editing = !!initial.id;
  const creating = !editing && !initial.name.trim();
  const [showTemplates, setShowTemplates] = useState(creating);
  const [moreTemplates, setMoreTemplates] = useState(false);
  const [showIcons, setShowIcons] = useState(false);
  const [draft, setDraft] = useState(initial);
  const [target, setTarget] = useState(String(initial.conditionValue));
  const [custom, setCustom] = useState(initial.rewardPoints !== undefined);
  const [customPoints, setCustomPoints] = useState(initial.rewardPoints?.toString());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const manual = draft.conditionType === "manual";
  const max = draft.conditionType === "bestWeekDays" ? 7 : 2147483647;
  const condition = badgeConditions.find(x => x.value === draft.conditionType);
  const goal = manual ? 1 : Number(target);
  const goalOK = manual || integer(target, 1, max);
  const recommended = getBadgeRewardPoints({ ...draft, conditionValue: goalOK ? goal : 1, rewardPoints: undefined });
  const points = customPoints ?? String(recommended);
  const valueOK = !custom || integer(points, 0, 999);
  const reward = custom ? Number(points) : recommended;
  const reached = Math.max(0, stats[draft.conditionType] ?? 0);
  const matched = !manual && goalOK && reached >= goal;
  const name = draft.name.trim();
  const others = badges.filter(b => b.id !== initial.id);
  const duplicateName = !!name && others.some(b => normalizedName(b.name) === normalizedName(name));
  const duplicateRule = !manual && goalOK && others.find(b => b.conditionType === draft.conditionType && b.conditionValue === goal);
  const invalid = initial.unlocked || !!initial.awardingAt || (editing && !badges.some(b => b.id === initial.id && !b.unlocked && !b.awardingAt));
  const problem = invalid ? "这枚勋章已解锁、正在颁发或已删除，不能再修改。"
    : duplicateName ? "已有同名勋章，请换个名字。"
    : !condition ? "请选择达成条件。"
    : !goalOK ? max === 7 ? "每周学习天数需为 1 到 7 的整数。" : "目标需为大于 0 的整数。"
    : duplicateRule ? "「" + duplicateRule.name + "」已有相同目标，请换个条件或数值。"
    : !valueOK ? "请填写 0 到 999 的整数，0 表示只发勋章。" : "";

  function applyTemplate(template: Badge) {
    setDraft({ ...template, id: "", unlocked: false });
    setTarget(String(template.conditionValue));
    setCustom(template.rewardPoints !== undefined);
    setCustomPoints(template.rewardPoints?.toString());
    setShowTemplates(false);
    setShowIcons(false);
    setError("");
    iconButton.current?.focus();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting || problem) return;
    if (!name) {
      setError("请填写勋章名称。");
      nameInput.current?.focus();
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSave({
        ...draft, id: initial.id, name, description: draft.description.trim(), conditionValue: goal,
        rewardPoints: custom ? reward : undefined,
      });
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
          <h2 id={titleId}>{editing ? "修改勋章" : creating ? "新建勋章" : "设置下一阶段"}</h2>
          <button type="button" className="be-close" aria-label="关闭勋章设置" disabled={submitting} onClick={onClose}><X size={21}/></button>
        </header>
        <fieldset className="be-body" disabled={submitting || invalid}>
          {creating && <section>
            <button className="be-disclose" type="button" aria-expanded={showTemplates} onClick={() => setShowTemplates(!showTemplates)}>
              精选模板<ChevronDown size={17}/>
            </button>
            {showTemplates && <>
              <div className="be-templates">
                {badgeTemplates.slice(0, moreTemplates ? badgeTemplates.length : 4).map(template =>
                  <button type="button" key={template.name} onClick={() => applyTemplate(template)}>
                    <Medallion icon={template.icon} unlocked size={40}/>{template.name}
                  </button>
                )}
              </div>
              {badgeTemplates.length > 4 && <button type="button" className="be-more" onClick={() => setMoreTemplates(!moreTemplates)}>
                {moreTemplates ? "收起更多模板" : "更多模板"}
              </button>}
            </>}
          </section>}
          <div className="be-name">
            <button ref={iconButton} className="be-symbol" type="button" aria-expanded={showIcons} onClick={() => setShowIcons(!showIcons)}>
              <Medallion icon={draft.icon} size={54} unlocked/>换图案
            </button>
            <label>勋章名称
              <input className="input" required ref={nameInput} value={draft.name} placeholder="例如：整理书包小能手"
                aria-invalid={duplicateName} onChange={e => setDraft({ ...draft, name: e.target.value })}/>
            </label>
          </div>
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
                <select className="input" value={draft.conditionType} onChange={e => {
                  const type = e.target.value;
                  if (type === "bestWeekDays" && Number(target) > 7) setTarget("3");
                  setDraft({ ...draft, conditionType: type });
                }}>
                  {badgeConditions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              {!manual && <label>目标数值
                <span className="input be-number">
                  <input type="number" inputMode="numeric" min="1" max={max} value={target} aria-invalid={!goalOK || !!duplicateRule}
                    aria-label="目标数值" onChange={e => setTarget(e.target.value)}/>
                  <span>{condition?.unit}</span>
                </span>
              </label>}
            </div>
            <p className="be-help">{condition?.hint}</p>
          </div>
          <label>勋章说明（选填）
            <input className="input" placeholder="写一句给孩子的鼓励" value={draft.description}
              onChange={e => setDraft({ ...draft, description: e.target.value })}/>
          </label>
          <div>
            <strong>解锁奖励</strong>
            <div className="be-rewards" role="group" aria-label="解锁奖励">
              <button type="button" aria-pressed={!custom} onClick={() => setCustom(false)}>自动推荐 · {recommended} 分</button>
              <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}>自定积分</button>
              {custom && <label className="input be-number">
                <input type="number" inputMode="numeric" aria-label="自定积分" min="0" max="999" value={points} aria-invalid={!valueOK}
                  onChange={e => setCustomPoints(e.target.value)}/><span>分</span>
              </label>}
            </div>
            {custom && <p className="be-help">填 0 只颁发勋章，不发积分。</p>}
          </div>
        </fieldset>
        <footer>
          {problem || error ? <p role="alert">{problem || error}</p> : <p aria-live="polite">
            {manual ? "由家长手动颁发" : "当前 " + reached + " / " + goal + " " + condition?.unit}
            {matched ? "，保存后立即解锁" : ""} · {reward ? "+" + reward + " 积分" : "纯荣誉"}
          </p>}
          <div>
            <button className="secondary-button" type="button" onClick={onClose} disabled={submitting}>取消</button>
            <button className="primary-button" type="submit" disabled={submitting || !!problem}>
              {submitting ? <Loader2 className="animate-spin" size={18}/> : <Check size={18}/>}保存勋章
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
