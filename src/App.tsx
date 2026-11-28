import { useCallback, useEffect, useRef, useState } from "react";
import { Checkout } from "./components/Checkout.tsx";
import { ConnectSheet } from "./components/ConnectSheet.tsx";
import { Dashboard } from "./components/Dashboard.tsx";
import { Events } from "./components/Events.tsx";
import { HowItWorks } from "./components/HowItWorks.tsx";
import { PlaySafe } from "./components/PlaySafe.tsx";
import { Slip } from "./components/Slip.tsx";
import { TrackRecord } from "./components/TrackRecord.tsx";
import hero from "./assets/hero.svg";
import { MAX_GAMES } from "./lib/abi.ts";
import { DEVELOPER_WALLET, IMD_TOKEN, loadDeployment, type Deployment } from "./lib/config.ts";
import type { Matchup } from "./lib/espn.ts";
import { short } from "./lib/format.ts";
import { startDiscovery } from "./lib/wallet.ts";

const ROUTES = [
  { hash: "#/", label: "Games" },
  { hash: "#/picks", label: "My analyses" },
  { hash: "#/record", label: "Track record" },
  { hash: "#/how", label: "How it works" },
  { hash: "#/safe", label: "Play safe" },
] as const;

export const DISCLAIMER =
  "IMD PICKS provides independent AI-powered sports analysis for informational purposes only. The Swarm delivers its best research-based predictions, but sports outcomes are unpredictable. No prediction guarantees success. IMD PICKS is not responsible for betting decisions or financial losses, to the extent permitted by law. Bet responsibly.";

const useHash = () => {
  const [h, setH] = useState(location.hash || "#/");
  useEffect(() => { const f = () => setH(location.hash || "#/"); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h;
};

export function App() {
  const hash = useHash();
  const [deployment, setDeployment] = useState<Deployment>({ address: null, deployBlock: null });
  const [slip, setSlip] = useState<Matchup[]>([]);
  const [checkout, setCheckout] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => { startDiscovery(); void loadDeployment().then(setDeployment); }, []);
  const route = ROUTES.find((r) => r.hash === hash)?.hash ?? "#/";

  // SPA route change: name the page, move focus to it and back to the top.
  useEffect(() => {
    const label = ROUTES.find((r) => r.hash === route)?.label ?? "Games";
    document.title = route === "#/" ? "IMD PICKS · You select the games. The Swarm does the thinking." : `${label} · IMD PICKS`;
    if (first.current) { first.current = false; return; }
    scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [route]);

  const toggle = useCallback((m: Matchup) => {
    setSlip((s) => {
      if (s.some((x) => x.key === m.key)) { setNotice(null); return s.filter((x) => x.key !== m.key); }
      if (s.length >= MAX_GAMES) { setNotice(`One analysis covers up to ${MAX_GAMES} games. Remove one to add another.`); return s; }
      setNotice(null);
      return [...s, m];
    });
  }, []);
  const remove = useCallback((key: string) => { setNotice(null); setSlip((s) => s.filter((x) => x.key !== key)); }, []);

  return (
    <div className={slip.length && route === "#/" ? "app has-bar" : "app"}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <div className="top-in wrap">
          <a className="brand" href="#/" aria-label="IMD PICKS home">
            <img src="./favicon.svg" width={28} height={28} alt="" />
            <span>IMD PICKS</span>
          </a>
          <nav aria-label="Main" className="nav">
            {ROUTES.map((r) => <a key={r.hash} href={r.hash} aria-current={route === r.hash ? "page" : undefined}>{r.label}</a>)}
          </nav>
          <ConnectSheet />
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1}>
        {route === "#/" && (
          <>
            <section className="hero" style={{ backgroundImage: `url(${hero})` }}>
              <div className="wrap hero-in">
                <h1>You select the games. The Swarm does the thinking.</h1>
                <p className="lede">Pick up to 14 upcoming games across sports. For 1 IMD, the IMD Swarm researches each one and returns its best picks, or no bet.</p>
              </div>
            </section>
            <div className="wrap board">
              <Events selected={slip} onToggle={toggle} notice={notice} />
              <Slip games={slip} onRemove={remove} onClear={() => setSlip([])} onReview={() => setCheckout(true)} />
            </div>
          </>
        )}
        <div className="wrap">
          {route === "#/picks" && <Dashboard deployment={deployment} />}
          {route === "#/record" && <TrackRecord deployment={deployment} />}
          {route === "#/how" && <HowItWorks deployment={deployment} />}
          {route === "#/safe" && <PlaySafe deployment={deployment} />}
        </div>
      </main>
      <footer className="foot">
        <div className="wrap foot-in">
          <p className="disclaimer">{DISCLAIMER}</p>
          <p className="fine">18+ or the legal age where you live. Help: 1-800-GAMBLER. Paid in the original <a href={`https://etherscan.io/token/${IMD_TOKEN}`} target="_blank" rel="noreferrer">IMD token</a> on Ethereum. Developer wallet <a href={`https://etherscan.io/address/${DEVELOPER_WALLET}`} target="_blank" rel="noreferrer">{short(DEVELOPER_WALLET)}</a>.{deployment.address ? <> Contract <a href={`https://etherscan.io/address/${deployment.address}`} target="_blank" rel="noreferrer">{short(deployment.address)}</a>.</> : " Contract not deployed yet."}</p>
        </div>
      </footer>
      {checkout && (
        <Checkout
          games={slip}
          deployment={deployment}
          onRemove={remove}
          onClose={() => setCheckout(false)}
          onBought={() => { setCheckout(false); setSlip([]); location.hash = "#/picks"; }}
        />
      )}
    </div>
  );
}
