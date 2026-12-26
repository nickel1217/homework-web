import { useId } from "react";

// Each medallion has an enamel colour and a small two-tone emblem.
const emblems = {
  Medal: [218, <>
    <path d="M6 3h12l7 12-10 6zM42 3H30l-7 12 10 6z" />
    <circle cx="24" cy="29" r="15" fill="currentColor" />
    <path d="m24 18 3.3 6.7 7.4 1.1-5.4 5.2 1.3 7.4-6.6-3.5-6.6 3.5 1.3-7.4-5.4-5.2 7.4-1.1z" stroke="none" />
  </>],
  Star: [258, <>
    <path fill="currentColor" d="M21 5q3-6 6 0l5 10 11 1.6q6 1 1.5 5.5l-8 8 2 11q1 6-4.5 3L24 39l-10 5q-5.5 3-4.5-3l2-11-8-8Q-1 17 5 16.6L16 15Z" />
    <path d="m11 21 9-1.5 4-8" fill="none" stroke="white" strokeWidth="3.5" />
  </>],
  Clock: [177, <>
    <circle cx="24" cy="24" r="21" />
    <path d="M24 24V9a15 15 0 0 1 13 23Z" fill="currentColor" stroke="none" />
    <path d="M24 11v13l10 6" fill="none" strokeWidth="4.5" />
    <circle cx="24" cy="24" r="2" />
  </>],
  Trophy: [231, <>
    <path d="M14 10H3q0 16 13 16m18-16h11q0 16-13 16" fill="none" strokeWidth="5" stroke="white" />
    <path d="M20 29h8v9l7 3v3H13v-3l7-3Z" />
    <path d="M10 5h28q0 28-14 28T10 5Z" fill="currentColor" />
    <path d="M15 11q.5 8 3 11" fill="none" stroke="white" strokeWidth="3.5" />
  </>],
  Target: [348, <>
    <circle cx="22" cy="26" r="20" />
    <circle cx="22" cy="26" r="12" fill="none" strokeWidth="4" />
    <circle cx="22" cy="26" r="4.5" fill="currentColor" />
    <path d="M22 26 35 13" strokeWidth="4" />
    <path d="M32 16V9l8-8v7h7l-8 8Z" fill="currentColor" />
  </>],
  CalendarCheck: [146, <>
    <rect x="4" y="8" width="40" height="36" rx="6" />
    <path d="M4 19V14q0-6 6-6h28q6 0 6 6v5Z" fill="currentColor" />
    <path d="M14 3v9M34 3v9m-19 19 6 6 12-12" fill="none" strokeWidth="4.5" />
  </>],
  Rocket: [206, <>
    <path d="m13 16-7 2-5 10 13-1m18 8-2 7-10 5 1-13" fill="currentColor" />
    <path d="M11 24Q20 2 45 3q1 25-21 34Z" />
    <circle cx="31" cy="17" r="5.5" fill="currentColor" />
    <path d="m9 31 8 8Q14 45 2 46q1-12 7-15Z" stroke="none" fill="currentColor" />
  </>],
  BookOpen: [195, <>
    <path d="M2 12q12-4 22 3 10-7 22-3v30q-12-4-22 2-10-6-22-2Z" fill="currentColor" />
    <path d="M5 6q10-2 19 5 9-7 19-5v29q-10-2-19 6-9-8-19-6ZM24 11v30" />
    <path d="M31 8q3-2 6-2v17l-3-3-3 3Z" fill="currentColor" strokeWidth="1.5" />
  </>],
  Flame: [13, <>
    <path d="M23 2q-1 11-8 17l-2-7Q3 22 6 33q3 12 18 12t18-14q2-8-5-17l-3 7Q34 9 23 2Z" fill="currentColor" />
    <path d="M24 22q-1 5-6 10-5 10 6 11 12-1 7-11Z" stroke="none" />
  </>],
  Heart: [332, <>
    <path d="M24 44Q2 29 2 17C2 4 17 0 24 11 31 0 46 4 46 17q0 12-22 27Z" />
    <path fill="currentColor" strokeWidth="2" d="M24 15q1 8 10 9-9 1-10 10-1-9-10-10 9-1 10-9Z" />
  </>],
  Crown: [277, <>
    <path fill="currentColor" d="m2 11 12 10L24 4l10 17 12-10-6 30H8Z" />
    <path d="M8 34h32v7H8Zm16-15 5 6-5 5-5-5Z" />
  </>],
  Sparkles: [302, <>
    <path d="M19 7q1 17 17 19-16 2-17 19Q17 28 2 26 17 24 19 7Z" fill="currentColor" />
    <path d="M38 0q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10Zm1 31q1 7 8 8-7 1-8 8-1-7-8-8 7-1 8-8Z" stroke="none" />
  </>],
  Sunrise: [24, <>
    <path d="M24 4v6M9 10l4 5m26-5-4 5M2 24l5 1m39-1-5 1" stroke="white" strokeWidth="4" />
    <path d="M10 31a14 14 0 0 1 28 0Z" fill="currentColor" />
    <path d="M4 31h40M12 39h24" stroke="white" strokeWidth="4.5" />
  </>],
  Moon: [251, <>
    <path d="M22 4A21 21 0 1 0 44 29C29 35 15 21 22 4Z" fill="currentColor" />
    <path d="m35 3 3 7 8 2-6 5 1 8-6-4-7 4 2-8-6-5 8-2Z" strokeWidth="2" />
  </>],
  Pen: [337, <>
    <path d="m8 28 24-24q4-4 11 3 5 5 1 9L20 40 3 45Z" />
    <path d="m8 28 19-19 12 12-19 19Z" fill="currentColor" />
    <path d="M14 34 33 15M6 38l4 4" />
  </>],
  Calculator: [177, <>
    <rect x="7" y="2" width="34" height="44" rx="6" />
    <rect x="12" y="8" width="24" height="10" rx="2" fill="currentColor" />
    <path d="M13 27h6m-3-3v6m12-3h6m-20 8 4 4m0-4-4 4m14-4h6m-6 4h6" />
  </>],
  Globe: [199, <>
    <circle cx="24" cy="24" r="21" />
    <path d="M8 12h12l6 8-7 5v5l-8-2-7-8Zm15 31 1-7-6-7 6-5 13 3-5 9-5 7Zm19-25-6 2-6-7 6-5Z" fill="currentColor" />
  </>],
  Flask: [154, <>
    <path d="M17 5h14v14l12 19q3 6-4 6H9q-7 0-4-6l12-19Z" />
    <path d="M11 29q6-5 13-2t12 0l7 11q3 6-4 6H9q-7 0-4-6Z" fill="currentColor" />
    <path d="M14 5h20" strokeWidth="4.5" />
    <circle cx="22" cy="18" r="2" stroke="none" fill="currentColor" />
    <circle cx="18" cy="34" r="2.5" stroke="none" />
  </>],
  Camera: [318, <>
    <path d="M8 12h6l4-6h12l4 6h6q6 0 6 6v17q0 6-6 6H8q-6 0-6-6V18q0-6 6-6Z" />
    <circle cx="24" cy="26" r="10" fill="currentColor" />
    <path d="M19 25q1-4 5-4" stroke="white" fill="none" />
    <path d="M37 18h2" strokeWidth="4" />
  </>],
  Lightbulb: [34, <>
    <path d="M18 35c0-7-10-7-10-18a16 15 0 1 1 32 0c0 11-10 11-10 18Z" fill="currentColor" />
    <path d="M17 35h14v4q0 6-7 6t-7-6Z" />
    <path d="m18 19 6 6 6-6m-6 6v10" fill="none" />
    <path d="M14 15q1-5 6-6" fill="none" stroke="white" strokeWidth="4" />
  </>],
  Sprout: [139, <>
    <path d="M24 25Q21 2 46 3 46 28 24 25Z" fill="currentColor" />
    <path d="M23 29Q3 33 2 10q21-1 21 19Z" />
    <path d="M24 42V25l12-12M23 30 13 20" strokeWidth="3.5" fill="none" />
    <path d="M11 43h26" stroke="white" strokeWidth="4" />
  </>],
  Search: [186, <>
    <path d="m28 34 10 10q6 3 7-5L34 28Z" fill="currentColor" />
    <circle cx="20" cy="20" r="17" />
    <path d="M19 8q1 10 12 11-10 2-12 12Q18 21 8 19q10-1 11-11Z" fill="currentColor" strokeWidth="2" />
  </>],
  Planet: [267, <>
    <circle cx="24" cy="24" r="17" />
    <path d="M7 23C-13 42 34 19 37 13l-2-2c28-7-7 21-26 24Q-5 37 7 23Z" fill="currentColor" />
    <path d="M14 20q2-6 9-7" fill="none" stroke="currentColor" strokeWidth="4" />
  </>],
  Gem: [213, <>
    <path d="M10 7h28l8 12-22 25L2 19Z" />
    <path d="M24 7 14 19l10 25 10-25Z" fill="currentColor" />
    <path d="M3 19h42M10 7l4 12M38 7l-4 12" />
  </>],
  Mystery: [245, <>
    <path d="M12 15C12 0 36 0 36 15c0 9-12 8-12 16" stroke="white" fill="none" strokeWidth="8" />
    <circle cx="24" cy="42" r="4.5" stroke="none" />
  </>],
} as const;

