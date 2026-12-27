import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronRight, Heart, LockKeyhole, Music2, RotateCcw, Star, X } from "lucide-react";
import { companionProgress, companionSpecies, hatchDue, stages, validCompanionName, type CompanionProfile, type CompanionSpecies } from "./companionLogic";
import { friends, StarFriend } from "./StarFriend";
import { BuddyChat, type ChatProps } from "./BuddyChat";
import { HatchDialog } from "./HatchDialog";
import "./companion.css";

type Props = {
  family: string;
  celebrate: boolean;
  chat?: ChatProps;
  profile?: CompanionProfile;
  today: string;
  disabled?: boolean;
  onSave: (next: CompanionProfile) => Promise<void>;
};

const actions = {
  pet: { label:"摸摸头", icon:Heart, color:"#e23d75" },
  feed: { label:"喂星星", icon:Star, color:"#e98216" },
  dance: { label:"跳个舞", icon:Music2, color:"#7945ed" },
};
type Action = keyof typeof actions;

type SceneProps = {
  species:CompanionSpecies;
  level:number;
  outfit:string;
  days:number;
  learned:boolean;
};

function FriendScene({species,level,outfit,days,learned}:SceneProps) {
  const [reaction,setReaction] = useState<{action:Action;turn:number}>();
  const serial = useRef(0);
  const friend = friends[species];
  const action = reaction?.action;
  const {stage, xp} = companionProgress(days);
  const replies = {
    pet: friend.pet,
    feed: ["咔嚓！这颗星星是草莓味的！","好甜呀！再分你一半。","哇，吃到了会发光的跳跳糖！"],
    dance: ["左一下，右一下！跟我一起跳！","一二三，转个圈！","哒哒哒，我们配合得真好！"],
  };
  const reply = action && replies[action];
  const message = !reply ? greeting(days,level,learned) : typeof reply==="string" ? reply : reply[((reaction?.turn ?? 1)-1)%reply.length];
  function play(action:Action) {
    setReaction({action, turn:++serial.current});
  }
  useEffect(()=>{
    if (!reaction) return;
    const reset = window.setTimeout(()=>setReaction(undefined),3000);
    return ()=>window.clearTimeout(reset);
  },[reaction]);

  return <div className="friend-play">
    <div className="friend-scene" style={{backgroundColor:friend.sky}}>
      <svg className="friend-sky" viewBox="0 0 540 194" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g transform="rotate(-19 130 100)" stroke="#fff" fill="none" strokeWidth="1.6">
          <ellipse cx="130" cy="100" rx="173" ry="91" opacity=".66"/>
          <ellipse cx="130" cy="100" rx="208" ry="121" strokeDasharray="4 7"/>
        </g>
        <g fill="#fff">
          {[[28,93],[58,144],[156,4],[220,43],[200,180],[312,119],[477,134],[521,42]].map(([x,y])=>
            <path key={x} d="M0 -9Q1 -1 8 0Q1 1 0 9Q-1 1 -8 0Q-1 -1 0 -9Z" transform={"translate("+x+" "+y+")"}/>)}
        </g>
        <g transform="translate(38 36) rotate(-28)">
          <circle r="13" fill={friend.suit} opacity=".65"/>
          <path d="M-12 -4C-54 6 52 7 12 -4" stroke="white" strokeWidth="3" fill="none"/>
        </g>
      </svg>
      <button className="friend-actor" type="button" aria-label={"摸摸"+friend.name} onClick={()=>play("pet")}>
        <span key={reaction?.turn ?? "idle"} data-action={action}>
          <StarFriend species={species} level={level} outfit={outfit} happy={!!action} munch={action==="feed"}/>
          {action && <span className="friend-effects" aria-hidden="true">
            {action==="feed" && <Star className="friend-treat" fill="#ffdd4c" stroke="#cf731a"/>}
            {[0,1,2].map(i=>{
              const {icon:Icon,color} = actions[action];
              return <Icon key={i} className={"friend-pop pop-"+i} color={color} fill={color}/>;
            })}
          </span>}
        </span>
      </button>
      <div className="friend-talk">
        <strong>{friend.name} <span>Lv.{level}</span></strong>
        <p aria-live="polite" aria-atomic="true">{message}</p>
        <small>{stage.name} · {days} 天 · {xp} EXP</small>
      </div>
    </div>
    <div className="friend-actions" role="group" aria-label="和伙伴玩">
      {(Object.keys(actions) as Action[]).map(kind=>{
        const {label,icon:Icon,color} = actions[kind];
        return <button key={kind} type="button" onClick={()=>play(kind)} data-playing={kind===action}>
          <Icon size={19} stroke={color} fill={kind==="feed"?"#ffdf6a":color} aria-hidden/>{label}
        </button>;
      })}
    </div>
  </div>;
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

function rememberHatch(key:string, status:"egg"|"seen") {
  try { localStorage.setItem(key,status); } catch { /* storage may be unavailable */ }
}

export function Companion(props:Props) {
  const { profile, today, family, celebrate, chat } = props;
  const [panel,setPanel] = useState<"profile"|"closet"|"chat"|"hatch">();
  const close = () => setPanel(undefined);
  const days = profile?.days.length ?? 0;
  const learned = profile?.days.includes(today) ?? false;
  const { level, xp, progress, stage, next, remaining } = companionProgress(days);
  // Keep the surprise for the child, even when the parent synced the seventh day.
  // Key by adoption time: everyday progress and new outfits change the revision.
  const key = "homework-hatch:" + family + ":" + profile?.adoptedAt;
  const dismissed = useRef(false);
  useLayoutEffect(() => {
    if (!profile || dismissed.current) return;
    let status: string | null = null;
    try { status = localStorage.getItem(key); } catch { /* session only */ }
    if (level === 1) {
      if (!status) rememberHatch(key, "egg");
      return;
    }
    if (!celebrate || panel || !hatchDue(days,status)) return;
    const reveal = () => { if (!document.hidden) setPanel("hatch"); };
    reveal();
    document.addEventListener("visibilitychange", reveal);
    return () => document.removeEventListener("visibilitychange", reveal);
  }, [profile, key, level, days, celebrate, panel]);
  function finishHatch(start: boolean) {
    dismissed.current = true;
    rememberHatch(key, "seen");
    setPanel(start ? chat ? "chat" : "closet" : undefined);
  }

  return <>
    <button className="companion-card app-panel shadow-soft" type="button" aria-haspopup="dialog"
      aria-label={profile ? "成长伙伴："+profile.name+"，"+stage.name+"，"+xp+" EXP" : "领养成长伙伴"}
      data-learned={learned} onClick={()=>setPanel("profile")}>
      <StarFriend species={profile?.species ?? "rabbit"} level={level} outfit={profile?.outfit} happy={learned}/>
      <span className="friend-caption">
        <strong>{profile ? profile.name : "领养成长伙伴"}
          {profile && <small>Lv.{level} · {stage.name}</small>}
        </strong>
        {profile ? <>
          <span className="friend-meta">{xp} EXP{learned && "（今天 +10）"} · {next ? "再学 "+remaining+" 天"+(level === 1 ? "破壳" : "升级") : "已集齐装扮"}</span>
          <span className="friend-track"><span style={{width:(progress*100)+"%"}}/></span>
        </> : <span className="friend-meta">挑一个喜欢的伙伴，学满 7 天破壳</span>}
      </span>
      <ChevronRight size={20} aria-hidden/>
    </button>
    {profile && chat && panel!=="hatch" && <BuddyChat {...chat} profile={profile}
      key={JSON.stringify([chat.config.daily,chat.config.minutes,chat.config.tutor,chat.config.fun])}
      open={panel==="chat"} onOpen={()=>setPanel("chat")} onClose={close}/>}
    {profile && panel==="hatch" && <HatchDialog profile={profile} chat={!!chat}
      onClose={()=>finishHatch(false)} onTry={()=>finishHatch(true)}/>}
    {(panel==="profile" || panel==="closet") && <CompanionDialog {...props} showCloset={panel==="closet"} onClose={close}/>}
  </>;
}

function CompanionDialog({ profile, today, disabled, onSave, onClose, chat, showCloset }: Props & {showCloset:boolean; onClose:()=>void}) {
  const [replay,setReplay] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const originalRevision = useRef(profile?.revision);
  const stale = profile?.revision !== originalRevision.current;
  const [name,setName] = useState(profile?.name ?? "小星");
  const [species,setSpecies] = useState<CompanionSpecies>(profile?.species ?? "rabbit");
  const [closet,setCloset] = useState(showCloset);
  const [outfit,setOutfit] = useState(profile?.outfit ?? "plain");
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const title = useId();
  const days = profile?.days.length ?? 0;
  const learned = profile?.days.includes(today) ?? false;
  const { level, next, remaining } = companionProgress(days);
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
      await onSave({ adoptedAt:profile?.adoptedAt ?? new Date().toISOString(), name:name.trim(), species, outfit, days:profile?.days ?? [] });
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
        <FriendScene key={species} species={species} level={level} outfit={outfit} days={days} learned={learned}/>
        {profile && level>1 && <button className="hatch-replay" type="button" disabled={saving} onClick={()=>setReplay(true)}>
          <RotateCcw size={16} aria-hidden/> 回看破壳动画
        </button>}
        {profile && level>1 && replay && <HatchDialog profile={profile} chat={!!chat} onClose={()=>setReplay(false)}/>}
        <label className="friend-name">伙伴名字
          <input className="input" autoComplete="off" placeholder="给伙伴起个名字" value={name}
            aria-invalid={!nameValid} onChange={e=>setName(e.target.value)} disabled={saving}/>
        </label>
        {!nameValid && <p role="alert">请给伙伴取一个 1 到 10 个字的名字。</p>}
        <div className="friend-switch" role="group" aria-label="伙伴设置">
          <button type="button" aria-pressed={!closet} onClick={()=>setCloset(false)}>选形象</button>
          <button type="button" aria-pressed={closet} onClick={()=>setCloset(true)}>成长与装扮</button>
        </div>
        {!closet ? <>
          <div className="friend-options" role="group" aria-label="选择伙伴形象">
            {companionSpecies.map(kind=>{
              const f = friends[kind];
              return <button key={kind} type="button" aria-pressed={kind===species} disabled={saving}
                onClick={()=>setSpecies(kind)}>
                <span style={{backgroundColor:f.sky}}><StarFriend species={kind} level={2}/></span>
                <strong>{f.name}</strong>
                {kind===species && <Check aria-hidden size={17} strokeWidth={3}/>}
              </button>;
            })}
          </div>
          <p className="friend-note">{profile ? "换形象会保留名字、成长天数和装扮。" : "从 0 天开始，学满 7 天就能破壳。以后也可以换形象。"}</p>
        </> : <>
        <div className="friend-heading">
          <h3>成长路线</h3>
          <span>{next ? "再学 "+remaining+" 天"+(level === 1 ? "破壳" : "升级") : "所有装扮都集齐了！"}</span>
        </div>
        <div className="friend-closet" role="group" aria-label="伙伴装扮">
          {stages.map((s,i)=>{
            const locked = days < s.days;
            const selected = s.outfit === outfit;
            return <button key={s.outfit} type="button" disabled={saving || locked} aria-pressed={selected}
              onClick={()=>setOutfit(s.outfit)}>
              <StarFriend species={species} level={i+1} outfit={s.outfit}/>
              <strong>{s.name}</strong>
              <span>{s.item}</span>
              <small>{locked ? <><LockKeyhole size={12}/>累计 {s.days} 天</> :
                selected ? <><Check size={14}/>穿戴中</> : "试穿"}</small>
            </button>;
          })}
        </div>
        <p className="friend-note">从领养时开始，完成一项作业或记满 1 分钟学习时间，当天就能获得 10 EXP。每天只记一次，不用连续。换装扮、兑换奖励都不会扣经验。</p>
        </>}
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
