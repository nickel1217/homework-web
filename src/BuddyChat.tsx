import { useEffect, useId, useRef, useState } from "react";
import { BookOpen, CalendarCheck, Coffee, Heart, Lightbulb, MessageCircleMore, NotebookPen, LockKeyhole, Send, Sparkles, Star, X } from "lucide-react";
import { companionProgress, type CompanionProfile } from "./companionLogic";
import { friends, StarFriend } from "./StarFriend";
import { askBuddy, type BuddyDraft, type BuddyConfig, type BuddyContext, type BuddyLine, type BuddyReply } from "./buddy";
import "./buddyChat.css";

export type ChatProps = { context: BuddyContext; config: BuddyConfig; onReview:(tasks:BuddyDraft[])=>void };
type Props = ChatProps & {profile: CompanionProfile};

export function BuddyChat({open,onOpen,onClose,...props}: Props & {open:boolean; onOpen:()=>void; onClose:()=>void}) {
  const {level,remaining}=companionProgress(props.profile.days.length);
  if (level===1) return <div className="buddy-lock"><LockKeyhole size={16}/>再学 {remaining} 天，破壳后解锁神秘技能</div>;
  return <>
    <button type="button" className="buddy-open" aria-haspopup="dialog" onClick={onOpen}>
      <MessageCircleMore size={19} aria-hidden/> 和我聊天 <span>AI</span>
    </button>
    {open && <Conversation {...props} onClose={onClose}/>}
  </>;
}

