import { useEffect, useState } from "react";
import type { Hex } from "viem";
import { picksAbi, RESULT_TIMEOUT_S } from "../lib/abi.ts";
import { publicClient, readPurchase, walletClientFor, type Purchase } from "../lib/chain.ts";
import type { Deployment } from "../lib/config.ts";
import { errText } from "../lib/format.ts";
import { settle, type Settled } from "../lib/settle.ts";
import { activeProvider, useWallet } from "../lib/wallet.ts";
import { Analysis } from "./Analysis.tsx";

export function Dashboard({ deployment }: { deployment: Deployment }) {
  const { address } = useWallet();
  const [items, setItems] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const contract = deployment.address;

  const load = async () => {
    if (!contract || !address) return;
    try {
      const ids = await publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchasesOf", args: [address] });
      setItems(await Promise.all([...ids].reverse().map((id) => readPurchase(contract, id))));
    } catch (e) { setError(errText(e)); }
  };
  useEffect(() => { setItems(null); void load(); }, [contract, address]);

  return (
    <section className="page stack" aria-labelledby="mine-h">
      <h1 id="mine-h" className="page-h">My analyses</h1>
      {!contract ? <Empty title="No analyses yet" text="The IMD PICKS contract is not deployed yet, so nothing can be bought. Your analyses will be listed here, read from Ethereum, once it is." />
        : !address ? <Empty title="Connect to see your analyses" text="Analyses belong to the wallet that paid. Connect it to read them from the contract." />
        : error ? <p className="note err" role="alert">{error}</p>
        : !items ? <p className="muted pad" role="status">Reading your analyses from Ethereum…</p>
        : !items.length ? <Empty title="No analyses yet" text="Select up to 14 games and pay 1 IMD. Each analysis is saved here and never charged twice." />
        : items.map((p) => <Card key={p.id} p={p} contract={contract} deployBlock={deployment.deployBlock} onChange={load} />)}
    </section>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return <div className="empty"><h2>{title}</h2><p className="muted">{text}</p><a className="btn ghost" href="#/">Browse games</a></div>;
}

const STATUS = ["", "Swarm researching", "Delivered", "Analysis failed", "Refunded"];

function Card({ p, contract, deployBlock, onChange }: { p: Purchase; contract: Hex; deployBlock: number | null; onChange: () => void }) {
  const { address } = useWallet();
  const [s, setS] = useState<Settled | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const late = p.status === 1 && Date.now() / 1000 > p.paidAt + RESULT_TIMEOUT_S;

  useEffect(() => { settle(contract, p, deployBlock).then(setS).catch((e) => setErr(errText(e))); }, [p.id, p.status]);

  async function refund() {
    const prov = activeProvider();
    if (!prov || !address) return;
    setBusy(true);
    try {
      const hash = await walletClientFor(prov, address).writeContract({ address: contract, abi: picksAbi, functionName: "claimRefund", args: [p.id] });
      await publicClient.waitForTransactionReceipt({ hash });
      onChange();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }

  return (
    <article className="card">
      <header className="card-head">
        <h2 className="h3">{p.gameCount} {p.gameCount === 1 ? "game" : "games"} · paid {new Date(p.paidAt * 1000).toLocaleDateString()}</h2>
        <span className={`badge s${p.status}`}>{STATUS[p.status]}</span>
      </header>
      <p className="fine">Paid {new Date(p.paidAt * 1000).toLocaleString()}{p.deliveredAt ? ` · delivered ${new Date(p.deliveredAt * 1000).toLocaleString()}` : ""} · request {p.id.slice(0, 10)}…</p>
      {p.status === 1 && !late && <p className="muted">Agents are researching your games. Results usually arrive within hours. After 14 days with no result you can claim a full refund.</p>}
      {(p.status === 3 || late) && (
        <div className="actions">
          <p className="muted">{late ? "No result after 14 days." : "The Swarm could not finish this analysis."} Claim the full 1 IMD back.</p>
          <button className="btn primary" disabled={busy} onClick={() => void refund()}>{busy ? "Refunding…" : "Claim 1 IMD refund"}</button>
        </div>
      )}
      {!s && !err && <p className="muted" role="status">{p.status === 2 ? "Fetching and verifying the delivered analysis…" : "Loading your games…"}</p>}
      {err && <p className="note err" role="alert">{err}</p>}
      {s?.error && <p className="note err">{s.error}</p>}
      {s?.delivered?.verified && (
        <p className="fine verified">Verified: the result's keccak-256 matches the hash the IMD Intake wrote onchain.{s.delivered.jobId ? <> <a href={`https://explorer.imd.fun/jobs/${s.delivered.jobId}`} target="_blank" rel="noreferrer">View the Swarm job</a>.</> : null}</p>
      )}
      {s && <Analysis s={s} />}
      {s?.delivered?.verified && !s.delivered.pick && <p className="muted">The Swarm delivered no structured picks; read the full analysis above.</p>}
    </article>
  );
}
