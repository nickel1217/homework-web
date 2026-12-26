import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChartNoAxesCombined, Check, ChevronLeft, ChevronRight, Circle, Clock3, Sparkles, Star, X } from "lucide-react";
import { Medallion } from "./Medallion";
import { localClock, midnightAfter } from "./studyLogic";
import { mondayOffset, monthStart, reviewDays, shiftDay, weeklyReport, weekStart, type ReviewData, type ReviewDay } from "./reviewLogic";
import "./learningReview.css";

const labels = { complete: "全部完成", partial: "部分完成", timed: "只记时间", empty: "休息或未记" };
const weekNames = ["一", "二", "三", "四", "五", "六", "日"];
const pretty = (date: string) => Number(date.slice(5, 7)) + " 月 " + Number(date.slice(8)) + " 日";
const signed = (n: number) => n > 0 ? "+" + n : String(n);

function DayDetails({ day, close }: { day: ReviewDay; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const points = day.ledger.reduce((sum, row) => sum + row.points, 0);
  return <dialog className="review-dialog" ref={ref} onCancel={close} aria-labelledby="review-detail-title">
    <header>
      <h3 id="review-detail-title">{pretty(day.date)} · 周{weekNames[mondayOffset(day.date)]}</h3>
      <button aria-label="关闭当天详情" onClick={close}><X size={20}/></button>
    </header>
    <div className="review-detail-body">
      <div className="review-detail-totals">
        <span>已记 <b>{day.minutes}</b> 分钟</span>
        <span>完成 <b>{day.completed}</b> 项</span>
        <span>积分 <b>{signed(points)}</b></span>
      </div>
      {day.suspicious && <p className="review-warning">有时段重叠或计时较长，请核对这天的记录。周报用时已略过这一天。</p>}
      <h4>学习时间轴</h4>
      {day.timeline.length ? <ol className="review-timeline">
        {day.timeline.map((span, index) => {
          const format = (time: number) => span.to - span.from < 60000
            ? new Date(time).toTimeString().slice(0, 8) : localClock(time);
          return <li key={index}>
            <time>{format(span.from)} – {span.to === midnightAfter(span.from) ? "24:00" : format(span.to)}</time>
            <span>{span.label}{span.estimated && <small>估算</small>}</span>
          </li>;
        })}
      </ol> : <p>{day.minutes ? "这天只保存了用时，没有具体的起止时间。" : "这天还没有保存计时。"}</p>}
      <h4>当天作业</h4>
      {day.work.length ? day.work.map(({ task, done }) => <div className="review-detail-line" key={task.id}>
        {done ? <Check size={18} color="#087758"/> : <Circle size={15}/>}
        <span>{task.category} · {task.title}</span>
        <small>{done ? task.totalSessionId ? "合并完成" : "已完成" : "当天未完成"}</small>
      </div>) : <p>这天没有单独记录作业。</p>}
      {day.badges.length > 0 && <>
        <h4>获得的勋章</h4>
        {day.badges.map(b => <div className="review-detail-line" key={b.id}>
          <Medallion icon={b.icon} level={b.level} size={38} unlocked/>{b.name}
        </div>)}
      </>}
      {day.ledger.length > 0 && <>
        <h4>积分变化</h4>
        {day.ledger.map(row => <div className="review-detail-line" key={row.id}>
          <span>{row.reason}</span><b>{signed(row.points)}</b>
        </div>)}
      </>}
    </div>
  </dialog>;
}

type Props = ReviewData & { onChooseDay?: (date: string) => void };

export function LearningReview({ tasks, exams, badges, ledger, today, deletedTaskIds, onChooseDay }: Props) {
  const [anchor, setAnchor] = useState("");
  const [opened, setOpened] = useState("");
  const data = useMemo(() => ({ tasks, exams, badges, ledger, today, deletedTaskIds }),
    [tasks, exams, badges, ledger, today, deletedTaskIds]);
  const date = anchor && anchor <= today ? anchor : today;
  const month = monthStart(date);
  const next = monthStart(month, 1);
  const start = weekStart(date);
  const days = useMemo(() => reviewDays(data, month, shiftDay(next, -1)), [data, month, next]);
  const report = useMemo(() => weeklyReport(data, start), [data, start]);
  const { now, difference } = report;
  const peak = Math.max(1, ...report.current.map(d => d.minutes));
  const monthLength = Number(shiftDay(next, -1).slice(-2));
  const selected = days.get(opened);
  const thisWeek = start === weekStart(today);
  function inspect(day: string) {
    setAnchor(day);
    setOpened(day);
    onChooseDay?.(day);
  }

  return <section className="learning-review">
    <section className="review-calendar app-panel shadow-soft">
      <header>
        <h2><CalendarDays size={21}/>学习日历</h2>
        <button className="review-today" onClick={() => setAnchor("")}>回到今天</button>
      </header>
      <div className="review-navigator">
        <button aria-label="上个月" onClick={() => setAnchor(monthStart(month, -1))}><ChevronLeft size={20}/></button>
        <strong aria-live="polite">{month.slice(0, 4)} 年 {Number(month.slice(5, 7))} 月</strong>
        <button aria-label="下个月" disabled={next > today} onClick={() => setAnchor(next)}><ChevronRight size={20}/></button>
      </div>
      <div className="review-month">
        {weekNames.map(d => <span key={d}>{d}</span>)}
        {Array.from({ length: mondayOffset(month) }, (_, i) => <i key={i}/>)}
        {Array.from({ length: monthLength }, (_, i) => {
          const key = shiftDay(month, i), day = days.get(key);
          if (!day) return <span className="review-future" key={key}>{i + 1}</span>;
          const desc = pretty(key) + "，" + labels[day.status] + "，" + day.minutes + " 分钟，" + day.badges.length + " 枚勋章";
          return <button key={key} data-status={day.status} aria-current={key === today ? "date" : undefined}
            data-selected={key === date} aria-label={desc} title={desc} onClick={() => inspect(key)}>
            {key === today ? "今" : i + 1}
            {day.badges.length > 0 && <Star size={12} aria-hidden="true" fill="#ffc546" color="#a05f09"/>}
          </button>;
        })}
      </div>
      <div className="review-legend">
        {Object.entries(labels).map(([key, text]) => <span key={key}><i data-status={key}/>{text}</span>)}
      </div>
      <p className="review-caption">点日期看作业、时间轴和积分。星星代表当天获得勋章。</p>
    </section>
    <section className="review-report app-panel shadow-soft">
      <header>
        <h2><ChartNoAxesCombined size={22}/>智能学习周报</h2>
        {!thisWeek && <button className="review-today" onClick={() => setAnchor("")}>本周</button>}
      </header>
      <div className="review-navigator">
        <button aria-label="上一周" onClick={() => setAnchor(shiftDay(start, -7))}><ChevronLeft size={20}/></button>
        <strong aria-live="polite">{pretty(start)} – {pretty(report.end)}</strong>
        <button aria-label="下一周" disabled={thisWeek} onClick={() => setAnchor(shiftDay(start, 7))}><ChevronRight size={20}/></button>
      </div>
      <div className="review-report-summary">
        <div><b>{now.learned}</b> 天<span>有学习记录</span></div>
        <div><b>{now.homework}</b> 项<span>已完成作业</span></div>
        <div><b>{now.timed.length ? now.average : "—"}</b> 分钟<span>计时日均</span></div>
      </div>
      <div className="review-bars" aria-label="本周已保存的学习分钟数">
        {weekNames.map((name, i) => {
          const day = report.current[i];
          const height = day && day.minutes > 0 ? Math.max(6, day.minutes / peak * 100) : 0;
          return <button key={name} disabled={!day} aria-label={day ? pretty(day.date) + "，已记录 " + day.minutes + " 分钟" : "周" + name + "，还没到"}
            onClick={() => inspect(day.date)}>
            <strong>{day?.minutes || "·"}</strong>
            <span><i style={{height: height + "%"}}/></span>
            周{name}
          </button>;
        })}
      </div>
      <p className="review-comparison">
        <Clock3 size={16}/>
        {difference == null ? "两周同期各有至少 2 天计时后，再比较日均用时。"
          : "计时日均" + (difference === 0 ? "与上周同期持平。" : "比上周同期" + (difference < 0 ? "少 " : "多 ") + Math.abs(difference) + " 分钟。")}
      </p>
      {report.notes.map(note => <p className="review-note" key={note}><Sparkles size={16}/>{note}</p>)}
      {report.flagged > 0 && <p className="review-warning">{report.flagged} 天有较长或重叠计时，未计入日均和学科比较。</p>}
    </section>
    {selected && <DayDetails day={selected} close={() => setOpened("")}/>}
  </section>;
}