// A numbered seal and rim distinguish levels even with a shared series icon.
const levelColors = [
  ["#075d44", "#55d89b", "#d1ffdf"],
  ["#8a3e17", "#ee985f", "#ffe4bd"],
  ["#465778", "#b9cde2", "#f6fcff"],
  ["#925108", "#ffb11d", "#fff7b4"],
  ["#075370", "#4adef2", "#dbfeff"],
  ["#613099", "#c292fd", "#f7e5ff"],
  ["#9a224e", "#ff728a", "#ffefaa"],
] as const;

export function Medallion({ icon, unlocked, size = 86, level }: {
  icon: string; unlocked: boolean; size?: number; level?: number;
}) {
  const id = useId();
  const [hue, emblem] = Object.hasOwn(emblems, icon) ? emblems[icon as keyof typeof emblems] : emblems.Medal;
  const tint = (light: number, muted: number) => `hsl(${hue} ${unlocked ? 78 : 32}% ${unlocked ? light : muted}%)`;
  const [edge, rim, gleam] = !unlocked ? ["#9caec6", "#cbd6e6", "#f5f9ff"]
    : level ? levelColors[level - 1] ?? levelColors[levelColors.length - 1]
    : ["#be6815", "#ffc128", "#fff39b"];

  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false"
      fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={`${id}-rim`} x1=".15" y1="0" x2=".85" y2="1">
          <stop stopColor={gleam} />
          <stop offset=".25" stopColor={rim} />
          <stop offset=".46" stopColor={gleam} />
          <stop offset=".7" stopColor={level ? rim : unlocked ? "#ff9c16" : "#acbdd1"} />
          <stop offset="1" stopColor={gleam} />
        </linearGradient>
        <radialGradient id={`${id}-face`} cx=".36" cy=".18" r=".87">
          <stop stopColor={tint(69, 95)} />
          <stop offset="1" stopColor={tint(43, 80)} />
        </radialGradient>
        <g id={`${id}-tail`}>
          <path d="m30 64 32 14-20 39-9-17-20 3Z" fill={tint(52, 71)} stroke={tint(34, 58)} strokeWidth="2" />
          <path d="m31 79-9 20 5-1 10-20m7 8-8 15 3 5 10-19" fill="white" opacity=".42" />
          <path d="m30 64 32 14-11 21q-15-3-29-17Z" fill={tint(24, 52)} opacity=".46" />
        </g>
      </defs>
      <use href={`#${id}-tail`} />
      <use href={`#${id}-tail`} transform="translate(120 0) scale(-1 1)" />
      <circle cx="60" cy="52" r="44" fill={edge} stroke={edge} strokeWidth="2" />
      <circle cx="60" cy="48" r="44" fill={`url(#${id}-rim)`} stroke={edge} strokeWidth="1.7" />
      <path d="M22 41a39 39 0 0 1 29-31M97 58a39 39 0 0 1-27 27" stroke="white" opacity=".8" strokeWidth="3" />
      <circle cx="60" cy="48" r="34.5" fill={`url(#${id}-face)`} stroke={edge} strokeWidth="2" />
      <circle cx="60" cy="48" r="32.5" stroke={gleam} strokeWidth="2" />
      <g transform="translate(36 24)" fill="white" color={unlocked ? "#ffe15e" : tint(78, 68)}
        stroke={tint(24, 40)} strokeWidth="2.7">
        {emblem}
      </g>
      {unlocked && <>
        <path d="M104 5q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11ZM9 52q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z" fill="#ffb31e" />
        <path d="M29 11q1 9 9 10-8 1-9 10-1-9-9-10 8-1 9-10Z" fill="white" />
        <circle cx="109" cy="75" r="3" fill={tint(56, 78)} />
      </>}
      {level !== undefined && <g transform="translate(60 94)">
        <circle r="16" fill={unlocked ? edge : "#536986"} stroke={gleam} strokeWidth="3" />
        <text y="7" textAnchor="middle" fontSize={level < 10 ? 21 : 17} fontWeight="900" fill="white">{level}</text>
      </g>}
    </svg>
  );
}
