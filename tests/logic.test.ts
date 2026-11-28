// Run: npm test  (node --test with built-in TypeScript type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeScoreboard, safeLabel, fetchUpcoming, fetchFinal, ESPN } from "../src/lib/espn.ts";
import { LEAGUES } from "../src/lib/leagues.ts";
import { americanToDecimal, gradeLeg, gradeParlay, legFor, parsePickFile, resolveUri, tally } from "../src/lib/results.ts";
import { eventKeyOf, slipKeyOf } from "../src/lib/chain.ts";
import { orderSlip } from "../src/lib/slip.ts";
import { buildRecord } from "../src/lib/settle.ts";
import { MAX_GAMES } from "../src/lib/abi.ts";

const nba = LEAGUES[3], ufc = LEAGUES[0], atp = LEAGUES[9];
const team = (n: string, ha: string, extra = {}) => ({ homeAway: ha, team: { displayName: n, abbreviation: n.slice(0, 3).toUpperCase(), logo: "x.png" }, ...extra });

test("league table matches the contract order", () => {
  assert.deepEqual(LEAGUES.map((l) => l.path), ["mma/ufc", "hockey/nhl", "football/nfl", "basketball/nba", "baseball/mlb", "soccer/eng.1", "soccer/esp.1", "soccer/uefa.champions", "soccer/usa.1", "tennis/atp", "tennis/wta"]);
});

test("team game becomes one 'away at home' matchup", () => {
  const m = normalizeScoreboard({ events: [{ id: "401", date: "2030-01-01T00:00Z", status: { type: { state: "pre" } }, competitions: [{ id: "401", competitors: [team("New York Knicks", "home"), team("Boston Celtics", "away")], odds: [{ details: "NY -3.5" }] }] }] }, nba);
  assert.equal(m.length, 1);
  assert.equal(m[0].label, "Boston Celtics at New York Knicks");
  assert.equal(m[0].odds, "NY -3.5");
});

test("a UFC card yields one matchup per bout; tennis groupings are read", () => {
  const ath = (n: string) => ({ athlete: { displayName: n } });
  const card = normalizeScoreboard({ events: [{ id: "600", name: "UFC 330", date: "2030-01-01T00:00Z", competitions: [{ id: "1", competitors: [ath("José Aldo"), ath("B Fighter")] }, { id: "2", competitors: [ath("C"), ath("D")] }] }] }, ufc);
  assert.equal(card.length, 2);
  assert.equal(card[0].label, "Jose Aldo vs B Fighter");
  assert.equal(card[0].title, "UFC 330");
  const t = normalizeScoreboard({ events: [{ id: "9", groupings: [{ competitions: [{ id: "77", date: "2030-01-01T00:00Z", competitors: [ath("A"), ath("B")] }] }] }] }, atp);
  assert.equal(t[0].competitionId, "77");
});

