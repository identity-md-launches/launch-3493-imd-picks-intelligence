import { MAX_GAMES } from "../lib/abi.ts";
import type { Matchup } from "../lib/espn.ts";
import { when } from "../lib/format.ts";
import { SportIcon } from "./SportIcon.tsx";

type Props = { games: Matchup[]; onRemove: (key: string) => void; onClear: () => void; onReview: () => void };

/** Desktop: a sticky column beside the games. Phone: a bar fixed to the bottom once a game is added. */
export function Slip({ games, onRemove, onClear, onReview }: Props) {
  const sports = new Set(games.map((g) => g.league.sport)).size;
  return (
    <>
      <aside className="slip" aria-labelledby="slip-h">
        <div className="slip-head">
          <h2 id="slip-h">Your games</h2>
          {games.length > 0 && <button className="link" onClick={onClear}>Clear</button>}
        </div>
        {games.length === 0 ? (
          <p className="muted">Add games from the list. You choose the games; the Swarm chooses the picks.</p>
        ) : (
          <ol className="slip-list">
            {games.map((g) => (
              <li key={g.key}>
                <SportIcon sport={g.league.sport} />
                <span className="slip-txt"><span className="slip-name">{g.label}</span><span className="fine">{g.league.name} · {when(g.start)}</span></span>
                <button className="x small" aria-label={`Remove ${g.label}`} onClick={() => onRemove(g.key)}>×</button>
              </li>
            ))}
          </ol>
        )}
        <dl className="slip-sum">
          <div><dt>Games</dt><dd>{games.length} of {MAX_GAMES}</dd></div>
          <div><dt>Sports</dt><dd>{sports}</dd></div>
          <div><dt>Price</dt><dd>1 IMD</dd></div>
        </dl>
        <button className="btn primary block" disabled={!games.length} onClick={onReview}>Review analysis</button>
        <p className="fine">One price for 1 to 14 games. Refunded in full if the Swarm cannot deliver.</p>
      </aside>
      {games.length > 0 && (
        <div className="bar" role="region" aria-label="Selected games">
          <span><b>{games.length}</b> of {MAX_GAMES} games · 1 IMD</span>
          <button className="btn primary" onClick={onReview}>Review analysis</button>
        </div>
      )}
    </>
  );
}
