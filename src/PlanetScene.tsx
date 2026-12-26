import { useId } from "react";

export function PlanetScene({ className }: { className?: string }) {
  const id = useId();
  const primary = "var(--theme-primary)";
  const ink = "var(--theme-ink)";
  const tint = "var(--theme-soft-strong)";
  const suit = `url(#${id}-suit)`;

  return (
    <svg
      className={className}
      viewBox="0 0 360 180"
      aria-hidden="true"
      focusable="false"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={`${id}-suit`} x2=".35" y2="1">
          <stop offset=".55" stopColor="white" />
          <stop offset="1" stopColor={tint} />
        </linearGradient>
        <radialGradient id={`${id}-glass`} cx=".32" cy=".2" r=".86">
          <stop stopColor="#3e5787" />
          <stop offset=".75" stopColor="#1b2e57" />
          <stop offset="1" stopColor="#101e3e" />
        </radialGradient>
        <linearGradient id={`${id}-gold`} x2=".25" y2="1">
          <stop stopColor="#fff5a3" />
          <stop offset=".52" stopColor="#ffdc49" />
          <stop offset="1" stopColor="#ffa822" />
        </linearGradient>
        <clipPath id={`${id}-planet`}><circle r="28" /></clipPath>
        <path id={`${id}-spark`} d="M0 -10 Q1 -1 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -1 0 -10" />
      </defs>

      <path d="M8 129C49 145 89 128 77 111C63 92 29 146 103 151S258 161 341 43"
        stroke={primary} strokeOpacity=".38" strokeDasharray="4 6" strokeWidth="2" />
      <g fill={primary}>
        <use href={`#${id}-spark`} transform="translate(52 72) scale(.85)" />
        <use href={`#${id}-spark`} transform="translate(317 25) scale(.65)" />
        <circle cx="116" cy="158" r="3" />
        <circle cx="284" cy="55" r="2.5" />
      </g>
      <g fill="#ffb725">
        <use href={`#${id}-spark`} transform="translate(270 21) scale(1.2)" />
        <use href={`#${id}-spark`} transform="translate(138 129)" />
        <use href={`#${id}-spark`} transform="translate(332 148) scale(.8)" />
        <circle cx="29" cy="100" r="3" />
      </g>

      <g transform="translate(308 99) rotate(-23)">
        <ellipse rx="48" ry="10" stroke="#ffad2e" strokeWidth="6" />
        <circle r="28" fill={primary} />
        <g clipPath={`url(#${id}-planet)`}>
          <path d="M-30 -17 Q-15 -8 28 -12 M-34 14 Q-10 23 34 19" stroke={tint} strokeWidth="6" opacity=".55" />
          <circle cx="-10" cy="-14" r="32" fill="white" opacity=".2" />
          <path d="M-16 -14 Q-12 -20 -3 -21" stroke="white" strokeWidth="4" opacity=".85" />
        </g>
        <path d="M-48 0 A48 10 0 0 0 48 0" stroke="#ffd357" strokeWidth="6" />
        <path d="M-39 5 Q-28 10 -11 10" stroke="#fff4b6" strokeWidth="2" />
      </g>

      <g transform="rotate(-12 201 87)" stroke={ink} strokeWidth="2.5">
        {/* Boots, pack and outstretched sleeves */}
        <rect x="198" y="86" width="42" height="48" rx="12" fill={primary} />
        <path d="M178 121 162 142 Q157 149 167 156 Q176 163 182 156 L201 137 M206 138 221 163 Q227 169 238 162 Q247 156 241 148 L224 121" fill={suit} />
        <path d="M163 141 184 154 M217 157 238 144" stroke={primary} strokeWidth="6" />
        <path d="M222 101 Q241 91 255 106 Q263 115 255 122 Q249 127 241 119 L226 122Z" fill={suit} />
        <path d="M245 101 238 117" stroke={primary} strokeWidth="6" />
        <path d="M175 102 Q153 102 138 77 L119 86 Q135 125 173 124Z" fill={suit} />
        <path d="M144 86 126 97" stroke={primary} strokeWidth="7" />
        <path d="M121 88 Q111 83 112 73 L129 67 Q136 63 138 71 L138 79Z" fill="white" />

        {/* Rounded five-point star */}
        <path d="M111 28 Q115 20 120 28 L127 40 143 43 Q151 45 145 52 L134 63 136 79 Q137 86 130 83 L115 75 101 82 Q93 86 94 77 L97 62 86 51 Q79 44 89 42 L104 40Z"
          fill={`url(#${id}-gold)`} stroke="#e98a13" />
        <path d="M93 48 108 46 115 34" stroke="#fff9d8" strokeWidth="4" />
        <path d="M128 84 Q117 85 117 77 Q117 72 123 73 L130 75" fill="white" />
        <path d="M115 13V5 M96 21 91 14 M136 21 142 14" stroke="#f9aa17" strokeWidth="4" />

        {/* Spacesuit and its control panel */}
        <rect x="169" y="88" width="59" height="54" rx="20" fill={suit} />
        <path d="M171 128 Q196 138 226 128" stroke={primary} strokeWidth="5" />
        <rect x="181" y="111" width="29" height="20" rx="6" fill="white" strokeWidth="2" />
        <path d="M188 117 H203" stroke={primary} strokeWidth="3" />
        <circle cx="190" cy="124" r="2.5" fill="#ffb924" stroke="none" />
        <circle cx="199" cy="124" r="2.5" fill="#48caa6" stroke="none" />

        {/* Helmet and mirrored visor */}
        <rect x="139" y="15" width="116" height="93" rx="45" fill={suit} />
        <path d="M170 28 Q186 19 207 23" stroke={tint} strokeWidth="5" />
        <rect x="243" y="50" width="17" height="33" rx="8.5" fill={primary} />
        <path d="M252 57V69" stroke="white" strokeOpacity=".72" strokeWidth="4" />
        <rect x="147" y="35" width="92" height="62" rx="30" fill={`url(#${id}-glass)`} stroke="#172949" />
        <path d="M158 55 Q163 45 178 43 M185 43H190" stroke="#a1cbff" strokeOpacity=".74" strokeWidth="4.5" />
        <g stroke="none">
          <ellipse cx="166" cy="76" rx="7" ry="4" fill="#ff96ac" />
          <ellipse cx="215" cy="76" rx="7" ry="4" fill="#ff96ac" />
          <use href={`#${id}-spark`} transform="translate(220 51) scale(.57)" fill="white" />
        </g>
        <path d="M169 68 Q174 57 180 67 M201 67 Q206 57 212 68 M185 76 Q190 84 196 76"
          stroke="white" strokeWidth="3.8" />
      </g>
    </svg>
  );
}
