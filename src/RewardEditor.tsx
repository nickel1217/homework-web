import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, Loader2, X } from "lucide-react";
import { RewardIcon } from "./RewardIcon";
import { categoryOf, groupForIcon, rewardGroups, type RewardGroup } from "./rewardCatalog";
import type { Reward } from "./types";
import "./rewardEditor.css";

type Props = {
  initial: Reward;
  rewards: Reward[];
  onSave: (next: Reward) => Promise<void>;
  onClose: () => void;
};

const normalize = (text: string) => text.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
const builtIns = rewardGroups.map(group => group.name);

export function RewardEditor({ initial, rewards, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const heading = useId();
  const editing = !!initial.id;
  const [draft, setDraft] = useState(initial);
  const [price, setPrice] = useState(String(initial.pointsCost));
  const [category, setCategory] = useState(() => categoryOf(initial));
  const [custom, setCustom] = useState("");
  const [icons, setIcons] = useState(() => groupForIcon(initial.icon));
  const [pickedIcon, setPickedIcon] = useState(editing);
  const [modified, setModified] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const options = [...new Set([...builtIns, ...rewards.map(categoryOf), categoryOf(initial)])];
  const group = rewardGroups.find(g => g.name === category);
  const label = category || custom.trim();
  const title = draft.title.trim();
  const duplicate = !!title && rewards.some(r => r.id !== initial.id && normalize(r.title) === normalize(title));
  const min = editing && initial.pointsCost === 0 ? 0 : 1;
  const validPrice = /^\d+$/.test(price) && Number(price) >= min && Number(price) <= 2147483647;
  const missing = editing && !rewards.some(reward => reward.id === initial.id);
  const invalidCategory = !label ? "请填写分类名称。"
    : Array.from(label).length > 12 ? "分类名称最多 12 个字。"
    : ["全部", "可兑换"].includes(normalize(label)) ? "“全部”和“可兑换”是筛选项，请换个分类名。"
    : !category && options.some(option => normalize(option) === normalize(label)) ? "已有这个分类，请在分类列表中选择。" : "";
  const problem = missing ? "这份奖励已删除，请关闭后重试。" : invalidCategory
    || (duplicate ? "已有同名奖励，请换个名字。" : "")
    || (!validPrice ? Number(price) > 2147483647 ? "兑换积分太多了，请调低一些。" : min ? "兑换积分请填正整数。" : "兑换积分请填非负整数。" : "");

  function chooseCategory(value: string) {
    setCategory(value);
    const next = rewardGroups.find(g => g.name === value);
    if (next) {
      setIcons(next);
      if (!pickedIcon) setDraft({ ...draft, icon: next.icons[0].name });
    }
  }

  function apply(template: RewardGroup["templates"][number]) {
    if (modified && !window.confirm("用模板替换当前的名称、说明、积分和图标吗？")) return;
    setModified(false);
    setDraft({ ...draft, ...template, description: template.description ?? "" });
    setPrice(String(template.pointsCost));
    setIcons(groupForIcon(template.icon));
    setPickedIcon(true);
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || problem) return;
    if (!title) {
      setError("请填写奖励名称。");
      titleInput.current?.focus();
      return;
    }
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      await onSave({ ...draft, title, description: draft.description?.trim() ?? "", category: label, pointsCost: Number(price) });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "未能保存奖励，请检查网络后重试。");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={heading} className="reward-editor"
      onCancel={event => { event.preventDefault(); if (!lock.current) onClose(); }}>
      <form onSubmit={submit} noValidate onChange={() => setError("")}>
        <header>
          <h2 id={heading}>{editing ? "修改奖励" : "添加奖励"}</h2>
          <button type="button" role="switch" aria-checked={draft.enabled} aria-label="允许兑换"
            className="re-toggle" disabled={saving} onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}>
            {draft.enabled ? "允许兑换" : "暂停兑换"}<span />
          </button>
          <button type="button" className="re-close" aria-label="关闭奖励设置" onClick={onClose} disabled={saving}>
            <X size={21} />
          </button>
        </header>
        <fieldset className="re-body" disabled={saving || missing}>
          <div className="re-category">
            <label>奖励分类
              <select className="input" aria-label="奖励分类" value={category} onChange={e => chooseCategory(e.target.value)}>
                {options.map(name => <option key={name} value={name}>{name}</option>)}
                <option value="">＋ 自定义分类</option>
              </select>
            </label>
            {!category && <label>自定义分类名称
              <input className="input" required placeholder="最多 12 个字" value={custom}
                aria-invalid={!!invalidCategory} onChange={e => setCustom(e.target.value)} />
            </label>}
            {!editing && group && <section>
              <strong>试试模板</strong>
              <div className="re-samples">
                {group.templates.map(template =>
                  <button key={template.title} type="button" onClick={() => apply(template)}>
                    <RewardIcon name={template.icon} size={35} />
                    <span>{template.title}<small>{template.pointsCost} 积分</small></span>
                  </button>
                )}
              </div>
            </section>}
          </div>
          <div className="re-fields">
            <label>奖励名称
              <input ref={titleInput} className="input" required value={draft.title} aria-invalid={duplicate}
                placeholder="例如：周末去野餐" onChange={e => { setModified(true); setDraft({ ...draft, title: e.target.value }); }} />
            </label>
            <label>兑换积分
              <input type="number" className="input" inputMode="numeric" required min={min} max={2147483647} value={price}
                aria-invalid={!validPrice} onChange={e => { setModified(true); setPrice(e.target.value); }} />
            </label>
          </div>
          <label>奖励说明（选填）
            <input className="input" value={draft.description ?? ""} placeholder="和孩子约好时间、地点或小规则"
              onChange={e => { setModified(true); setDraft({ ...draft, description: e.target.value }); }} />
          </label>
          <section>
            <div className="re-icon-heading">
              <strong>奖励图标</strong>
              <label>图标分组
                <select className="input" aria-label="图标分组" value={icons.name}
                  onChange={e => setIcons(rewardGroups.find(g => g.name === e.target.value)!)}>
                  {builtIns.map(name => <option key={name}>{name}</option>)}
                </select>
              </label>
            </div>
            <div role="group" aria-label="奖励图标" className="re-icons">
              {icons.icons.map(icon =>
                <button key={icon.name} type="button" aria-pressed={(draft.icon || "Gift") === icon.name}
                  onClick={() => {
                    setDraft({ ...draft, icon: icon.name });
                    setPickedIcon(true);
                    setModified(true);
                    setError("");
                  }}>
                  <RewardIcon name={icon.name} size={42} />{icon.label}
                </button>
              )}
            </div>
          </section>
        </fieldset>
        <footer>
          {problem || error ? <p role="alert">{problem || error}</p> :
            <div className="re-preview">
              <RewardIcon name={draft.icon} size={48} />
              <div><strong>{title || "奖励预览"}</strong><small>{label} · {price} 积分</small></div>
            </div>}
          <div className="re-actions">
            <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>取消</button>
            <button className="primary-button" type="submit" disabled={saving || !!problem}>
              {saving ? <Loader2 className="animate-spin" size={18} /> : <Check size={18} />}保存奖励
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
