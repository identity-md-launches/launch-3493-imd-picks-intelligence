import { useEffect, useMemo, useState } from "react";
import { decodeEventLog, formatEther, type Address, type Hex } from "viem";
import { MAX_GAMES, picksAbi, erc20Abi } from "../lib/abi.ts";
import { publicClient, readBuyer, walletClientFor, ZERO32 } from "../lib/chain.ts";
import { orderSlip } from "../lib/slip.ts";
import { buyGasFallback, CHAIN_ID, GAS, IMD_TOKEN, PRICE_WEI, SPLIT, type Deployment } from "../lib/config.ts";
import type { Matchup } from "../lib/espn.ts";
import { errText, imd, when } from "../lib/format.ts";
import { readLimits, recordPurchase, rememberLabels, usedToday, writeLimits } from "../lib/limits.ts";
import { activeProvider, useWallet } from "../lib/wallet.ts";
import { useDialog } from "./useDialog.ts";

type Buyer = Awaited<ReturnType<typeof readBuyer>>;
type Props = { games: Matchup[]; deployment: Deployment; onRemove: (key: string) => void; onClose: () => void; onBought: () => void };

export function Checkout({ games, deployment, onRemove, onClose, onBought }: Props) {
  const { address, chainId } = useWallet();
  const ref = useDialog(onClose);
  const [buyer, setBuyer] = useState<Buyer | null>(null);
  const [gasPrice, setGasPrice] = useState<bigint | null>(null);
  const [buyGas, setBuyGas] = useState<bigint | null>(null);
  const [adult, setAdult] = useState(readLimits().adult);
  const [busy, setBusy] = useState<"approve" | "buy" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const contract = deployment.address;
  const { ordered, slip } = useMemo(() => orderSlip(games), [games]);
  const args = useMemo(() => ordered.map((m) => ({ league: m.league.id, eventId: BigInt(m.eventId), competitionId: BigInt(m.competitionId), label: m.label })), [ordered]);
  const started = games.filter((g) => new Date(g.start).getTime() <= Date.now());

  const refresh = async () => {
    if (!contract || !address) return setBuyer(null);
    try { setBuyer(await readBuyer(contract, address, slip)); } catch (e) { setMsg(errText(e)); }
  };
  useEffect(() => { void refresh(); }, [contract, address, slip]);
  useEffect(() => { publicClient.getGasPrice().then(setGasPrice).catch(() => setGasPrice(null)); }, []);
  useEffect(() => {
    setBuyGas(null);
    if (!contract || !address || !buyer || buyer.allowance < PRICE_WEI || !args.length) return;
    publicClient.estimateContractGas({ address: contract, abi: picksAbi, functionName: "buy", args: [args], account: address }).then(setBuyGas).catch(() => setBuyGas(null));
  }, [contract, address, buyer, args]);

  const limits = readLimits();
  const overLimit = usedToday(limits) >= limits.dailyMax;
  const owned = buyer && buyer.prior !== ZERO32;
  const excluded = buyer && buyer.excludedUntil * 1000 > Date.now();
  const blocker = !games.length ? "Add at least one game."
    : games.length > MAX_GAMES ? `One analysis covers up to ${MAX_GAMES} games.`
    : started.length ? `${started[0].label} has already started. Remove it to continue.`
    : !contract ? "Payments open once the IMD PICKS contract is deployed on Ethereum. Browsing stays free."
    : !address ? "Connect a wallet to request this analysis."
    : chainId !== CHAIN_ID ? "Switch your wallet to Ethereum."
    : !buyer ? "Reading your wallet…"
    : owned ? null
    : excluded ? `Your wallet is self-excluded until ${new Date(buyer.excludedUntil * 1000).toLocaleDateString()}.`
    : buyer.slots === 0n ? "The refund reserve is fully committed right now, so new analyses are paused until open ones finish."
    : buyer.balance < PRICE_WEI ? `You hold ${imd(buyer.balance)}. An analysis costs 1 IMD.`
    : overLimit ? `You reached your limit of ${limits.dailyMax} analyses in 24 hours. Change it under Play safe.`
    : !adult ? "Confirm you are of legal age where you live." : null;

  const eth = (g: bigint) => (gasPrice ? ` (about ${Number(formatEther(g * gasPrice)).toFixed(5)} ETH now)` : "");
  const needsApprove = buyer ? buyer.allowance < PRICE_WEI : true;
  const gasBuy = buyGas ?? buyGasFallback(games.length);

  async function approve() {
    const p = activeProvider();
    if (!p || !address || !contract) return;
    setBusy("approve"); setMsg(null);
    try {
      const hash = await walletClientFor(p, address).writeContract({ address: IMD_TOKEN, abi: erc20Abi, functionName: "approve", args: [contract, PRICE_WEI] });
      await publicClient.waitForTransactionReceipt({ hash });
      await refresh();
    } catch (e) { setMsg(errText(e)); } finally { setBusy(null); }
  }

  async function buy() {
    const p = activeProvider();
    if (!p || !address || !contract) return;
    setBusy("buy"); setMsg(null);
    try {
      // Simulate first: a revert costs nothing and explains itself.
      await publicClient.simulateContract({ address: contract as Address, abi: picksAbi, functionName: "buy", args: [args], account: address });
      const hash = await walletClientFor(p, address).writeContract({ address: contract as Address, abi: picksAbi, functionName: "buy", args: [args] });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transaction reverted. Nothing was charged.");
      for (const log of receipt.logs) {
        try {
          const ev = decodeEventLog({ abi: picksAbi, data: log.data, topics: log.topics });
          if (ev.eventName === "Purchased") rememberLabels(ev.args.requestId as Hex, ordered.map((m) => `${m.league.name}: ${m.label}`));
        } catch { /* other contracts' logs */ }
      }
      recordPurchase();
      onBought();
    } catch (e) { setMsg(errText(e)); } finally { setBusy(null); }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div ref={ref} className="sheet wide" role="dialog" aria-modal="true" aria-labelledby="co-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 id="co-title">Parlay analysis · {games.length} {games.length === 1 ? "game" : "games"}</h2>
          <button className="x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <ol className="slip-list">
          {games.map((g) => (
            <li key={g.key}>
              <span className="slip-txt"><span className="slip-name">{g.label}</span><span className="fine">{g.league.name} · {when(g.start)}{g.odds ? ` · Line ${g.odds}` : ""}</span></span>
              <button className="x small" aria-label={`Remove ${g.label}`} onClick={() => onRemove(g.key)}>×</button>
            </li>
          ))}
        </ol>
        <div className="split" aria-label="Where your 1 IMD goes">
          <div className="split-bar" aria-hidden="true"><span className="s-swarm" /><span className="s-dev" /><span className="s-burn" /></div>
          <dl>
            <div><dt><i className="k s-swarm" />Swarm research</dt><dd>{SPLIT.swarm} IMD</dd></div>
            <div><dt><i className="k s-dev" />Developer</dt><dd>{SPLIT.developer} IMD</dd></div>
            <div><dt><i className="k s-burn" />Burned forever</dt><dd>{SPLIT.burn} IMD</dd></div>
          </dl>
        </div>
        <ul className="facts">
          <li><b>What you get.</b> Sport-specific agents research every game, a critical reviewer challenges each pick, and the Swarm returns a pick or no bet per game, with probability, confidence, reasoning, sources, the combined probability and a risk analysis.</li>
          <li><b>Refunds.</b> If the Swarm fails, or nothing arrives within 14 days, claim the full 1 IMD back from the funded reserve.</li>
          <li><b>Gas.</b> Approve about {GAS.approve.toLocaleString()} gas{eth(GAS.approve)}, then pay about {gasBuy.toLocaleString()} gas{eth(gasBuy)}{buyGas ? ", estimated live" : ""}. Gas goes to the network in ETH.</li>
          <li><b>Timing.</b> Results arrive when the research is done, usually within hours. Request well before the first start.</li>
        </ul>
        {owned ? (
          <div className="callout ok">You already requested an analysis of exactly these games. It is in My analyses and you will not be charged again.</div>
        ) : (
          <>
            <label className="check">
              <input type="checkbox" checked={adult} onChange={(e) => { setAdult(e.target.checked); writeLimits({ ...readLimits(), adult: e.target.checked }); }} />
              <span>I am of legal age to bet where I live, and I understand no prediction is guaranteed.</span>
            </label>
            {blocker && <p className="note" role="status">{blocker}</p>}
            {msg && <p className="note err" role="alert">{msg}</p>}
            <div className="actions">
              {needsApprove ? (
                <button className="btn primary" disabled={!!blocker || busy !== null} onClick={() => void approve()}>{busy === "approve" ? "Approving 1 IMD…" : "Step 1 of 2: approve 1 IMD"}</button>
              ) : (
                <button className="btn primary" disabled={!!blocker || busy !== null} onClick={() => void buy()}>{busy === "buy" ? "Confirm in your wallet…" : "Step 2 of 2: pay 1 IMD"}</button>
              )}
              {owned === false && !needsApprove && <span className="fine">1 IMD approved for this contract.</span>}
            </div>
          </>
        )}
        {owned && <div className="actions"><button className="btn primary" onClick={onBought}>Open My analyses</button></div>}
      </div>
    </div>
  );
}
