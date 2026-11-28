/** Browser-side spending limit, on top of the onchain self-exclusion. */
const KEY = "imd-picks:limits";
type Limits = { dailyMax: number; log: number[]; adult: boolean };

export function readLimits(): Limits {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Limits>;
    return { dailyMax: v.dailyMax ?? 3, log: v.log ?? [], adult: v.adult ?? false };
  } catch {
    return { dailyMax: 3, log: [], adult: false };
  }
}
export const writeLimits = (l: Limits) => localStorage.setItem(KEY, JSON.stringify(l));
export const usedToday = (l: Limits, now = Date.now()) => l.log.filter((t) => now - t < 86_400_000).length;
export function recordPurchase() {
  const l = readLimits();
  writeLimits({ ...l, log: [...l.log.filter((t) => Date.now() - t < 86_400_000), Date.now()] });
}

const LABELS = "imd-picks:labels";
const readLabelMap = (): Record<string, string[]> => {
  try { return JSON.parse(localStorage.getItem(LABELS) ?? "{}") as Record<string, string[]>; } catch { return {}; }
};
/** The buyer's own labels for a request, kept in this browser as a fast path before the onchain events load. */
export const rememberLabels = (id: string, labels: string[]) => {
  const m = readLabelMap();
  m[id] = labels;
  localStorage.setItem(LABELS, JSON.stringify(m));
};
export const labelsFor = (id: string): string[] | undefined => {
  const v = readLabelMap()[id];
  return Array.isArray(v) ? v : undefined;
};