test("labels only keep characters the contract accepts", () => {
  assert.equal(safeLabel('Atlético "Madrid" vs Brøndby!'), "Atletico Madrid vs Br ndby");
  assert.ok(safeLabel("x".repeat(300)).length <= 120);
  assert.match(safeLabel("Saint-Étienne (W) / Paris: 1.0, O'Neil & Co"), /^[A-Za-z0-9 .,'&\-()/:]+$/);
});

test("event key equals IMDPicks.eventKeyOf", () => {
  assert.equal(eventKeyOf(3, "401810001", "401810001"), "0x9783dab66e75a440ba9ca777626c1e2d94316f9fce19ee7a122967c24c9fa8c7");
});

test("leg grading: wins at American odds, losses, no bet, pending, voids", () => {
  const fin = { completed: true, start: "2030-01-01T00:00:00Z", competitors: [{ name: "Boston Celtics", short: "BOS", winner: true }, { name: "New York Knicks", short: "NY" }] };
  const before = Date.parse("2029-12-31T12:00:00Z") / 1000;
  assert.deepEqual(gradeLeg({ selection: "Boston Celtics", americanOdds: 150 }, fin, before), { outcome: "win", profit: 1.5, decimal: 2.5 });
  assert.equal(gradeLeg({ selection: "boston celtics", americanOdds: -200 }, fin, before).profit, 0.5);
  assert.deepEqual(gradeLeg({ selection: "New York Knicks", americanOdds: 120 }, fin, before), { outcome: "loss", profit: -1, decimal: 2.2 });
  assert.equal(gradeLeg({ selection: "No bet" }, fin, before).outcome, "no-bet");
  assert.equal(gradeLeg({ selection: "Boston Celtics" }, { completed: false, competitors: [] }, before).outcome, "pending");
  assert.equal(gradeLeg({ selection: "Boston Celtics" }, null, before).outcome, "pending");
  assert.equal(gradeLeg({ selection: "Boston Celtics" }, { completed: false, statusName: "STATUS_POSTPONED", competitors: [] }, before).outcome, "void");
  assert.equal(gradeLeg({ selection: "Draw", americanOdds: 250 }, { completed: true, competitors: [{ name: "A" }, { name: "B" }] }, before).outcome, "win");
  assert.equal(gradeLeg({ selection: "Somebody Else" }, fin, before).outcome, "void", "unmatched selection is void, never a win");
  const after = Date.parse("2030-01-01T00:30:00Z") / 1000;
  assert.equal(gradeLeg({ selection: "Boston Celtics", americanOdds: 150 }, fin, after).outcome, "void", "a pick delivered after the start never counts");
});

test("parlay grading and record tallies", () => {
  const w = (d: number) => ({ outcome: "win" as const, profit: d - 1, decimal: d });
  const L = { outcome: "loss" as const, profit: -1, decimal: 2 };
  const V = { outcome: "void" as const, profit: 0, decimal: null };
  const P = { outcome: "pending" as const, profit: null, decimal: 2 };
  const N = { outcome: "no-bet" as const, profit: 0, decimal: null };
  assert.equal(gradeParlay([w(2), w(1.5), N]).outcome, "win");
  assert.ok(Math.abs((gradeParlay([w(2), w(1.5)]).profit ?? 0) - 2) < 1e-9, "2.0 x 1.5 = 3.0 decimal, +2 units");
  assert.equal(gradeParlay([w(2), L, P]).outcome, "loss", "a loss settles it even with legs pending");
  assert.equal(gradeParlay([w(2), P]).outcome, "pending");
  assert.ok(Math.abs((gradeParlay([w(2), V]).profit ?? 0) - 1) < 1e-9, "voids drop out");
  assert.equal(gradeParlay([V, V]).outcome, "void");
  assert.equal(gradeParlay([N, N]).outcome, "no-bet");
  const t = tally([w(2.5), L, V, P, N]);
  assert.deepEqual([t.wins, t.losses, t.voids, t.pending, t.noBets], [1, 1, 1, 1, 1]);
  assert.equal(t.accuracy, 0.5);
  assert.equal(t.roi, 0.25);
  assert.equal(americanToDecimal(50), null, "invalid American odds are not invented into a price");
});

test("record: losses stay, by-sport split, unverified results excluded", () => {
  const leg = (sport: string, outcome: "win" | "loss") => ({ index: 0, game: { league: 0, eventId: "1", competitionId: "1" }, league: { ...LEAGUES[0], sport: sport as never }, label: "x", leg: null, final: null, graded: { outcome, profit: outcome === "win" ? 1 : -1, decimal: 2 } });
  const base = { p: { status: 2 } as never, parlay: { outcome: "loss" as const, profit: -1, decimal: null } };
  const ok = { verified: true, pick: { picks: [] }, analysis: null, files: [] };
  const rec = buildRecord([
    { ...base, delivered: ok, legs: [leg("NBA", "win"), leg("NHL", "loss")] },
    { ...base, delivered: { ...ok, verified: false }, legs: [leg("NBA", "win")] },
  ]);
  assert.equal(rec.analyses, 1);
  assert.equal(rec.picks.wins, 1);
  assert.equal(rec.picks.losses, 1);
  assert.equal(rec.parlays.losses, 1);
  assert.deepEqual(rec.bySport.map((s) => s.sport).sort(), ["NBA", "NHL"]);
});

test("Swarm legs match purchased games by id, then position", () => {
  const file = parsePickFile(JSON.stringify({ picks: [{ eventId: 9, competitionId: 9, selection: "A" }, { eventId: "7", competitionId: "7", selection: "B" }] }));
  assert.equal(legFor(file, "7", "7", 0)?.selection, "B");
  assert.equal(legFor(file, "5", "5", 0)?.selection, "A");
  assert.equal(parsePickFile("not json"), null);
  assert.equal(parsePickFile(JSON.stringify({ selection: "A" })), null, "a file without a picks array is not a parlay");
});

test("slip key: same games in any order give one key; 14 games fit", () => {
  const g = (league: number, id: string) => ({ league: LEAGUES[league], eventId: id, competitionId: id });
  const a = orderSlip([g(3, "401"), g(1, "402"), g(5, "403")]);
  const b = orderSlip([g(5, "403"), g(3, "401"), g(1, "402")]);
  assert.equal(a.slip, b.slip);
  const raw = slipKeyOf([eventKeyOf(3, "401", "401"), eventKeyOf(1, "402", "402")]);
  console.log("slipKey(NBA 401, NHL 402):", raw);
  const fourteen = orderSlip(Array.from({ length: 14 }, (_, i) => g(i % 11, String(900 + i))));
  assert.equal(fourteen.ordered.length, MAX_GAMES);
});

test("result URIs resolve to gateways or the plane", () => {
  assert.equal(resolveUri("ipfs://bafy/result.json")[0], "https://ipfs.io/ipfs/bafy/result.json");
  assert.equal(resolveUri("/intake-results/1")[0], "https://api.imd.fun/intake-results/1");
});

test("live: ESPN returns upcoming NBA games in the next 7 days", { skip: !process.env.LIVE }, async () => {
  const m = await fetchUpcoming(nba);
  assert.ok(m.length > 0, "no NBA games found");
  assert.ok(m.every((x) => x.state === "pre" && /^[A-Za-z0-9 .,'&\-()/:]+$/.test(x.label)));
  console.log("NBA upcoming:", m.length, "first:", m[0].label, m[0].start);
});

test("live: a finished NBA game settles from ESPN's summary", { skip: !process.env.LIVE }, async () => {
  let done;
  for (let back = 1; back <= 6 && !done; back++) {
    const d = new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
    const j = await (await fetch(`${ESPN}/basketball/nba/scoreboard?dates=${d}`)).json();
    done = normalizeScoreboard(j, nba).find((m) => m.completed);
  }
  assert.ok(done, "no finished NBA game in the last 6 days");
  const f = await fetchFinal(nba, done.eventId, done.competitionId);
  assert.ok(f && f.completed && f.competitors.some((c) => c.winner), "summary gives a final with a winner");
  const winner = f.competitors.find((c) => c.winner)!.name;
  assert.equal(gradeLeg({ selection: winner, americanOdds: -110 }, f, 0).outcome, "win");
  console.log("settled:", f.label, "winner", winner, f.statusName);
});
