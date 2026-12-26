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
} as const;

export function Medallion({ icon, unlocked, size = 86 }: { icon: string; unlocked: boolean; size?: number }) {
  const id = useId();
  const [hue, emblem] = Object.hasOwn(emblems, icon) ? emblems[icon as keyof typeof emblems] : emblems.Medal;
  const tint = (light: number, muted: number) => `hsl(${hue} ${unlocked ? 78 : 32}% ${unlocked ? light : muted}%)`;
  const edge = unlocked ? "#be6815" : "#9caec6";
  const gleam = unlocked ? "#fff39b" : "#f5f9ff";

  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false"
      fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={`${id}-rim`} x1=".15" y1="0" x2=".85" y2="1">
          <stop stopColor={gleam} />
          <stop offset=".25" stopColor={unlocked ? "#ffc128" : "#cbd6e6"} />
          <stop offset=".46" stopColor={gleam} />
          <stop offset=".7" stopColor={unlocked ? "#ff9c16" : "#acbdd1"} />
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
    </svg>
  );
}
