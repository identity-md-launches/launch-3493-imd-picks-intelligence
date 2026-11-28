import { keccak256, type Hex } from "viem";
import { IMD_API } from "./config.ts";

/** One leg of the Swarm's answer, as the job body asks for it in artifacts/pick.json. */
export type Leg = {
  eventId?: string | number; competitionId?: string | number; league?: string; matchup?: string;
  market?: string; selection?: string; americanOdds?: number; probability?: number; confidence?: number;
  risk?: string; reasoning?: string; counterpoint?: string; sources?: string[];
};
export type Parlay = { legs?: number; combinedProbability?: number; combinedAmericanOdds?: number; risk?: string; summary?: string };
export type PickFile = { picks?: Leg[]; parlay?: Parlay; generatedAt?: string };
export type ResultFile = { name: string; path: string; url?: string; hash?: string; mediaType?: string };
export type Delivered = { verified: boolean; jobId?: string; pick: PickFile | null; analysis: string | null; files: ResultFile[] };

/** ipfs://CID/result.json through public gateways; a plane path through api.imd.fun. */
export function resolveUri(uri: string): string[] {
  if (uri.startsWith("ipfs://")) {
    const rest = uri.slice(7);
    return [`https://ipfs.io/ipfs/${rest}`, `https://dweb.link/ipfs/${rest}`, `https://cloudflare-ipfs.com/ipfs/${rest}`];
  }
  if (uri.startsWith("/")) return [`${IMD_API}${uri}`];
  return [uri];
}

