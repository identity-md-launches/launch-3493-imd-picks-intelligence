import type { Address } from "viem";
import { readLabels, type GameRef, type Purchase } from "./chain.ts";
import { fetchFinal, type Matchup } from "./espn.ts";
import { LEAGUES, type League } from "./leagues.ts";
import { labelsFor } from "./limits.ts";
import { fetchDelivered, gradeLeg, gradeParlay, legFor, tally, type Delivered, type Graded, type Leg, type Tally } from "./results.ts";

export type SettledLeg = { index: number; game: GameRef; league: League | undefined; label: string; leg: Leg | null; final: Matchup | null; graded: Graded };
export type Settled = { p: Purchase; delivered: Delivered | null; legs: SettledLeg[]; parlay: Graded; error?: string };

/**
 * Settles one purchase from verified data only: the onchain record, the result whose keccak-256
 * matches the onchain hash, and ESPN's final state of each game. Nothing is stored or edited by hand,
 * so every visitor computes the same record.
 */
export async function settle(contract: Address, p: Purchase, deployBlock: number | null): Promise<Settled> {
  let labels = labelsFor(p.id) ?? [];
  if (labels.length < p.games.length) labels = await readLabels(contract, p.id, deployBlock).catch(() => labels);
  let delivered: Delivered | null = null;
  let error: string | undefined;
  if (p.status === 2) {
    try {
      delivered = await fetchDelivered(p.uri, p.resultHash);
      if (!delivered.verified) { error = "The fetched result does not match the onchain hash, so it is not counted."; }
    } catch (e) {
      error = `The delivered result could not be fetched: ${(e as Error).message ?? e}`;
    }
  }
  const counted = delivered?.verified ? delivered.pick : null;
  const legs = await Promise.all(
    p.games.map(async (game, index): Promise<SettledLeg> => {
      const league = LEAGUES[game.league];
      const leg = legFor(counted, game.eventId, game.competitionId, index);
      const final = league ? await fetchFinal(league, game.eventId, game.competitionId, p.deliveredAt || p.paidAt) : null;
      const graded: Graded = p.status !== 2 || !counted
        ? { outcome: "pending", profit: null, decimal: null }
        : leg ? gradeLeg(leg, final, p.deliveredAt) : { outcome: "void", profit: 0, decimal: null, reason: "No pick returned for this game" };
      const label = labels[index] || final?.label || leg?.matchup || `${league?.name ?? "Game"} · ESPN ${game.eventId}`;
      return { index, game, league, label, leg, final, graded };
    }),
  );
  const parlay = p.status === 2 && counted ? gradeParlay(legs.map((l) => l.graded)) : { outcome: "pending" as const, profit: null, decimal: null };
  return { p, delivered, legs, parlay, error };
}

/** A pick stays sealed until its game starts, so the public record never gives away a paid analysis. */
export const revealed = (l: SettledLeg) => !!l.final && l.final.state !== "pre";

export type Record = { picks: Tally; parlays: Tally; bySport: { sport: string; t: Tally }[]; analyses: number };

export function buildRecord(items: Settled[]): Record {
  const counted = items.filter((s) => s.p.status === 2 && s.delivered?.verified && s.delivered.pick);
  const legs = counted.flatMap((s) => s.legs);
  const sports = new Map<string, Graded[]>();
  for (const l of legs) {
    const k = l.league?.sport ?? "Other";
    sports.set(k, [...(sports.get(k) ?? []), l.graded]);
  }
  return {
    picks: tally(legs.map((l) => l.graded)),
    parlays: tally(counted.map((s) => s.parlay)),
    bySport: [...sports.entries()].map(([sport, g]) => ({ sport, t: tally(g) })).sort((a, b) => b.t.total - a.t.total),
    analyses: counted.length,
  };
}
