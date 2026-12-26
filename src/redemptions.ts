import { isStudyTimestamp } from "./studyData.ts";
import type { PointLedger, Redemption, Reward } from "./types";

const marker = "@homework/ledger:v1:";
const text = (value: unknown): value is string =>
  typeof value === "string" && !/[\0\uD800-\uDFFF]/u.test(value);

export function validRedemption(value: unknown): value is Redemption {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return Object.keys(r).every(key => ["rewardId", "title", "icon", "cost", "status", "resolvedAt"].includes(key))
    && text(r.rewardId) && !!r.rewardId.trim() && text(r.title) && !!r.title.trim()
    && (r.icon === undefined || text(r.icon))
    && typeof r.cost === "number" && Number.isInteger(r.cost) && r.cost >= 0 && r.cost <= 2147483647
    && (r.status === "pending" ? r.resolvedAt === undefined
      : (r.status === "fulfilled" || r.status === "cancelled") && isStudyTimestamp(r.resolvedAt));
}

// Cancelling reverses the original debit in place. It never creates earned points.
export function validRedemptionRow({ type, points, redemption }: PointLedger): boolean {
  return redemption === undefined || (validRedemption(redemption)
    && (redemption.status === "cancelled" ? type === "adjust" && points === 0
      : type === "spend" && points === -redemption.cost));
}

type LedgerReason = Pick<PointLedger, "reason" | "redemption">;

// Existing ledger descriptions stay readable. Capture the reward on redemption:
// editing or removing it later must not change the title, icon or refund amount.
export function encodeLedgerReason({ reason, redemption }: LedgerReason): string {
  if (!redemption && !reason.startsWith(marker)) return reason;
  if (!redemption) return marker + JSON.stringify({ reason });
  const { rewardId, title, icon, cost, status, resolvedAt } = redemption;
  return marker + JSON.stringify({ reason, redemption: { rewardId, title, icon, cost, status, resolvedAt } });
}

export function decodeLedgerReason(raw: string): LedgerReason {
  const plain = { reason: raw };
  if (!raw.startsWith(marker)) return plain;
  try {
    const data = JSON.parse(raw.slice(marker.length));
    if (!text(data?.reason) || (data.redemption !== undefined && !validRedemption(data.redemption))
        || encodeLedgerReason(data) !== raw) return plain;
    return data;
  } catch {
    return plain;
  }
}

// A wish tracks the live spendable balance, not a second account or a reservation.
export function wishProgress(rewards: Reward[], points: number, wishId?: string) {
  const reward = rewards.find(r => r.id === wishId && r.enabled);
  if (!reward) return;
  const saved = Math.max(0, Math.min(points, reward.pointsCost));
  const gap = Math.max(0, reward.pointsCost - points);
  const percent = gap === 0 ? 100 : reward.pointsCost ? Math.floor(saved * 100 / reward.pointsCost) : 0;
  return { reward, saved, gap, percent };
}

export type RedemptionRow = PointLedger & { redemption: Redemption };

export function redemptionGroups(ledger: PointLedger[]) {
  const pending: RedemptionRow[] = [];
  const history: RedemptionRow[] = [];
  for (const row of ledger) {
    // Never infer pending orders from legacy spend reasons or free-text entries.
    if (!row.redemption || !validRedemptionRow(row)) continue;
    (row.redemption.status === "pending" ? pending : history).push(row as RedemptionRow);
  }
  pending.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  history.sort((a, b) => Date.parse(b.redemption.resolvedAt!) - Date.parse(a.redemption.resolvedAt!));
  return { pending, history };
}
