import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, ChevronRight, LockKeyhole, X } from "lucide-react";
import { companionProgress, stages, validCompanionName, type CompanionProfile } from "./companionLogic";
import "./companion.css";

type Props = {
  profile?: CompanionProfile;
  today: string;
  disabled?: boolean;
  onSave: (next: CompanionProfile) => Promise<void>;
};

function Accessory({ outfit }: { outfit:string }) {
  switch (outfit) {
    case "sprout": return <g stroke="#157763" fill="#70ec9c">
      <path d="M80 43Q80 31 91 22Q82 24 80 31Q77 21 60 23Q61 38 80 37Z"/>
      <path d="M80 32Q83 16 100 15Q99 34 80 35Z"/>
    </g>;
    case "signal": return <>
      <path d="M77 40L82 17" strokeWidth="5"/>
      <path d="M83 6L88 14L98 15L90 22L92 31L83 26L74 31L76 21L69 14L79 13Z" fill="#ffd448"/>
    </>;
    case "goggles": return <g transform="rotate(-6 80 42)">
      <path d="M37 46Q80 36 123 46" strokeWidth="11" stroke="#bf531a"/>
      <rect x="43" y="31" width="74" height="23" rx="10" fill="#ffbf46"/>
      {[61,99].map(x => <g key={x}>
        <circle cx={x} cy="42" r="15" fill="#ffeec7"/>
        <circle cx={x} cy="42" r="11" fill="#66caf5"/>
        <path d={`M${x-5} 44l7-8`} stroke="white" strokeWidth="4"/>
      </g>)}
    </g>;
    case "planet": return <g transform="translate(82 27) rotate(-20)">
      <circle r="17" fill="#8d7afb"/>
      <path d="M-12 -6L-4 -11" stroke="#c6c8ff" strokeWidth="5"/>
      <path d="M-17 -4C-55 6 -2 16 26 6Q39 1 17 -4" fill="none" stroke="#efa31c" strokeWidth="7"/>
      <path d="M-17 -4C-55 6 -2 16 26 6Q39 1 17 -4" fill="none" stroke="#ffe174" strokeWidth="4"/>
    </g>;
    case "crown": return <g transform="rotate(7 80 28)" stroke="#a55411">
      <path d="M59 41L54 15L69 24L80 7L91 24L106 15L101 41Z" fill="#ffd33e"/>
      <rect x="58" y="36" width="44" height="8" rx="4" fill="#ffec8b" />
      <path d="M80 19L86 26L80 33L74 26Z" fill="#f65b74" strokeWidth="1.8"/>
    </g>;
    default: return null;
  }
}

