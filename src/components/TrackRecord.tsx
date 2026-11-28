import { useEffect, useMemo, useState } from "react";
import { picksAbi } from "../lib/abi.ts";
import { publicClient, readPurchase } from "../lib/chain.ts";
import type { Deployment } from "../lib/config.ts";
import { errText, pct, signed } from "../lib/format.ts";
import type { Tally } from "../lib/results.ts";
import { buildRecord, settle, type Settled } from "../lib/settle.ts";
import { Analysis, OutcomeBadge } from "./Analysis.tsx";

const PAGE = 100;
const STATUS = ["", "Swarm researching", "Delivered", "Failed, refundable", "Refunded, no prediction"];

const rate = (v: number | null) => (v === null ? "n/a" : pct(v));
const roi = (v: number | null) => (v === null ? "n/a" : `${signed(v * 100)}%`);

/** Public, read-only, computed in every visitor's browser from Ethereum, the verified results and ESPN finals. */
export function TrackRecord({ deployment }: { deployment: Deployment }) {
  const [items, setItems] = useState<Settled[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const contract = deployment.address;

  useEffect(() => {
    if (!contract) return;
    (async () => {
      const n = Number(await publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchaseCount" }));
      setTotal(n);
      const out: Settled[] = [];
      for (let off = 0; off < n; off += PAGE) {
        const ids = await publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchaseIds", args: [BigInt(off), BigInt(PAGE)] });
        const ps = await Promise.all(ids.map((id) => readPurchase(contract, id)));
        out.push(...(await Promise.all(ps.map((p) => settle(contract, p, deployment.deployBlock)))));
        setItems([...out].reverse());
      }
      if (n === 0) setItems([]);
    })().catch((e) => setError(errText(e)));
  }, [contract, deployment.deployBlock]);

  const rec = useMemo(() => buildRecord(items ?? []), [items]);
  const loading = !!contract && !items && !error;

  return (
    <section className="page stack" aria-labelledby="rec-h">
      <div className="page-intro">
        <h1 id="rec-h" className="page-h">Swarm track record</h1>
        <p className="lede">Every analysis ever bought, wins and losses alike, settled against ESPN's final results.</p>
      </div>
      <div className="stats" aria-busy={loading}>
        <Stat k="Analyses delivered" v={String(rec.analyses)} />
        <Stat k="Pick accuracy" v={rate(rec.picks.accuracy)} sub={`${rec.picks.wins} won · ${rec.picks.losses} lost`} />
        <Stat k="Parlay success" v={rate(rec.parlays.accuracy)} sub={`${rec.parlays.wins} of ${rec.parlays.wins + rec.parlays.losses} settled`} />
        <Stat k="Pick ROI" v={roi(rec.picks.roi)} sub="Flat 1 unit at the Swarm's odds" />
        <Stat k="Parlay ROI" v={roi(rec.parlays.roi)} sub="1 unit per parlay" />
        <Stat k="Voids · pending" v={`${rec.picks.voids} · ${rec.picks.pending}`} sub={`${rec.picks.noBets} no bet`} />
      </div>
      {!contract && <p className="note">The IMD PICKS contract is not deployed yet, so there are no predictions to show. This record fills in from Ethereum as analyses are bought and games finish. No sample data is shown.</p>}
      {loading && <p className="muted" role="status">Reading {total ?? "all"} analyses from Ethereum and settling them against ESPN…</p>}
      {error && <p className="note err" role="alert">{error}</p>}

      {rec.bySport.length > 0 && (
        <div className="card">
          <h2>By sport</h2>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Sport</th><th scope="col">Picks</th><th scope="col">Won</th><th scope="col">Lost</th><th scope="col">Void</th><th scope="col">Pending</th><th scope="col">Accuracy</th><th scope="col">ROI</th></tr></thead>
              <tbody>{rec.bySport.map(({ sport, t }) => <SportRow key={sport} sport={sport} t={t} />)}</tbody>
            </table>
          </div>
        </div>
      )}

      {items && items.length > 0 && (
        <div className="card">
          <h2>Every prediction</h2>
          <ol className="ledger">
            {items.map((s) => (
              <li key={s.p.id}>
                <button className="ledger-row" aria-expanded={open === s.p.id} onClick={() => setOpen(open === s.p.id ? null : s.p.id)}>
                  <span className="ledger-main">
                    <span>{s.p.gameCount} {s.p.gameCount === 1 ? "game" : "games"} · {s.legs.map((l) => l.league?.sport).filter((v, i, a) => v && a.indexOf(v) === i).join(", ")}</span>
                    <span className="fine">{s.p.deliveredAt ? `Predicted ${new Date(s.p.deliveredAt * 1000).toLocaleString()}` : `Requested ${new Date(s.p.paidAt * 1000).toLocaleString()}`}</span>
                  </span>
                  {s.p.status === 2 && s.delivered?.verified && s.delivered.pick ? <OutcomeBadge o={s.parlay.outcome} profit={s.parlay.profit} /> : <span className={`badge s${s.p.status}`}>{STATUS[s.p.status]}</span>}
                </button>
                {open === s.p.id && (
                  <div className="ledger-detail">
                    {s.error && <p className="note err">{s.error}</p>}
                    <Analysis s={s} sealed />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="card">
        <h2>How results are settled</h2>
        <ul className="facts">
          <li>Each prediction is timestamped by the block that delivered it onchain. A game that had already started by then is void, so nothing counts with hindsight.</li>
          <li>Only results whose keccak-256 matches the hash the IMD Intake wrote onchain are counted. A mismatched result is shown and excluded.</li>
          <li>Moneyline legs are graded against ESPN's final result. Postponed, cancelled or unmatched games are void. No bet is never counted as a win.</li>
          <li>A parlay loses if any leg loses, wins when every remaining leg wins, and voids drop out. ROI uses flat 1-unit stakes at the odds the Swarm quoted.</li>
          <li>The record has no editor and no database: purchases cannot be deleted from Ethereum, and every visitor's browser computes the same numbers.</li>
          <li>Picks stay sealed until their game starts, so the public record never gives away a paid analysis.</li>
        </ul>
        <p className="fine">Past results do not predict future ones. Small samples mean little.</p>
      </div>
    </section>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return <div className="stat"><span className="stat-k">{k}</span><span className="stat-v">{v}</span>{sub && <span className="fine">{sub}</span>}</div>;
}

function SportRow({ sport, t }: { sport: string; t: Tally }) {
  return <tr><th scope="row">{sport}</th><td>{t.total - t.noBets}</td><td>{t.wins}</td><td>{t.losses}</td><td>{t.voids}</td><td>{t.pending}</td><td>{rate(t.accuracy)}</td><td>{roi(t.roi)}</td></tr>;
}
