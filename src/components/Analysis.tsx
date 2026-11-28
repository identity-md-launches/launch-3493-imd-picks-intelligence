import { isNoBet, type Outcome } from "../lib/results.ts";
import { pct, signed } from "../lib/format.ts";
import { revealed, type Settled } from "../lib/settle.ts";

const OUTCOME: Record<Outcome, string> = { win: "Won", loss: "Lost", void: "Void", pending: "Pending", "no-bet": "No bet" };

export function OutcomeBadge({ o, profit }: { o: Outcome; profit?: number | null }) {
  const extra = o === "win" && typeof profit === "number" ? ` ${signed(profit)}` : o === "loss" ? " -1.00" : "";
  return <span className={`badge o-${o}`}>{OUTCOME[o]}{extra}</span>;
}

const odds = (o?: number) => (typeof o === "number" && Number.isFinite(o) ? `${o > 0 ? "+" : ""}${o}` : null);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u.slice(0, 40); } };

/** The delivered parlay analysis: one row per game, then the combined view. `sealed` hides picks whose game has not started. */
export function Analysis({ s, sealed = false }: { s: Settled; sealed?: boolean }) {
  const pick = s.delivered?.verified ? s.delivered.pick : null;
  const parlay = pick?.parlay;
  return (
    <div className="analysis">
      <ol className="legs">
        {s.legs.map((l) => {
          const show = !sealed || revealed(l);
          const leg = l.leg;
          return (
            <li key={l.index} className="leg">
              <div className="leg-head">
                <span className="leg-name">{l.label}</span>
                {pick && <OutcomeBadge o={l.graded.outcome} profit={l.graded.profit} />}
              </div>
              {pick && !show && <p className="muted">Sealed until the game starts. The buyer has the pick now.</p>}
              {pick && show && leg && (
                <>
                  <p className="leg-sel">
                    <strong>{isNoBet(leg.selection) ? "No bet" : leg.selection}</strong>
                    {!isNoBet(leg.selection) && <span className="muted"> {leg.market ?? "moneyline"}{odds(leg.americanOdds) ? ` at ${odds(leg.americanOdds)}` : ""}</span>}
                  </p>
                  {!isNoBet(leg.selection) && (
                    <dl className="nums">
                      <div><dt>Probability</dt><dd>{typeof leg.probability === "number" ? pct(leg.probability) : "n/a"}</dd></div>
                      <div><dt>Confidence</dt><dd>{typeof leg.confidence === "number" ? pct(leg.confidence) : "n/a"}</dd></div>
                      <div><dt>Risk</dt><dd>{leg.risk ?? "n/a"}</dd></div>
                    </dl>
                  )}
                  {typeof leg.probability === "number" && !isNoBet(leg.selection) && (
                    <span className="meter" aria-hidden="true"><span style={{ width: pct(Math.min(1, Math.max(0, leg.probability))) }} /></span>
                  )}
                  {leg.reasoning && <p>{leg.reasoning}</p>}
                  {leg.counterpoint && <p className="muted"><b>Case against.</b> {leg.counterpoint}</p>}
                  {leg.sources && leg.sources.length > 0 && (
                    <p className="sources">Sources: {leg.sources.slice(0, 8).map((u, i) => <span key={u + i}>{i ? ", " : ""}<a href={u} target="_blank" rel="noreferrer">{host(u)}</a></span>)}</p>
                  )}
                  {l.graded.reason && <p className="fine">{l.graded.reason}.</p>}
                </>
              )}
              {pick && show && !leg && <p className="muted">The Swarm returned no pick for this game, so it is void.</p>}
            </li>
          );
        })}
      </ol>
      {pick && (!sealed || s.legs.every(revealed)) && (
        <div className="combined">
          <h4>Combined</h4>
          <dl className="nums">
            <div><dt>Legs with a pick</dt><dd>{parlay?.legs ?? s.legs.filter((l) => l.leg && !isNoBet(l.leg.selection)).length}</dd></div>
            <div><dt>Combined probability</dt><dd>{typeof parlay?.combinedProbability === "number" ? pct(parlay.combinedProbability) : "n/a"}</dd></div>
            <div><dt>Combined odds</dt><dd>{odds(parlay?.combinedAmericanOdds) ?? "n/a"}</dd></div>
            <div><dt>Risk</dt><dd>{parlay?.risk ?? "n/a"}</dd></div>
          </dl>
          {parlay?.summary && <p>{parlay.summary}</p>}
          <p className="parlay-line">Parlay result <OutcomeBadge o={s.parlay.outcome} profit={s.parlay.profit} /></p>
        </div>
      )}
      {!sealed && s.delivered?.analysis && (
        <details>
          <summary>Full reasoning, reviewer challenges and sources</summary>
          <div className="prose">{s.delivered.analysis.split(/\n{2,}/).map((para, i) => <p key={i}>{para.replace(/^#+\s*/, "")}</p>)}</div>
        </details>
      )}
    </div>
  );
}
