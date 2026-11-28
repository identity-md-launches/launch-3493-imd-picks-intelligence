import { useEffect, useMemo, useState } from "react";
import { MAX_GAMES } from "../lib/abi.ts";
import { fetchAllUpcoming, type Matchup } from "../lib/espn.ts";
import { SPORTS, type Sport } from "../lib/leagues.ts";
import { dayKey } from "../lib/format.ts";
import { SportIcon } from "./SportIcon.tsx";

type Props = { selected: Matchup[]; onToggle: (m: Matchup) => void; notice: string | null };

export function Events({ selected, onToggle, notice }: Props) {
  const [events, setEvents] = useState<Matchup[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sport, setSport] = useState<Sport | "All">("All");
  const [q, setQ] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setError(null);
    fetchAllUpcoming(ac.signal).then((r) => { setEvents(r.events); setFailed(r.failed); }).catch((e) => !ac.signal.aborted && setError(String(e)));
    return () => ac.abort();
  }, [tries]);

  const chosen = useMemo(() => new Set(selected.map((m) => m.key)), [selected]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (events ?? []).filter((m) => (sport === "All" || m.league.sport === sport) && (!needle || `${m.label} ${m.title} ${m.league.name}`.toLowerCase().includes(needle))).slice(0, 150);
  }, [events, sport, q]);
  const counts = useMemo(() => Object.fromEntries(SPORTS.map((s) => [s, (events ?? []).filter((m) => m.league.sport === s).length])), [events]);
  const full = selected.length >= MAX_GAMES;

  let lastDay = "";
  return (
    <section className="games" aria-labelledby="games-h">
      <div className="games-head">
        <h2 id="games-h">Upcoming games</h2>
        <p className="muted" aria-live="polite">{selected.length} of {MAX_GAMES} selected</p>
      </div>
      <div className="filters">
        <div className="chips" role="group" aria-label="Sport">
          {(["All", ...SPORTS] as const).map((s) => (
            <button key={s} className="chip" aria-pressed={sport === s} onClick={() => setSport(s)}>
              {s !== "All" && <SportIcon sport={s} />}
              <span>{s}</span>
              {events && s !== "All" ? <span className="count">{counts[s]}</span> : null}
            </button>
          ))}
        </div>
        <label className="search">
          <span className="sr">Search teams, fighters or players</span>
          <input type="search" placeholder="Search teams, fighters, players" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {notice && <p className="note" role="status">{notice}</p>}
      {error && (
        <div className="note err" role="alert">
          <p>Games could not load: {error}</p>
          <button className="btn ghost small" onClick={() => setTries((t) => t + 1)}>Try again</button>
        </div>
      )}
      {!events && !error && (
        <ol className="events" aria-busy="true" aria-label="Loading games">
          {Array.from({ length: 6 }, (_, i) => <li key={i} className="event skeleton" aria-hidden="true" />)}
        </ol>
      )}
      {events && shown.length === 0 && <p className="muted pad">No upcoming {sport === "All" ? "" : `${sport} `}games{q ? " match that search" : " on the schedule right now"}. Team sports show the next 7 days, UFC and tennis the next 30.</p>}
      <ol className="events">
        {shown.map((m) => {
          const d = dayKey(m.start);
          const head = d !== lastDay ? ((lastDay = d), <li key={`d-${d}`} className="day"><h3>{d}</h3></li>) : null;
          const on = chosen.has(m.key);
          return [
            head,
            <li key={m.key} className="event">
              <button className="event-btn" aria-pressed={on} disabled={!on && full} onClick={() => onToggle(m)}>
                <span className="meta">
                  <SportIcon sport={m.league.sport} />
                  <span>{m.league.name}{m.league.teams ? "" : ` · ${m.title}`} · {new Date(m.start).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span>
                </span>
                <span className="teams">
                  {m.competitors.map((c) => (
                    <span key={c.name} className="team">
                      {c.logo ? <img src={c.logo} alt="" width={24} height={24} loading="lazy" /> : <span className="dot" aria-hidden="true" />}
                      <span className="tname">{c.name}</span>
                    </span>
                  ))}
                </span>
                <span className="side">
                  {m.odds && <span className="odds">{m.odds}</span>}
                  <span className="add">{on ? "Added" : "Add"}</span>
                </span>
              </button>
            </li>,
          ];
        })}
      </ol>
      {failed.length > 0 && <p className="fine pad">Not loaded right now: {failed.join(", ")}.</p>}
      <p className="fine pad">Schedules and lines from ESPN's public scoreboard. Browsing is free.</p>
    </section>
  );
}
