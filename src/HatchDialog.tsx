import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, Gift, MessageCircleMore, Sparkles, Sprout, X } from "lucide-react";
import { stages, type CompanionProfile } from "./companionLogic";
import { HatchScene } from "./HatchScene";
import "./hatchDialog.css";

type Props = {
  profile: CompanionProfile;
  chat: boolean;
  onClose: () => void;
  onTry?: () => void;
};

export function HatchDialog({profile, chat, onClose, onTry}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [phase, setPhase] = useState<"egg" | "friend" | "skill">(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "friend" : "egg");
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (phase !== "egg") return;
    const id = window.setTimeout(() => setPhase("friend"), 2600);
    return () => window.clearTimeout(id);
  }, [phase]);

  const opening = phase === "egg";
  const skill = phase === "skill";
  const Icon = chat ? MessageCircleMore : Sprout;
  return <dialog className="hatch-dialog" ref={dialog} aria-labelledby={title}
    onCancel={event => {event.preventDefault(); onClose();}}>
    <button type="button" className="hatch-close" aria-label="关闭破壳惊喜" onClick={onClose}><X size={20}/></button>
    <div className="hatch-sky">
      <span><Sparkles size={16} aria-hidden/>第 {stages[1].days} 个学习日</span>
      <HatchScene profile={profile} revealed={!opening}/>
    </div>
    <div className="hatch-letter">
      <div aria-live="polite" aria-atomic="true">
        <h2 id={title}>{opening ? "听，星蛋里有声音！" : skill
          ? <><Icon size={25} aria-hidden/>{chat ? "新技能 · 伙伴对话" : "新技能 · 萌芽变装"}</>
          : profile.name + "破壳啦！"}</h2>
        <p>{opening ? "咔嚓，咔嚓……是谁在敲门？" : !skill ? "谢谢你陪我长大！我偷偷学会了一个新本领。"
          : chat ? "我会说话啦！可以陪你聊学习，还会帮你把作业整理成清单。"
          : "我可以戴上小绿芽啦！到「成长与装扮」里，帮我试一试吧。"}</p>
      </div>
      {!skill ? <button type="button" className={opening ? "hatch-skip" : "primary-button"}
        onClick={() => setPhase(opening ? "friend" : "skill")}>
        {opening ? "跳过动画" : <><Gift size={21} aria-hidden/>揭晓神秘技能</>}
      </button> : <button type="button" className="primary-button" onClick={onTry ?? onClose}>
        {onTry ? chat ? "和伙伴聊聊" : "试试新装扮" : "我知道啦"}<ArrowRight size={20} aria-hidden/>
      </button>}
    </div>
  </dialog>;
}