function StarFriend({ level, outfit = "plain", happy = false }: {level:number;outfit?:string;happy?:boolean}) {
  const id = useId();
  const egg = level === 1;
  const suit = level >= 3;
  const ink = "#352d64";
  const ivory = "url(#" + id + "-ivory)";
  const shell = "url(#" + id + "-shell)";
  const gold = "url(#" + id + "-gold)";
  return <svg className="star-friend" viewBox="0 0 160 160" aria-hidden="true" focusable="false"
    strokeLinecap="round" strokeLinejoin="round" fill="none">
    <defs>
      <radialGradient id={id+"-ivory"} cx=".35" cy=".25" r=".78">
        <stop offset="0" stopColor="#fff"/><stop offset=".74" stopColor="#fff5e5"/><stop offset="1" stopColor="#ffc6c0"/>
      </radialGradient>
      <linearGradient id={id+"-shell"} x2=".35" y2="1">
        <stop stopColor="#b7efff"/><stop offset=".62" stopColor="#9882ff"/><stop offset="1" stopColor="#6155ce"/>
      </linearGradient>
      <linearGradient id={id+"-gold"} x2=".6" y2="1">
        <stop stopColor="#fffbad"/><stop offset=".54" stopColor="#ffdb4f"/><stop offset="1" stopColor="#ffa12c"/>
      </linearGradient>
      <path id={id+"-spark"} d="M0-12 Q1-1 10 0 Q1 1 0 12 Q-1 1-10 0 Q-1-1 0-12Z"/>
    </defs>
    <ellipse cx="80" cy="146" rx="45" ry="7" fill="var(--theme-primary)" opacity=".14"/>
    <use href={"#"+id+"-spark"} transform="translate(23 55)" fill="#ffaf27"/>
    <use href={"#"+id+"-spark"} transform="translate(134 30) scale(.7)" fill="var(--theme-primary)"/>
    <use href={"#"+id+"-spark"} transform="translate(142 113) scale(.78)" fill="#ffaf27"/>
    <g className="star-friend-body" stroke={ink} strokeWidth="3.5">
      {egg ? <>
        <path d="M80 20C108 20 132 67 132 94Q132 142 80 142Q28 142 28 94C28 67 52 20 80 20Z" fill={ivory}/>
        <path d="M49 59Q56 43 68 38" stroke="#eadcff" strokeWidth="10"/>
        <path d="M47 58Q54 42 66 37" stroke="#fff" strokeWidth="5"/>
        <path d="M28 90L44 100L58 90L77 100L95 90L112 100L132 90Q134 142 80 142Q26 142 28 90Z" fill={shell}/>
        <path d="M31 105C-4 122 44 138 115 117Q172 100 132 96" stroke="#c36827" strokeWidth="9"/>
        <path d="M31 105C-4 122 44 138 115 117Q172 100 132 96" stroke="#ffdf70" strokeWidth="5"/>
        <path d="M85 101L92 112L106 114L96 124L98 137L85 131L73 137L75 123L65 114L79 112Z" fill={gold} strokeWidth="2.5"/>
        <use href={"#"+id+"-spark"} transform="translate(104 50) scale(.8)" fill="#ffc943" stroke="none"/>
      </> : <>
        {level >= 5 && <path d="M71 95Q57 78 8 77Q8 96 27 100Q21 113 45 119L79 132L124 128Q148 119 141 109Q156 98 152 81Q129 81 89 98Z" fill={level === 6 ? gold : shell}/>}
        {level >= 4 && <rect x="33" y="84" width="94" height="48" rx="18" fill="var(--theme-primary)"/>}
        <path d="M49 55Q21 -3 44 6Q60 11 66 46M92 46Q116 -8 127 12Q134 23 111 58" fill={ivory}/>
        <path d="M44 20L53 42M117 20L105 43" stroke="#ffaab2" strokeWidth="8"/>
        <path d="M54 116Q34 139 51 144Q64 149 72 132M106 116Q126 139 109 144Q96 149 88 132" fill={suit ? shell : ivory}/>
        <rect x="48" y="82" width="64" height="55" rx="25" fill={suit ? "#eff9ff" : ivory}/>
        {suit && <path d="M49 118Q80 130 111 118" stroke="var(--theme-primary)" strokeWidth="6"/>}
        <path d="M56 96Q23 83 23 103Q23 116 49 115M105 96Q137 80 139 100Q139 117 110 115" fill={ivory}/>
        <path d="M45 93Q78 113 115 94L113 105Q80 123 47 106Z" fill={level >= 4 ? "#fd6b77" : shell}/>
        <path d="M80 99L85 108L96 109L88 117L89 127L80 122L71 127L72 117L64 109L75 108Z" fill={gold} strokeWidth="2.4"/>
        {suit && <>
          <rect x="24" y="29" width="112" height="78" rx="39" fill={level === 6 ? gold : "#ddedff"}/>
          <path d="M26 57V78M134 57V78" stroke={ink} strokeWidth="19"/>
          <path d="M26 57V78M134 57V78" stroke={level === 6 ? "#fad249" : "var(--theme-primary)"} strokeWidth="13"/>
        </>}
        <rect x="32" y="36" width="96" height="65" rx="32" fill={ivory} strokeWidth={suit ? 2.5 : 3.5}/>
        <Accessory outfit={outfit}/>
      </>}
      <g transform={egg ? "translate(0 -2)" : undefined}>
        {happy ? <path d="M52 74Q59 61 66 74M94 74Q101 61 108 74" strokeWidth="5"/> :
          [59,101].map(x=><g key={x} stroke="none">
            <ellipse cx={x} cy="70" rx="6" ry="8" fill={ink}/>
            <circle cx={x-1} cy="67" r="2" fill="white"/>
          </g>)}
        <path d="M74 77Q80 86 86 77" strokeWidth="3.6"/>
        <ellipse cx="48" cy="80" rx="7" ry="4" fill="#ff98a0" stroke="none"/>
        <ellipse cx="112" cy="80" rx="7" ry="4" fill="#ff98a0" stroke="none"/>
      </g>
    </g>
  </svg>;
}

function greeting(days: number, level: number, learned: boolean) {
  if (days === 0) return "见到你真好，陪我一起长大吧！";
  if (learned) {
    if (days === 7) return "我破壳啦！快给我戴上小绿芽。";
    if (days === stages[level - 1].days) return "我长大啦！来试试新装扮吧。";
    return ["攒到了今天的星光，谢谢你！", "今天的努力，已经装进我的背包。", "又往前走了一小步，真开心！"][days % 3];
  }
  return ["不赶路，我们慢慢来。", "先选一件最想做的事吧。", "想休息时，我们就一起看星星。"][days % 3];
}

