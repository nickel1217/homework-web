import { badgeCategory, levelGoal, periodStart } from "./badgeRules.ts";
import { orderBadges } from "./badgeCatalog.ts";
import type { Badge } from "./types";

export function showcaseBadges(badges:Badge[]) {
  return badges.filter(b=>b.unlocked && b.showcaseAt)
    .sort((a,b)=>b.showcaseAt!.localeCompare(a.showcaseAt!) || a.id.localeCompare(b.id)).slice(0,3);
}

// A repeating challenge has one place on the wall, not 365 identical cards.
// Its latest award remains in the earned filter when a new goal opens.
export function badgeCollection(badges:Badge[], stats:Record<string,number>, today:string, pinned:string, parent:boolean) {
  const rules = badges.filter(b=>!b.seriesId);
  const history = new Map<string,Badge[]>();
  const latest:Badge[] = [];
  for (const b of orderBadges(badges,stats).earned) {
    const id = b.seriesId ?? b.id;
    const awards = history.get(id) ?? [];
    if (!awards.length) latest.push(b);
    awards.push(b);
    history.set(id,awards);
  }
  const targets:Badge[] = [];
  const active = new Set<string>();
  for (const rule of rules) {
    if (rule.unlocked || (rule.paused && !parent)) continue;
    let next = rule;
    if (rule.levels) {
      const number = Number(rule.lastAward ?? 0)+1;
      if (number > rule.levels.length) continue;
      next = levelGoal(rule,number);
    } else if (rule.period && rule.lastAward && rule.lastAward >= periodStart(rule.period,today)) continue;
    targets.push(next);
    active.add(rule.id);
  }
  const ordered = orderBadges([...targets,...latest],stats,pinned);
  const earned = ordered.earned;
  const all = [...ordered.targets,...earned.filter(b=>!active.has(b.seriesId ?? b.id))];
  const visible = new Set(all.map(b=>b.seriesId ?? b.id));
  const featured = ordered.featured;
  const mysteryCount = targets.filter(b=>badgeCategory(b)==="隐藏成就").length;
  return {rules,history,earned,all,targets:ordered.targets,featured,mysteryCount,total:visible.size};
}
