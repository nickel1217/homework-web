import { useId } from "react";
import { StarFriend, friends } from "./StarFriend";
import type { CompanionProfile } from "./companionLogic";
import "./hatchScene.css";

// Follow the egg's zigzag rim in StarFriend's 160 × 160 coordinate system.
// The same seam cuts both fragments and draws the glowing crack.
const seam = "M77 98L84 107L74 117L84 125L79 134L83 146";
const confetti = ["#ffbf2f", "#ff799d", "#30c7b4", "#9572fa", "#4eacff"];

export function HatchScene({ profile, revealed }: { profile: CompanionProfile; revealed: boolean }) {
  const id = useId();
  const species = profile.species ?? "rabbit";
  const palette = friends[species];
  const ref = (name: string) => `url(#${id}-${name})`;

  return <svg className="hatch-scene" data-revealed={revealed} viewBox="0 0 340 235"
    aria-hidden="true" focusable="false" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <radialGradient id={id+"-sky"}>
        <stop stopColor="#fff9b7"/>
        <stop offset=".57" stopColor={palette.sky}/>
        <stop offset="1" stopColor={palette.sky} stopOpacity="0"/>
      </radialGradient>
      <path id={id+"-spark"} d="M0-13Q1-1 11 0Q1 1 0 13Q-1 1-11 0Q-1-1 0-13Z"/>
      <g id={id+"-egg"}>
        <svg width="160" height="160"><StarFriend species={species} level={1}/></svg>
      </g>
      <clipPath id={id+"-left"}>
        <path d={seam+"H0V87H29L44 98L58 88Z"}/>
      </clipPath>
      <clipPath id={id+"-right"}>
        <path d={seam+"H160V87H131L112 98L95 88Z"}/>
      </clipPath>
    </defs>

    <ellipse cx="170" cy="119" rx="170" ry="116" fill={ref("sky")}/>
    <g transform="translate(170 117) rotate(-21)" fill="none" stroke={palette.suit}>
      <ellipse rx="153" ry="69" strokeOpacity=".29" strokeDasharray="3 7" strokeWidth="1.5"/>
      <ellipse rx="137" ry="61" strokeOpacity=".19"/>
      <circle cx="153" r="4" fill={palette.suit}/>
      <g transform="translate(-129 -37)">
        <circle r="11" fill={palette.suit} stroke="none"/>
        <path d="M-8-2C-47 5 46 5 8-2" stroke="#ffbd3a" strokeWidth="3"/>
      </g>
    </g>
    <g fill="#ffb62d">
      <use href={"#"+id+"-spark"} x="79" y="39"/>
      <use href={"#"+id+"-spark"} x="283" y="144"/>
      <use href={"#"+id+"-spark"} x="211" y="21" fill={palette.suit}/>
      <use href={"#"+id+"-spark"} x="71" y="148" fill="var(--theme-primary)"/>
      <circle cx="62" cy="93" r="3"/>
      <circle cx="296" cy="99" r="3"/>
    </g>
    <ellipse cx="170" cy="192" rx="62" ry="9" fill={palette.suit} opacity=".2"/>

    {!revealed && <g className="hatch-effects">
      <circle className="hatch-glow" cx="170" cy="140" r="91" fill="#fffbd7"/>
      {Array.from({length: 24}, (_, i) =>
        <g key={i} transform={`translate(170 137) rotate(${i * 15})`} fill={confetti[i%confetti.length]}>
          <g className="hatch-pop">
            {i%3===0 ? <circle cy="-109" r="3.5"/> :
              <rect x="-3" y={i%2 ? -124 : -92} width="6" height="12" rx="2"/>}
          </g>
        </g>)}
    </g>}

    <g transform="translate(80 28) scale(1.125)">
      <g className="hatch-friend">
        <svg width="160" height="160">
          <StarFriend species={species} level={2} outfit={profile.outfit} happy/>
        </svg>
      </g>
      {!revealed && <g className="hatch-egg">
        <use className="hatch-whole" href={"#"+id+"-egg"}/>
        <g className="hatch-crack" fill="none">
          <path d={seam} pathLength="1" stroke="#ffaa22" strokeWidth="7"/>
          <path d={seam} pathLength="1" stroke="white" strokeWidth="3.5"/>
        </g>
        {["left","right"].map(side =>
          <g key={side} className={"hatch-half hatch-"+side}>
            <use clipPath={ref(side)} href={"#"+id+"-egg"}/>
            <path d={seam} fill="none" stroke="#ffdb70" strokeWidth="2.5"/>
          </g>)}
      </g>}
    </g>
  </svg>;
}
