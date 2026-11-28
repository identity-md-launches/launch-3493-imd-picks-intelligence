import { eventKeyOf, slipKeyOf } from "./chain.ts";
import type { Matchup } from "./espn.ts";

/** Games go onchain sorted by event key, so the same set of games always has the same slip key. */
export function orderSlip<T extends Pick<Matchup, "league" | "eventId" | "competitionId">>(games: T[]) {
  const keyed = games.map((m) => ({ m, k: eventKeyOf(m.league.id, m.eventId, m.competitionId) }));
  keyed.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
  return { ordered: keyed.map((x) => x.m), slip: slipKeyOf(keyed.map((x) => x.k)) };
}
