import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { readBurn } from "../lib/chain.ts";
import { DEVELOPER_WALLET, IMD_INTAKE, IMD_TOKEN, SPLIT, type Deployment } from "../lib/config.ts";
import { errText, short } from "../lib/format.ts";

type Burn = Awaited<ReturnType<typeof readBurn>>;
const scan = (a: string) => `https://etherscan.io/address/${a}`;

export function HowItWorks({ deployment }: { deployment: Deployment }) {
  const [burn, setBurn] = useState<Burn | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const contract = deployment.address;
  useEffect(() => { if (contract) readBurn(contract).then(setBurn).catch((e) => setErr(errText(e))); }, [contract]);
  const matches = burn ? burn.total === burn.held : null;

  return (
    <section className="page stack" aria-labelledby="how-h">
      <div className="page-intro">
        <h1 id="how-h" className="page-h">How it works</h1>
        <p className="lede">You choose the games. The Swarm decides what, if anything, is worth backing.</p>
      </div>
      <ol className="steps">
        <li><h2 className="h3">Select up to 14 games</h2><p className="muted">Mix NBA, NFL, NHL, MLB, soccer, UFC and tennis. You never choose a side.</p></li>
        <li><h2 className="h3">Pay exactly 1 IMD</h2><p className="muted">One onchain transaction on Ethereum, whatever the number of games.</p></li>
        <li><h2 className="h3">The Swarm researches</h2><p className="muted">Sport-specific agents, independent research, statistical models and a critical reviewer.</p></li>
        <li><h2 className="h3">Picks, or no bet</h2><p className="muted">Each game gets a pick with probability, confidence, reasoning and sources, or an honest no bet.</p></li>
      </ol>

      <div className="card">
        <h2>What the Swarm is asked to weigh</h2>
        <p>Statistics, expert predictions, injuries and health, confirmed lineups, weather, fatigue and travel, tactics and styles, experience under pressure, motivation, odds movements, recent news and head-to-head history.</p>
        <p className="muted">It is told never to rely on statistics or an unbeaten record alone: an experienced veteran can beat an unbeaten newcomer. It checks the quality of past opponents, stylistic edges, weaknesses and upset risk, cites only sources it read, and returns no bet when the evidence is thin. The exact instructions are built onchain by the contract's <code>bodyOf</code>, so they cannot be swapped.</p>
      </div>

      <div className="card">
        <h2>Where your 1 IMD goes</h2>
        <div className="split">
          <div className="split-bar" aria-hidden="true"><span className="s-swarm" /><span className="s-dev" /><span className="s-burn" /></div>
          <dl>
            <div><dt><i className="k s-swarm" />Swarm research, paid to the <a href={scan(IMD_INTAKE)} target="_blank" rel="noreferrer">IMD Intake</a></dt><dd>{SPLIT.swarm} IMD</dd></div>
            <div><dt><i className="k s-dev" />Developer wallet <a href={scan(DEVELOPER_WALLET)} target="_blank" rel="noreferrer">{short(DEVELOPER_WALLET)}</a></dt><dd>{SPLIT.developer} IMD</dd></div>
            <div><dt><i className="k s-burn" />Burned permanently</dt><dd>{SPLIT.burn} IMD</dd></div>
          </dl>
        </div>
        <p className="muted">All three transfers happen inside the same transaction as your payment. The contract keeps none of it, has no owner, and cannot be paused, upgraded or re-priced.</p>
      </div>

      <div className="card">
        <h2>The burn, verified</h2>
        <p className="muted">The <a href={`https://etherscan.io/token/${IMD_TOKEN}`} target="_blank" rel="noreferrer">IMD token</a> has no burn function, so the contract creates its own burn sink when it is deployed: a contract with no functions at all. Its code only reverts, it holds no key, and nothing can ever move IMD out of it.</p>
        {!contract ? <p className="note">The contract is not deployed yet, so nothing has been burned. Live burn figures appear here once it is.</p>
          : err ? <p className="note err">{err}</p>
          : !burn ? <p className="muted" role="status">Reading the burn from Ethereum…</p>
          : (
            <dl className="nums">
              <div><dt>Burned so far</dt><dd>{Number(formatEther(burn.total)).toLocaleString()} IMD</dd></div>
              <div><dt>Held by the sink</dt><dd>{Number(formatEther(burn.held)).toLocaleString()} IMD</dd></div>
              <div><dt>Sink code</dt><dd>{burn.codeBytes} bytes</dd></div>
              <div><dt>Check</dt><dd className={matches ? "ok" : "bad"}>{matches ? "Counter equals balance" : "Balance differs"}</dd></div>
            </dl>
          )}
        {burn && <p className="fine">Burn sink <a href={scan(burn.sink)} target="_blank" rel="noreferrer">{burn.sink}</a>. Anyone may also send IMD there, so the balance can only exceed the counter.</p>}
      </div>

      <div className="card">
        <h2>Refunds and security</h2>
        <ul className="facts">
          <li>If the Swarm reports a failure, or no result arrives within 14 days, the buyer claims the full 1 IMD back from a reserve held in the contract.</li>
          <li>A new analysis is only accepted while that reserve covers every open one, so each refund is funded before payment is taken.</li>
          <li>Results come back through the IMD Intake only. Each result's keccak-256 is stored onchain and checked in your browser before it is shown or counted.</li>
          <li>Paying twice for the same set of games is blocked by the contract. Game labels are restricted to plain characters so they cannot alter the research instructions.</li>
          <li>Self-exclusion is enforced onchain and can never be shortened. See Play safe.</li>
        </ul>
      </div>
    </section>
  );
}
