import { useId } from "react";
import type { CompanionSpecies } from "./companionLogic";

export const friends = {
  rabbit: { name:"星云兔", light:"#fffdf8", fur:"#fff4e6", shade:"#ffc3ba", suit:"#9278fa", sky:"#f1ebff", pet:"耳朵痒痒，幸福得要飞啦！" },
  cat: { name:"橘子猫", light:"#fff1a8", fur:"#ffbf53", shade:"#f58331", suit:"#ff7259", sky:"#fff1d7", pet:"呼噜呼噜，最喜欢你摸摸头！" },
  panda: { name:"团子熊猫", light:"#ffffff", fur:"#fffdf4", shade:"#c1d6ec", suit:"#16b59c", sky:"#dff8ef", pet:"抱抱！分你一根脆竹笋。" },
  fox: { name:"枫叶狐", light:"#ffd596", fur:"#ff9058", shade:"#ec5143", suit:"#ef5b83", sky:"#ffe7e1", pet:"尾巴摇一摇，把好运送给你！" },
  dino: { name:"薄荷龙", light:"#b5fbe3", fur:"#63e2bc", shade:"#26ad9d", suit:"#269ad3", sky:"#d5f7f7", pet:"嗷呜！这是小龙的悄悄话。" },
  penguin: { name:"冰川企鹅", light:"#91caff", fur:"#5883e0", shade:"#4145a0", suit:"#458dff", sky:"#e4efff", pet:"扑扇扑扇，给你一个凉凉的抱抱！" },
} satisfies Record<CompanionSpecies,object>;

function Accessory({ outfit }: { outfit:string }) {
  switch (outfit) {
    case "sprout": return <g stroke="#157763" fill="#70ec9c">
      <path d="M80 43Q80 31 91 22Q82 24 80 31Q77 21 60 23Q61 38 80 37Z"/>
      <path d="M80 32Q83 16 100 15Q99 34 80 35Z"/>
    </g>;
    case "signal": return <>
      <path d="M77 40L82 17" strokeWidth="5"/>
      <path d="M83 6L88 14L98 15L90 22L92 31L83 26L74 31L76 21L69 14L79 13Z" fill="#ffd448"/>
    </>;
    case "goggles": return <g transform="rotate(-6 80 42)">
      <path d="M37 46Q80 36 123 46" strokeWidth="11" stroke="#bf531a"/>
      <rect x="43" y="31" width="74" height="23" rx="10" fill="#ffbf46"/>
      {[61,99].map(x => <g key={x}>
        <circle cx={x} cy="42" r="15" fill="#ffeec7"/>
        <circle cx={x} cy="42" r="11" fill="#66caf5"/>
        <path d={`M${x-5} 44l7-8`} stroke="white" strokeWidth="4"/>
      </g>)}
    </g>;
    case "planet": return <g transform="translate(82 27) rotate(-20)">
      <circle r="17" fill="#8d7afb"/>
      <path d="M-12 -6L-4 -11" stroke="#c6c8ff" strokeWidth="5"/>
      <path d="M-17 -4C-55 6 -2 16 26 6Q39 1 17 -4" fill="none" stroke="#efa31c" strokeWidth="7"/>
      <path d="M-17 -4C-55 6 -2 16 26 6Q39 1 17 -4" fill="none" stroke="#ffe174" strokeWidth="4"/>
    </g>;
    case "crown": return <g transform="rotate(7 80 28)" stroke="#a55411">
      <path d="M59 41L54 15L69 24L80 7L91 24L106 15L101 41Z" fill="#ffd33e"/>
      <rect x="58" y="36" width="44" height="8" rx="4" fill="#ffec8b" />
      <path d="M80 19L86 26L80 33L74 26Z" fill="#f65b74" strokeWidth="1.8"/>
    </g>;
    default: return null;
  }
}


type ArtProps = {
  species: CompanionSpecies;
  level: number;
  outfit?: string;
  happy?: boolean;
  munch?: boolean;
};

