import type { Sport } from "../lib/leagues.ts";

/** Small line glyphs drawn for IMD PICKS, one per sport. Decorative: the sport name is always written beside them. */
const PATHS: Record<Sport, string> = {
  UFC: "M7 10V7a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v1a2 2 0 0 1 3 1.7V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6v-2a2 2 0 0 1 2-2Z",
  NHL: "M5 4l7 12h7M5 4l-1 2M12 16l-1 3h9v-3",
  NFL: "M4 20c0-9 7-16 16-16 0 9-7 16-16 16ZM9 15l6-6M10.5 10.5l3 3M12 9l3 3",
  NBA: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8",
  MLB: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM7 5c2 4 2 10 0 14M17 5c-2 4-2 10 0 14",
  Soccer: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 8l3.8 2.8-1.5 4.4H9.7l-1.5-4.4L12 8ZM12 3v5M20.6 9.5l-4.8 1.3M17 19.5l-2.7-4.3M7 19.5l2.7-4.3M3.4 9.5l4.8 1.3",
  Tennis: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM5.5 5.8c3.5 3 3.5 9.4 0 12.4M18.5 5.8c-3.5 3-3.5 9.4 0 12.4",
};

export function SportIcon({ sport }: { sport: Sport }) {
  return (
    <svg className="sport-ic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={PATHS[sport]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
