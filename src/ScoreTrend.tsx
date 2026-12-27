import { useMemo, useState } from "react";
import { TrendingUp } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { buildScoreTrend, scoreTicks, type ScoreDay } from "./scoreTrendData";
import type { ExamRecord, Subject } from "./types";
import "./scoreTrend.css";

type Series = ReturnType<typeof buildScoreTrend>["series"];

function ScoreDetails({ row, series }: { row: ScoreDay; series: Series }) {
  return (
    <div className="trend-details" role="status">
      <time>{row.date}</time>
      {series.map(({ subject, index }) => {
        const result = row.scores[index];
        if (!result) return null;
        return (
          <div key={subject.id}>
            <strong>
              <i style={{ backgroundColor: subject.color }} />{subject.name}
              <span>{result.exams.length > 1 && "平均 "}{result.score} 分</span>
            </strong>
            {result.exams.map((exam) => (
              <small key={exam.id}>{exam.examName}　{exam.score}/{exam.totalScore}</small>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function deltaText(delta: number | null) {
  if (delta === null) return "首次";
  if (delta === 0) return "持平";
  return delta > 0 ? `+${delta}` : String(delta);
}

export function ScoreTrend({ exams, subjects, summaryOnly = false }: { exams: ExamRecord[]; subjects: Subject[]; summaryOnly?: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { rows, series } = useMemo(() => buildScoreTrend(exams, subjects), [exams, subjects]);
  const selected = series.find(({ subject }) => subject.id === selectedId);
  const shown = selected ? [selected] : series;
  const days = selected?.days ?? rows;
  const ticks = scoreTicks(days.flatMap((row) => shown.flatMap(({ index }) => row.scores[index]?.score ?? [])));
  const showYear = days[0]?.date.slice(0, 4) !== days.at(-1)?.date.slice(0, 4);
  const hasAverage = days.some((row) => shown.some(({ index }) => (row.scores[index]?.exams.length ?? 0) > 1));

  return (
    <section className="app-panel score-trend-card shadow-soft" aria-label="最近成绩趋势">
      <div className="trend-title">
        <h2><TrendingUp size={22} aria-hidden />最近成绩趋势</h2>
        {days.length > 0 && <span>百分制{hasAverage && " · 同日同科取平均"}</span>}
      </div>
      {days.length === 0 ? (
        <p className="trend-empty">{!exams.length ? "记录第一场考试后，就能在这里看到成绩。" : "暂无可显示的成绩，请检查首页科目设置。"}</p>
      ) : (
        <>
          <div className="trend-subjects" role="group" aria-label={summaryOnly ? "最新成绩和同科变化" : "最新成绩和同科变化，选择科目查看单科趋势"}>
            {!summaryOnly && series.length > 1 && (
              <button type="button" aria-pressed={!selected} onClick={() => setSelectedId(null)}>全部</button>
            )}
            {series.map(({ subject, date, latest, delta }) => {
              const focused = subject === selected?.subject;
              const summary = `${subject.name} ${date}，${latest.exams.length > 1 ? "平均" : ""}${latest.score} 分，${delta === null ? "首次记录" : "比上次 " + deltaText(delta)}`;
              const details = <>
                  <i style={{ backgroundColor: subject.color }} />
                  {subject.name}
                  <strong>{latest.score}</strong>
                  <small className={delta !== null && delta > 0 ? "trend-gain" : undefined}>{deltaText(delta)}</small>
              </>;
              return summaryOnly ? <span className="trend-result" key={subject.id} title={summary}>{details}</span> : (
                <button
                  type="button" key={subject.id} title={summary} aria-label={summary}
                  aria-pressed={focused} onClick={() => setSelectedId(focused ? null : subject.id)}
                >{details}</button>
              );
            })}
          </div>
          <div className="trend-plot">
            <ResponsiveContainer minWidth={0} initialDimension={{ width: 520, height: 220 }}>
              <LineChart data={days} margin={{ top: 12, right: 20, bottom: 0, left: 2 }} accessibilityLayer>
                <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
                <XAxis
                  dataKey="date" tickFormatter={(date: string) => date.slice(showYear ? 2 : 5)}
                  tickLine={false} axisLine={false} tickMargin={10} tick={{ fill: "#526178", fontSize: 12 }}
                  minTickGap={22} interval="preserveStartEnd" height={32}
                />
                <YAxis
                  domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} width={40}
                  tickLine={false} axisLine={false} tickMargin={10} tick={{ fill: "#526178", fontSize: 13 }}
                />
                <Tooltip
                  cursor={{ stroke: "var(--theme-primary)", strokeDasharray: "3 4" }}
                  isAnimationActive={false}
                  content={({ active, label }) => {
                    const row = active && days.find((day) => day.date === label);
                    return row ? <ScoreDetails row={row} series={shown} /> : null;
                  }}
                />
                {shown.map(({ subject, index }) => (
                  <Line
                    key={subject.id} name={subject.name} dataKey={`scores[${index}].score`}
                    stroke={subject.color} strokeWidth={3.5} type="monotone" connectNulls
                    dot={{ r: 4.5, strokeWidth: 3, fill: "white" }}
                    activeDot={{ r: 6, strokeWidth: 2 }} isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}