function Ears({species,fur}:{species:CompanionSpecies;fur:string}) {
  switch (species) {
    case "rabbit": return <>
      <path d="M49 55Q21 -3 44 6Q60 11 66 46M92 46Q116 -8 127 12Q134 23 111 58" fill={fur}/>
      <path d="M44 20L53 42M117 20L105 43" stroke="#ffaab2" strokeWidth="8"/>
    </>;
    case "cat": return <g fill={fur}>
      <path d="M30 64Q22 5 36 14L70 39M130 64Q138 5 124 14L90 39"/>
      <path d="M37 47L36 26L56 42M123 47L124 26L104 42" fill="#ff9892" stroke="none"/>
    </g>;
    case "fox": return <g fill={fur}>
      <path d="M40 70Q20 55 18 13Q19 6 30 11Q59 21 67 43M120 70Q140 55 142 13Q141 6 130 11Q101 21 93 43"/>
      <path fill="#594263" d="M19 30Q12 1 31 12L41 18Q24 17 19 30M141 30Q148 1 129 12L119 18Q136 17 141 30Z"/>
      <path d="M44 53Q31 43 29 26L56 45M116 53Q129 43 131 26L104 45" fill="#ffeed2" stroke="none"/>
    </g>;
    case "panda": return <>{[38,122].map(x=><g key={x}>
      <circle cx={x} cy="35" r="21" fill="#41446b"/>
      <circle cx={x} cy="35" r="12" fill="#ffa9ae"/>
    </g>)}</>;
    case "dino": return <>
      <path d="M40 51Q24 46 22 29L43 30Q42 13 52 17L72 42M120 51Q136 46 138 29L117 30Q118 13 108 17L88 42" fill={fur}/>
      <path d="M60 41Q65 11 79 5Q91 15 95 40Z" fill="#ffb844"/>
    </>;
    case "penguin": return <path d="M58 42Q34 -4 71 21Q79 -10 90 21Q128 -2 103 40" fill={fur}/>;
  }
}

const ink = "#302b58";
function Face({species,happy,munch}: Pick<ArtProps,"species"|"happy"|"munch">) {
  const panda = species==="panda";
  const whiskers = species==="cat";
  return <>
    <g stroke="none">
      {species==="fox" && <path d="M34 65Q55 48 80 79Q105 48 126 65Q126 100 93 99H67Q34 100 34 65" fill="#fff8df"/>}
      {species==="penguin" && <path d="M36 73Q39 38 63 48Q75 52 80 64Q94 36 113 50Q132 67 116 89Q101 104 59 98Q37 94 36 73" fill="white"/>}
      {whiskers && <>
        <path d="M60 41L64 53M80 39V53M100 41L96 53" stroke="#ce5e2d" strokeWidth="7"/>
        <ellipse cx="80" cy="85" rx="21" ry="14" fill="#fff5d9"/>
      </>}
      {species==="dino" && <>
        <ellipse cx="80" cy="83" rx="23" ry="15" fill="#c9ffcf"/>
        <path d="M73 73v1M87 73v1" stroke="#348670" strokeWidth="4"/>
      </>}
      {panda && [58,102].map(x=><ellipse key={x} cx={x} cy="69" rx="15" ry="17" fill="#343856" transform={"rotate("+(x===58?27:-27)+" "+x+" 69)"}/>)}
      {[48,112].map(x=><ellipse key={x} cx={x} cy="81" rx="7" ry="4" fill="#ff98a0"/>)}
    </g>
    <g className={happy ? undefined : "friend-eyes"}>
      {happy ? <path d="M52 72Q59 59 66 72M94 72Q101 59 108 72" stroke={panda?"white":ink} strokeWidth="4.5"/> :
        [59,101].map(x=><g key={x}>
          <ellipse cx={x} cy="69" rx="6" ry="8" stroke={panda?"white":"none"} strokeWidth="1.6" fill={panda?"#161331":ink}/>
          <circle cx={x-1.3} cy="66" r="2.3" fill="white" stroke="none"/>
        </g>)}
    </g>
    {whiskers && <path d="M31 76L43 77M32 87L43 84M129 76L117 77M128 87L117 84" strokeWidth="2.5"/>}
    {species==="penguin" ? <path d={munch?"M68 78Q80 62 92 78Q80 97 68 78Z":"M69 77Q80 66 91 77Q80 88 69 77Z"} fill="#ffbd37" strokeWidth="2.5"/> : <>
      {(panda || whiskers || species==="fox") && <path d="M75 74Q80 72 85 74Q80 82 75 74Z" fill={ink} strokeWidth="2"/>}
      {munch ? <ellipse cx="80" cy="84" rx="5" ry="4.5" fill="#ff8a98" strokeWidth="2.5"/> :
        <path d={whiskers?"M69 80Q74 89 80 80Q86 89 91 80":"M74 81Q80 88 86 81"} strokeWidth="3"/>}
    </>}
  </>;
}

