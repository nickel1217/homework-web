import type { CSSProperties, ReactNode } from "react";
import {
  BookOpen, CalendarDays, Camera, ChartNoAxesCombined, ChevronRight,
  ClipboardCheck, Clock3, Gift, Plus, Star,
} from "lucide-react";
import { localClock, studyMinutesOn } from "./studyLogic";
import { openingPlan } from "./taskSchedule";
import type { Subject, Task } from "./types";
import "./parentOverview.css";

type Props = {
  name: string;
  date: string;
  tasks: Task[];
  done: number;
  minutes: number;
  points: number;
  pendingRewards: number;
  subjects: Subject[];
  onPlans: () => void;
  onAdd: () => void;
  onScan: () => void;
  onStats: () => void;
  onRewards: () => void;
  onAI: () => void;
  aiPanel: ReactNode;
};

const statusLabels = {
  running: "进行中", paused: "已暂停", pending: "未开始", expired: "已过期", completed: "已完成",
};
const priority = { running: 0, paused: 1, pending: 2, expired: 3, completed: 4 };

function taskNote(task: Task, date: string) {
  const parts = [];
  if (task.id.startsWith("long:") && task.description) parts.push(task.description);
  const today = studyMinutesOn(task, date);
  if (today > 0) parts.push("今天已学 " + today + " 分钟");
  else if (task.totalSessionId) parts.push("已计入总时间");
  const multiDay = task.repeatType === "none" && task.endDate && task.endDate > task.startDate;
  const daily = multiDay ? openingPlan(task,date) : undefined;
  const plan = daily ?? task.plannedMinutes;
  if (plan && task.status !== "completed") {
    parts.push((multiDay && daily == null ? "总计划 " : "计划 ") + plan + " 分钟");
  }
  if (task.status === "completed" && task.endTime && Number.isFinite(Date.parse(task.endTime))) {
    parts.push(localClock(Date.parse(task.endTime)) + " 完成");
  } else if (multiDay && task.endDate) {
    parts.push(task.endDate === date ? "今天截止" : task.endDate.slice(5).replace("-", "/") + " 截止");
  }
  return parts.join(" · ") || task.assignmentType || "未设时长";
}

export function ParentOverview({
  name, date, tasks, done, minutes, points, pendingRewards, subjects,
  onPlans, onAdd, onScan, onStats, onRewards, onAI, aiPanel,
}: Props) {
  const dateText = new Date(date + "T12:00:00").toLocaleDateString("zh-CN", {
    month: "long", day: "numeric", weekday: "long",
  });
  const progress = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const visible = [...tasks].sort((a, b) => priority[a.status] - priority[b.status]).slice(0, 4);

  return <section className="family-digest" aria-label="家长学习简报">
    <div className="digest-summary app-panel shadow-soft">
      <header>
        <div>
          <p><CalendarDays size={16} aria-hidden/>{dateText}</p>
          <h2>{name || "小朋友"}的学习简报</h2>
        </div>
        <button type="button" className="digest-stats" onClick={onStats}>
          <ChartNoAxesCombined size={18} aria-hidden/>学习统计<ChevronRight size={16} aria-hidden/>
        </button>
      </header>
      <div className="digest-metrics">
        <div className="digest-progress">
          <svg viewBox="0 0 64 64" role="img" aria-label={tasks.length ? "今日完成率 " + progress + "%" : "未安排作业"}>
            <circle cx="32" cy="32" r="28" fill="none" stroke="var(--theme-soft)" strokeWidth="7"/>
            {progress > 0 && <circle cx="32" cy="32" r="28" fill="none" stroke="var(--theme-primary)" strokeWidth="7"
              strokeLinecap="round" transform="rotate(-90 32 32)" pathLength="100" strokeDasharray={progress + " 100"}/>}
            <text x="32" y="37" textAnchor="middle">{tasks.length ? progress + "%" : "—"}</text>
          </svg>
          <div><span>今日完成</span><strong>{done}<small>/ {tasks.length} 项</small></strong></div>
        </div>
        <div>
          <span><Clock3 size={17} aria-hidden/>学习时间</span>
          <strong>{minutes}<small>分钟</small></strong>
        </div>
        <button type="button" onClick={onRewards}>
          <span><Star size={17} aria-hidden/>可用积分<ChevronRight size={15} aria-hidden/></span>
          <strong>{points}<small>分</small></strong>
        </button>
        <button type="button" className={pendingRewards ? "digest-attention" : undefined} onClick={onRewards}>
          <span><Gift size={17} aria-hidden/>待兑现奖励<ChevronRight size={15} aria-hidden/></span>
          <strong>{pendingRewards}<small>份</small></strong>
        </button>
      </div>
    </div>

    <section className="digest-list app-panel shadow-soft">
      <header>
        <h3><BookOpen size={20} aria-hidden/>今日作业</h3>
        <button type="button" onClick={onPlans}>全部计划<ChevronRight size={16} aria-hidden/></button>
      </header>
      {visible.length ? <ul>
        {visible.map(task => {
          const subject = subjects.find(s => s.name === task.category);
          return <li key={task.id}>
            <span className="digest-subject" style={{"--subject": subject?.color ?? "#64748b"} as CSSProperties}>{task.category}</span>
            <div><h4>{task.title}</h4><p>{taskNote(task, date)}</p></div>
            <span className="digest-status" data-status={task.status}>{statusLabels[task.status]}</span>
          </li>;
        })}
      </ul> : <div className="digest-empty">
        <ClipboardCheck size={32} aria-hidden/>
        <p>{minutes ? "今天有学习记录，暂无分项作业。" : "今天还没有安排作业。"}</p>
      </div>}
      {tasks.length > visible.length && <button type="button" className="digest-all" onClick={onPlans}>
        在计划里查看全部 {tasks.length} 项<ChevronRight size={16} aria-hidden/>
      </button>}
    </section>

    <section className="digest-tools app-panel shadow-soft">
      <h3>快捷录入</h3>
      <div className="digest-actions">
        <button type="button" onClick={onScan}><Camera size={20} aria-hidden/>拍照录入</button>
        <button type="button" onClick={onAdd}><Plus size={20} aria-hidden/>添加作业</button>
      </div>
      <header>
        <h3>AI 伙伴</h3>
        <button type="button" onClick={onAI}>使用详情<ChevronRight size={16} aria-hidden/></button>
      </header>
      {aiPanel}
    </section>
  </section>;
}