export function Companion(props:Props) {
  const { profile, today } = props;
  const [open,setOpen] = useState(false);
  const days = profile?.days.length ?? 0;
  const learned = profile?.days.includes(today) ?? false;
  const { level, xp, progress, stage, next, remaining } = companionProgress(days);
  return <>
    <button className="companion-card app-panel shadow-soft" type="button" aria-haspopup="dialog"
      aria-label={profile ? "成长伙伴："+profile.name+"，"+stage.name+"，"+xp+" EXP" : "领养成长伙伴"}
      data-learned={learned} onClick={()=>setOpen(true)}>
      <StarFriend level={level} outfit={profile?.outfit} happy={learned}/>
      <span className="friend-caption">
        <strong>{profile ? profile.name : "领养成长伙伴"}
          {profile && <small>Lv.{level} · {stage.name}</small>}
        </strong>
        {profile ? <>
          <span className="friend-meta">{xp} EXP{learned && "（今天 +10）"} · {next ? "再学 "+remaining+" 天"+(level === 1 ? "破壳" : "升级") : "已集齐装扮"}</span>
          <span className="friend-track"><span style={{width:(progress*100)+"%"}}/></span>
        </> : <span className="friend-meta">从 0 开始，学满 7 天就破壳</span>}
      </span>
      <ChevronRight size={20} aria-hidden/>
    </button>
    {open && <CompanionDialog {...props} onClose={()=>setOpen(false)}/>}
  </>;
}

function CompanionDialog({ profile, today, disabled, onSave, onClose }: Props & {onClose:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const originalRevision = useRef(profile?.revision);
  const stale = profile?.revision !== originalRevision.current;
  const [name,setName] = useState(profile?.name ?? "小星");
  const [outfit,setOutfit] = useState(profile?.outfit ?? "plain");
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const title = useId();
  const days = profile?.days.length ?? 0;
  const learned = profile?.days.includes(today) ?? false;
  const { level, stage, next, xp, remaining } = companionProgress(days);
  const nameValid = validCompanionName(name.trim());
  useEffect(()=>{
    const dialog = ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving || disabled || stale || !nameValid) return;
    setSaving(true);
    setError("");
    try {
      await onSave({ adoptedAt:profile?.adoptedAt ?? new Date().toISOString(), name:name.trim(), outfit, days:profile?.days ?? [] });
      onClose();
    } catch {
      setError("还没保存成功，请检查网络或重新打开再试。");
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={ref} aria-labelledby={title} className="friend-dialog"
    onCancel={e=>{e.preventDefault();if (!saving) onClose();}}>
    <form onSubmit={submit}>
      <header>
        <h2 id={title}>{profile ? "我的成长伙伴" : "领养成长伙伴"}</h2>
        <button className="icon-button" aria-label="关闭成长伙伴" type="button" disabled={saving} onClick={onClose}><X size={21}/></button>
      </header>
      <div className="friend-scroll">
        <div className="friend-scene">
          <StarFriend level={level} outfit={outfit} happy={learned}/>
          <div>
            <strong>Lv.{level} · {stage.name}</strong>
            <p>{greeting(days,level,learned)}</p>
            <small>一起学习 {days} 天 · {xp} EXP</small>
          </div>
        </div>
        <label className="friend-name">伙伴名字
          <input className="input" autoComplete="off" placeholder="给伙伴起个名字" value={name}
            aria-invalid={!nameValid} onChange={e=>setName(e.target.value)} disabled={saving}/>
        </label>
        {!nameValid && <p role="alert">请给伙伴取一个 1 到 10 个字的名字。</p>}
        <div className="friend-heading">
          <h3>成长与装扮</h3>
          <span>{next ? "再学 "+remaining+" 天"+(level === 1 ? "破壳" : "升级") : "所有装扮都集齐了！"}</span>
        </div>
        <div className="friend-closet" role="group" aria-label="伙伴装扮">
          {stages.map((s,i)=>{
            const locked = days < s.days;
            const selected = s.outfit === outfit;
            return <button key={s.outfit} type="button" disabled={saving || locked} aria-pressed={selected}
              onClick={()=>setOutfit(s.outfit)}>
              <StarFriend level={i+1} outfit={s.outfit}/>
              <strong>{s.name}</strong>
              <span>{s.item}</span>
              <small>{locked ? <><LockKeyhole size={12}/>累计 {s.days} 天</> :
                selected ? <><Check size={14}/>穿戴中</> : "试穿"}</small>
            </button>;
          })}
        </div>
        <p className="friend-note">从领养时开始，完成一项作业或记满 1 分钟学习时间，当天就能获得 10 EXP。每天只记一次，不用连续。换装扮、兑换奖励都不会扣经验。</p>
      </div>
      <footer>
        {stale && !saving ? <p role="status">伙伴有变化，请重新打开看看。</p>
          : disabled ? <p role="status">联网后才能保存，先看看伙伴吧。</p> : error && <p role="alert">{error}</p>}
        <button className="primary-button" type="submit" disabled={disabled || saving || stale || !nameValid}>
          {saving ? "正在保存…" : profile ? "保存伙伴" : "领养星蛋"}
        </button>
      </footer>
    </form>
  </dialog>;
}