export function StarFriend({ species, level, outfit = "plain", happy = false, munch }: ArtProps) {
  const id = useId();
  const egg = level === 1;
  const suit = level >= 3;
  const palette = friends[species];
  const fur = "url(#" + id + "-fur)";
  const shell = "url(#" + id + "-shell)";
  const gold = "url(#" + id + "-gold)";
  const paw = species==="panda" ? "#41446b" : fur;
  return <svg className="star-friend" data-species={species} viewBox="0 0 160 160" aria-hidden="true" focusable="false"
    strokeLinecap="round" strokeLinejoin="round" fill="none">
    <defs>
      <radialGradient id={id+"-fur"} cx=".35" cy=".25" r=".8">
        <stop offset="0" stopColor={palette.light}/><stop offset=".65" stopColor={palette.fur}/><stop offset="1" stopColor={palette.shade}/>
      </radialGradient>
      <linearGradient id={id+"-shell"} x2=".35" y2="1">
        <stop stopColor={palette.sky}/><stop offset=".6" stopColor={palette.suit}/><stop offset="1" stopColor="#5145b7"/>
      </linearGradient>
      <linearGradient id={id+"-gold"} x2=".6" y2="1">
        <stop stopColor="#fffbad"/><stop offset=".54" stopColor="#ffdb4f"/><stop offset="1" stopColor="#ffa12c"/>
      </linearGradient>
      <path id={id+"-spark"} d="M0-12 Q1-1 10 0 Q1 1 0 12 Q-1 1-10 0 Q-1-1 0-12Z"/>
    </defs>
    <ellipse cx="80" cy="146" rx="45" ry="7" fill="var(--theme-primary)" opacity=".14"/>
    <use href={"#"+id+"-spark"} transform="translate(13 63)" fill="#ffaf27"/>
    <use href={"#"+id+"-spark"} transform="translate(146 17) scale(.7)" fill="var(--theme-primary)"/>
    <use href={"#"+id+"-spark"} transform="translate(142 113) scale(.78)" fill="#ffaf27"/>
    <g className="star-friend-body" stroke={ink} strokeWidth="3.5">
      {egg ? <>
        <g transform="translate(6 3) scale(.925 .94)"><Ears species={species} fur={fur}/></g>
        <path d="M80 23C115 23 130 66 130 94Q130 142 80 142Q30 142 30 94C30 66 45 23 80 23Z" fill={fur}/>
        <path d="M53 46Q60 35 75 32" stroke="white" opacity=".65" strokeWidth="5"/>
        <g transform="translate(0 -3)"><Face species={species} happy={happy} munch={munch}/></g>
        <path d="M29 87L44 98L58 88L77 98L95 88L112 98L131 87Q134 142 80 142Q26 142 29 87Z" fill={shell}/>
        <path d="M31 105C-4 122 44 138 115 117Q172 100 132 96" stroke="#c36827" strokeWidth="9"/>
        <path d="M31 105C-4 122 44 138 115 117Q172 100 132 96" stroke="#ffdf70" strokeWidth="5"/>
        <path d="M85 101L92 112L106 114L96 124L98 137L85 131L73 137L75 123L65 114L79 112Z" fill={gold} strokeWidth="2.5"/>
      </> : <>
        {species==="fox" && <path d="M98 126Q114 88 136 91L151 71Q164 128 121 132Z" fill={fur}/>}
        {species==="cat" && <path d="M106 130Q152 122 142 96" stroke="#e68231" strokeWidth="12"/>}
        <Ears species={species} fur={fur}/>
        {level >= 5 && <path d="M71 95Q57 78 8 77Q8 96 27 100Q21 113 45 119L79 132L124 128Q148 119 141 109Q156 98 152 81Q129 81 89 98Z" fill={level === 6 ? gold : shell}/>}
        {level >= 4 && <rect x="33" y="84" width="94" height="48" rx="18" fill="var(--theme-primary)"/>}
        <path d="M54 116Q34 139 51 144Q64 149 72 132M106 116Q126 139 109 144Q96 149 88 132" fill={suit ? shell : paw}/>
        <rect x="48" y="82" width="64" height="55" rx="25" fill={suit ? "#eff9ff" : fur}/>
        {suit && <path d="M49 118Q80 130 111 118" stroke="var(--theme-primary)" strokeWidth="6"/>}
        <path d="M56 96Q23 83 23 103Q23 116 49 115M105 96Q137 80 139 100Q139 117 110 115" fill={paw}/>
        <path d="M45 93Q78 113 115 94L113 105Q80 123 47 106Z" fill={level >= 4 ? "#fd6b77" : shell}/>
        <path d="M80 99L85 108L96 109L88 117L89 127L80 122L71 127L72 117L64 109L75 108Z" fill={gold} strokeWidth="2.4"/>
        {suit && <>
          <rect x="24" y="29" width="112" height="78" rx="39" fill={level === 6 ? gold : "#ddedff"}/>
          <path d="M26 57V78M134 57V78" stroke={ink} strokeWidth="19"/>
          <path d="M26 57V78M134 57V78" stroke={level === 6 ? "#fad249" : "var(--theme-primary)"} strokeWidth="13"/>
        </>}
        <rect x="32" y="36" width="96" height="65" rx="32" fill={fur} strokeWidth={suit ? 2.5 : 3.5}/>
        <Face species={species} happy={happy} munch={munch}/>
        <Accessory outfit={outfit}/>
      </>}
    </g>
  </svg>;
}
