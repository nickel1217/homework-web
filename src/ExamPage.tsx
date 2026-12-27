import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { BookOpen, ChartNoAxesCombined, Check, ClipboardList, Pencil, Plus, SlidersHorizontal, X } from "lucide-react";
import { ExamEditor } from "./ExamEditor";
import { ScoreTrend } from "./ScoreTrend";
import { examDraft, unset } from "./examBook";
import type { ExamRecord, Subject } from "./types";
import "./examBook.css";

type Props = {
  exams: ExamRecord[];
  subjects: Subject[];
  today: string;
  offline: boolean;
  onSave: (exam: ExamRecord, editing: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
};

const filters = [
  {key:"examType",label:"类别"},
  {key:"grade",label:"年级"},
  {key:"semester",label:"学期"},
] as const;
const clear = {examType:"",grade:"",semester:""};
const tone = (color?:string) => ({"--ink":color || "var(--theme-primary)"} as CSSProperties);
type Edit = {draft: ReturnType<typeof examDraft>; original?: ExamRecord};

function RecordLine({exam, color, onEdit}: {exam:ExamRecord; color?:string; onEdit:()=>void}) {
  const info = [exam.grade,exam.semester,exam.examType]
    .filter(tag=>tag && tag!==unset && !exam.examName.includes(tag)).join(" · ");
  const rank = [exam.classRank && "班级第 "+exam.classRank+" 名",exam.gradeRank && "年级第 "+exam.gradeRank+" 名"].filter(Boolean);
  return <li>
    <button className="mark-row" type="button" style={tone(color)} onClick={onEdit}
      aria-label={["修改成绩",exam.subject,exam.examName,exam.examDate,exam.score+" 分，满分 "+exam.totalScore,
        exam.averageScore!=null ? "平均分 "+exam.averageScore : "", ...rank].filter(Boolean).join("，")}>
      <time dateTime={exam.examDate}>{exam.examDate.slice(5).replace("-","/")}<small>{exam.examDate.slice(0,4)} 年</small></time>
      <span className="mark-subject">{exam.subject}</span>
      <span className="mark-title">{exam.examName}{info && <small>{info}</small>}</span>
      <span className="mark-number"><b>{exam.score}</b> / {exam.totalScore}</span>
      <span className="mark-detail">
        {exam.averageScore!=null && <span>平均分 {exam.averageScore}</span>}
        {rank.map(item=><span key={item}>{item}</span>)}
      </span>
      <span className="mark-edit"><Pencil size={17} aria-hidden/></span>
    </button>
  </li>;
}

export function ExamPage({exams,subjects,today,offline,onSave,onDelete}: Props) {
  const [edit,setEdit] = useState<Edit>();
  const [subject,setSubject] = useState("");
  const [trend,setTrend] = useState(false);
  const [filter,setFilter] = useState(clear);
  const [expanded,setExpanded] = useState(false);
  const [limit,setLimit] = useState(12);
  const [message,setMessage] = useState("");
  const hasFilter = Object.values(filter).some(Boolean);
  useEffect(()=>{
    if (!message) return;
    const timer=window.setTimeout(()=>setMessage(""),4000);
    return ()=>window.clearTimeout(timer);
  },[message]);
  const ordered = useMemo(()=>[...exams].sort((a,b)=>b.examDate.localeCompare(a.examDate)),[exams]);
  const names = new Set(exams.map(e=>e.subject));
  const choices = subjects.filter(s=>names.has(s.name));
  // Keep historical records visible even after importing a different subject list.
  for (const name of names) if (!choices.some(s=>s.name===name)) {
    choices.push({name,id:"history:"+name,color:"#64748b",showOnHome:false,sortOrder:choices.length});
  }
  const visible = ordered.filter(e=>(!subject || e.subject===subject) && filters.every(({key})=>!filter[key] || e[key]===filter[key]));

  function start(original?:ExamRecord) {
    const selected = [subject,ordered[0]?.subject].find(name=>subjects.some(s=>s.name===name));
    const draft = examDraft(selected || subjects[0]?.name || "",today,original);
    if (!original) {
      for (const {key} of filters) if (filter[key]) draft[key]=filter[key];
    }
    setMessage("");
    setEdit({draft,original});
  }

  function reset() {
    setSubject("");
    setFilter(clear);
    setLimit(12);
  }

  function checkCurrent() {
    const original=edit?.original;
    if (original && JSON.stringify(exams.find(e=>e.id===original.id))!==JSON.stringify(original)) {
      throw new Error("这条成绩已变更，请关闭后重新查看。");
    }
  }

  async function save(exam:ExamRecord) {
    checkCurrent();
    await onSave(exam,!!edit?.original);
    if (subject && subject!==exam.subject) setSubject("");
    if (filters.some(({key})=>filter[key] && filter[key]!==exam[key])) setFilter(clear);
    setMessage(exam.subject+" "+exam.score+" / "+exam.totalScore+(edit?.original ? " 已更新" : " 已保存"));
    setEdit(undefined);
  }

  async function remove() {
    checkCurrent();
    if (!edit?.original) return;
    await onDelete(edit.original.id);
    if (visible.length===1) reset();
    setMessage("已删除这条成绩");
    setEdit(undefined);
  }

  return <section className="marks" aria-label="成绩记录">
    <header className="marks-heading">
      <h2>成绩记录</h2>
      <button className="primary-button" type="button" onClick={()=>start()}><Plus size={20} aria-hidden/>记成绩</button>
    </header>
    <section className="marks-paper app-panel shadow-soft">
      <div className="marks-bar">
        <div className="mark-views" role="group" aria-label="成绩视图">
          <button type="button" aria-pressed={!trend} onClick={()=>setTrend(false)}>
            <ClipboardList size={18} aria-hidden/>记录
          </button>
          <button type="button" aria-pressed={trend} onClick={()=>setTrend(true)}>
            <ChartNoAxesCombined size={18} aria-hidden/>趋势
          </button>
        </div>
        {!!exams.length && <div className="mark-choices" role="group" aria-label="按科目查看">
          {[{name:"",id:"all",color:""},...choices].map(s=>
            <button type="button" key={s.id} aria-pressed={subject===s.name}
              onClick={()=>{setSubject(s.name);setLimit(12);}}>
              {s.name && <i style={{background:s.color}}/>}{s.name || "全部科目"}
            </button>)}
        </div>}
        {!!exams.length && <button type="button" className="mark-filter" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          <SlidersHorizontal size={17} aria-hidden/>筛选{hasFilter && " · "+Object.values(filter).filter(Boolean).length}
        </button>}
      </div>
      {!!exams.length && <div className="mark-options">
        {expanded && <div className="mark-filters">
          {filters.map(({key,label})=><label key={key}>{label}
            <select className="input" value={filter[key]} onChange={e=>{setFilter({...filter,[key]:e.target.value});setLimit(12);}}>
              <option value="">全部{label}</option>
              {[...new Set([...ordered.map(exam=>exam[key]),filter[key]])].map(val=>val && <option key={val}>{val}</option>)}
            </select>
          </label>)}
          <button type="button" onClick={()=>{setLimit(12);setFilter(clear);}}>清空筛选</button>
        </div>}

        {!expanded && hasFilter && <button type="button" className="mark-reset" onClick={()=>{setFilter(clear);setLimit(12);}}>
          {Object.values(filter).filter(Boolean).join(" · ")} <X size={16} aria-label="清空筛选"/>
        </button>}
      </div>}
      {message && <button type="button" className="mark-confirm" onClick={()=>setMessage("")}>
        <Check size={18} aria-hidden/><span role="status">{message}</span><X size={16} aria-label="关闭提示"/>
      </button>}
      {!visible.length ? <div className="marks-empty">
        <BookOpen size={42} aria-hidden/>
        <h3>{exams.length ? "没有符合条件的成绩" : "还没有成绩记录"}</h3>
        {exams.length ? <button type="button" className="secondary-button" onClick={reset}>查看全部成绩</button> :
          <p>点「记成绩」，选好科目，填个分数就能保存。</p>}
      </div> : trend ? <ScoreTrend exams={visible} subjects={choices} summaryOnly/> : <>
        <div className="marks-caption">
          <h3>{visible.length} 条成绩</h3><span>按考试日期从新到旧</span>
        </div>
        <div className="mark-header" aria-hidden="true">
          <span>日期</span><span>科目</span><span>考试</span><span>得分 / 满分</span><span>补充信息</span>
        </div>
        <ul>{visible.slice(0,limit).map(exam=>
          <RecordLine exam={exam} key={exam.id} onEdit={()=>start(exam)}
            color={choices.find(s=>s.name===exam.subject)?.color}/>)}</ul>
        {limit < visible.length && <button type="button" className="mark-more" onClick={()=>setLimit(limit+12)}>
          查看更多（还有 {visible.length-limit} 条）
        </button>}
      </>}
    </section>
    {edit && <ExamEditor {...{subjects,offline}} draft={edit.draft} editing={!!edit.original}
      onSave={save} onDelete={remove} onClose={()=>setEdit(undefined)}/>}
  </section>;
}