async function firstOk(urls: string[]): Promise<Uint8Array> {
  let last: unknown = new Error("no URL");
  for (const u of urls) {
    try {
      const r = await fetch(u);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
      last = new Error(`${u}: ${r.status}`);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

export function parsePickFile(text: string | null): PickFile | null {
  if (!text) return null;
  try {
    const j = JSON.parse(text) as PickFile;
    return j && typeof j === "object" && Array.isArray(j.picks) ? j : null;
  } catch {
    return null;
  }
}

const cache = new Map<string, Promise<Delivered>>();

/** Fetches result.json, checks its keccak-256 against the hash the Intake wrote onchain, then the named files. */
export function fetchDelivered(uri: string, resultHash: Hex): Promise<Delivered> {
  const k = `${uri}|${resultHash}`;
  if (!cache.has(k)) cache.set(k, load(uri, resultHash));
  return cache.get(k)!;
}

async function load(uri: string, resultHash: Hex): Promise<Delivered> {
  const bytes = await firstOk(resolveUri(uri));
  const verified = keccak256(bytes).toLowerCase() === resultHash.toLowerCase();
  const result = JSON.parse(new TextDecoder().decode(bytes)) as { jobId?: string; files?: ResultFile[] };
  const files = result.files ?? [];
  const get = async (name: string) => {
    const f = files.find((x) => x.name === name || x.path?.endsWith(`/${name}.json`) || x.path?.endsWith(`/${name}.md`));
    if (!f) return null;
    const url = f.url ?? (result.jobId ? `${IMD_API}/jobs/${result.jobId}/result` : null);
    if (!url) return null;
    return new TextDecoder().decode(await firstOk([url]));
  };
  const [pickText, analysis] = await Promise.all([get("pick").catch(() => null), get("analysis").catch(() => null)]);
  return { verified, jobId: result.jobId, pick: parsePickFile(pickText), analysis, files };
}

// ---------------------------------------------------------------- grading

export type Outcome = "win" | "loss" | "void" | "pending" | "no-bet";
export type FinalState = {
  completed: boolean;
  /** ESPN status name, e.g. STATUS_FINAL, STATUS_POSTPONED, STATUS_CANCELED */
  statusName?: string;
  start?: string;
  competitors: { name: string; short?: string; winner?: boolean }[];
};
export type Graded = { outcome: Outcome; profit: number | null; decimal: number | null; reason?: string };

const VOID_STATUS = /POSTPONED|CANCELED|CANCELLED|ABANDONED|FORFEIT|SUSPENDED|NO_CONTEST|DELAYED/i;

export const isNoBet = (sel?: string) => {
  const s = (sel ?? "").trim().toLowerCase();
  return !s || s === "no bet" || s === "nobet" || s === "no-bet";
};

export function americanToDecimal(o: unknown): number | null {
  const n = Number(o);
  if (!Number.isFinite(n) || n === 0 || (n > -100 && n < 100)) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Moneyline grading of one leg against ESPN's final result.
 * deliveredAt (unix seconds) is when the prediction was written onchain: a leg whose game had
 * already started by then is void, so no pick made with hindsight can count.
 */
export function gradeLeg(leg: Leg, final: FinalState | null, deliveredAt: number): Graded {
  if (isNoBet(leg.selection)) return { outcome: "no-bet", profit: 0, decimal: null };
  const decimal = americanToDecimal(leg.americanOdds);
  if (!final) return { outcome: "pending", profit: null, decimal };
  if (final.start && deliveredAt > 0 && new Date(final.start).getTime() / 1000 <= deliveredAt) {
    return { outcome: "void", profit: 0, decimal, reason: "Delivered after the start" };
  }
  if (!final.completed) {
    if (final.statusName && VOID_STATUS.test(final.statusName)) return { outcome: "void", profit: 0, decimal, reason: "Game not played" };
    return { outcome: "pending", profit: null, decimal };
  }
  const sel = norm(leg.selection ?? "");
  const winner = final.competitors.find((c) => c.winner);
  const known = sel === "draw" || final.competitors.some((c) => norm(c.name) === sel || (c.short && norm(c.short) === sel));
  if (!known) return { outcome: "void", profit: 0, decimal, reason: "Selection does not name a competitor" };
  const won = winner ? norm(winner.name) === sel || (!!winner.short && norm(winner.short) === sel) : sel === "draw";
  if (won) return { outcome: "win", profit: decimal ? decimal - 1 : null, decimal };
  return { outcome: "loss", profit: -1, decimal };
}

/** A parlay of the legs that are not No bet: any loss loses it, voids drop out, all wins win it. */
export function gradeParlay(legs: Graded[]): Graded {
  const active = legs.filter((l) => l.outcome !== "no-bet");
  if (!active.length) return { outcome: "no-bet", profit: 0, decimal: null };
  if (active.some((l) => l.outcome === "loss")) return { outcome: "loss", profit: -1, decimal: null };
  if (active.some((l) => l.outcome === "pending")) return { outcome: "pending", profit: null, decimal: null };
  const live = active.filter((l) => l.outcome === "win");
  if (!live.length) return { outcome: "void", profit: 0, decimal: null, reason: "Every leg void" };
  const decimal = live.every((l) => l.decimal) ? live.reduce((p, l) => p * (l.decimal as number), 1) : null;
  return { outcome: "win", profit: decimal ? decimal - 1 : null, decimal };
}

export type Tally = {
  total: number; wins: number; losses: number; voids: number; pending: number; noBets: number;
  accuracy: number | null; roi: number | null; staked: number; profit: number;
};

/** Flat 1-unit stakes. ROI counts only settled wins and losses whose odds are known. */
export function tally(items: Graded[]): Tally {
  const t: Tally = { total: items.length, wins: 0, losses: 0, voids: 0, pending: 0, noBets: 0, accuracy: null, roi: null, staked: 0, profit: 0 };
  for (const g of items) {
    if (g.outcome === "win") t.wins++;
    else if (g.outcome === "loss") t.losses++;
    else if (g.outcome === "void") t.voids++;
    else if (g.outcome === "pending") t.pending++;
    else t.noBets++;
    if ((g.outcome === "win" || g.outcome === "loss") && g.profit !== null) {
      t.staked += 1;
      t.profit += g.profit;
    }
  }
  const settled = t.wins + t.losses;
  t.accuracy = settled ? t.wins / settled : null;
  t.roi = t.staked ? t.profit / t.staked : null;
  return t;
}

/** Matches the Swarm's legs to the purchased games by id, then by position. */
export function legFor(file: PickFile | null, eventId: string, competitionId: string, index: number): Leg | null {
  const picks = file?.picks ?? [];
  return (
    picks.find((p) => String(p.competitionId ?? "") === competitionId && String(p.eventId ?? "") === eventId) ??
    picks.find((p) => String(p.competitionId ?? p.eventId ?? "") === competitionId) ??
    picks[index] ??
    null
  );
}