// The whole conversation lives in this dialog. Closing it drops the draft and
// all turns, and aborts the fetch even if the provider hasn't responded yet.
function Conversation({profile, context, config, onClose, onReview}: Props & {onClose: () => void}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const [lines, setLines] = useState<BuddyLine[]>([]);
  const [draft, setDraft] = useState("");
  const [recording,setRecording]=useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [reply, setReply] = useState<BuddyReply>();
  const [deadline, setDeadline] = useState<number>();
  const [seconds, setSeconds] = useState<number>();
  const species = profile.species ?? "rabbit";
  const {level} = companionProgress(profile.days.length);
  const mood = pending ? "think" : reply?.mood;
  const limit = reply?.remaining === 0 ? "今天的聊天次数用完啦，明天见！" :
    seconds === 0 ? "这次聊天时间到了，休息一会儿吧。" : "";
  const busy = !!pending || !!limit;
  const ideas = [
    {text: "先写什么好？", icon: CalendarCheck},
    {text: "我有点累了", icon: Coffee},
    {text: "夸夸我吧", icon: Heart},
    {text: context.wishGap == null || context.focus ? "看看我的进步" : "心愿还差几分？", icon: Star},
    ...(config.tutor === "off" ? [] : [{text: "帮我讲道题", icon: BookOpen}]),
    ...(config.fun && !context.focus ? [{text: "讲个小知识", icon: Lightbulb}] : []),
  ];

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => {
      request.current?.abort();
      node.close();
    };
  }, []);
  useEffect(() => {
    if (deadline == null) return;
    const interval = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSeconds(left);
      if (!left) window.clearInterval(interval);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [deadline]);
  useEffect(() => {
    if (!lines.length && !pending && !error) return;
    const box = scroll.current!;
    const showLatest = () => { box.scrollTop = box.scrollHeight; };
    showLatest();
    const resize = new ResizeObserver(showLatest);
    resize.observe(box);
    return () => resize.disconnect();
  }, [pending, lines, more, error]);

  async function send(value: string) {
    const message = value.trim();
    if (!message || busy || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const sentAt = Date.now();
    const ownDraft = value === draft;
    if (ownDraft) setDraft("");
    setPending(message);
    setMore(false);
    setError("");
    try {
      const result = await askBuddy(config, species, context, message, lines.slice(-4), controller.signal,profile.revision,recording);
      if (controller.signal.aborted) return;
      if (recording && result.tasks?.length) {
        onReview(result.tasks);
        onClose();
        return;
      }
      setLines(previous => [...previous, {role:"user", text:message}, {role:"assistant", text:result.text}]);
      setReply(result);
      if (result.seconds >= 0) {
        setDeadline(sentAt + result.seconds * 1000);
        setSeconds(result.seconds);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (ownDraft) setDraft(value);
        setError(cause instanceof Error ? cause.message : "这次没有收到回复，请稍后再试。");
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending("");
    }
  }

  function pick(text: string) {
    if (text === "帮我讲道题") {
      if (!draft.trim()) setDraft("我想知道这道题的思路：");
      setMore(false);
      input.current?.focus();
    } else void send(text);
  }

  return <dialog className="buddy-dialog" ref={dialog} aria-labelledby={title}
    onCancel={e => { e.preventDefault(); onClose(); }}>
    <header>
      <span key={lines.length + (pending ? 1 : 0)} className="buddy-face" data-mood={mood} style={{backgroundColor: friends[species].sky}}>
        <StarFriend species={species} level={level} outfit={profile.outfit} happy={mood === "smile" || mood === "cheer"}/>
      </span>
      <div>
        <h2 id={title}>{profile.name} <small>AI 伙伴</small></h2>
        <p>{reply && reply.remaining >= 0 ? "今日还可问 " + reply.remaining + " 次" : "每天 " + config.daily + " 次"} · {seconds == null
          ? "每次 " + config.minutes + " 分钟"
          : "还剩 " + Math.floor(seconds/60) + ":" + String(seconds % 60).padStart(2, "0")}</p>
      </div>
      <button className="icon-button" type="button" onClick={onClose} aria-label="关闭并清空对话"><X size={21}/></button>
    </header>
    <div className="buddy-scroll" ref={scroll}>
      {!lines.length && !pending && <div className="buddy-welcome">
        <StarFriend species={species} level={level} outfit={profile.outfit} happy/>
        <h3>{recording ? "今天有哪些作业？" : context.focus ? "专注时间，只聊学习哦！" : "今天想聊点什么？"}</h3>
        <p>{recording ? "写下科目和内容，我会整理成一份可修改的草稿。" : "我能陪你想办法，不能改积分或替你打卡。"}</p>
      </div>}
      <div role="log" aria-label="本次对话" className="buddy-log">
        {lines.map((line, i) => <p key={i} data-who={line.role}>
          <span className="sr-only">{line.role === "user" ? "我：" : "AI 伙伴："}</span>{line.text}
        </p>)}
        {pending && <>
          <p data-who="user">{pending}</p>
          <p className="buddy-thinking">{recording ? "正在整理作业" : "正在想一想"}<span aria-hidden><i/><i/><i/></span></p>
        </>}
      </div>
      {!recording && (!lines.length || more) && !pending && !limit && <div className="buddy-ideas" role="group" aria-label="快捷提问">
        {ideas.map(({text, icon:Icon}) => <button key={text} type="button" onClick={() => pick(text)}>
          <Icon size={19} aria-hidden/>{text}
        </button>)}
      </div>}
      {error && <p className="buddy-error" role="alert">{error}</p>}
      {limit && <p className="buddy-limit" role="status">{limit}</p>}
    </div>
    <footer>
      <div className="buddy-mode">
        <button type="button" aria-pressed={recording} disabled={busy} onClick={()=>{
          setRecording(!recording);setError("");setMore(false);input.current?.focus();
        }}><NotebookPen size={17}/>{recording?"退出记作业":"记作业"}</button>
        <span>{recording?"先整理草稿，确认后才添加到今天。":"只聊学习，或点左边整理今天的作业。"}</span>
      </div>
      <form onSubmit={e => { e.preventDefault(); void send(draft); }}>
        {!recording && !!lines.length && <button className="buddy-more" type="button" disabled={busy}
          aria-expanded={more} aria-label="快捷提问" onClick={() => setMore(!more)}><Sparkles size={20}/></button>}
        <textarea ref={input} rows={2} autoComplete="off" aria-label="给伙伴发消息" disabled={!!limit}
          readOnly={!!pending} value={draft} placeholder={recording ? "例：数学口算20题，语文读课文10分钟" : "说说你的想法…"} maxLength={200}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              void send(draft);
            }
          }}/>
        <button type="submit" className="primary-button" aria-label={recording?"整理作业草稿":"发送"} disabled={busy || !draft.trim()}><Send size={20}/></button>
      </form>
      <p>AI 也会出错。别发姓名、住址和密码。关闭后清空对话。</p>
    </footer>
  </dialog>;
}
