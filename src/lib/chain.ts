import { createPublicClient, createWalletClient, custom, encodeAbiParameters, encodePacked, fallback, http, keccak256, type Address, type EIP1193Provider, type Hex } from "viem";
import { mainnet } from "viem/chains";
import { PUBLIC_RPCS, IMD_TOKEN } from "./config.ts";
import { erc20Abi, picksAbi } from "./abi.ts";

export const publicClient = createPublicClient({ chain: mainnet, transport: fallback(PUBLIC_RPCS.map((u) => http(u))) });

export const walletClientFor = (provider: EIP1193Provider, account: Address) =>
  createWalletClient({ chain: mainnet, transport: custom(provider), account });

/** Same as IMDPicks.eventKeyOf: keccak256(abi.encode(uint8, uint64, uint64)). */
export const eventKeyOf = (league: number, eventId: string, competitionId: string): Hex =>
  keccak256(encodeAbiParameters([{ type: "uint8" }, { type: "uint64" }, { type: "uint64" }], [league, BigInt(eventId), BigInt(competitionId)]));

/** Same as the contract: keccak256(abi.encodePacked(bytes32[] keys)) in the order the games are sent. */
export const slipKeyOf = (keys: Hex[]): Hex => keccak256(encodePacked(keys.map(() => "bytes32"), keys));

export type GameRef = { league: number; eventId: string; competitionId: string };
export type Purchase = {
  id: Hex; buyer: Address; paidAt: number; deliveredAt: number; status: number; gameCount: number;
  slipKey: Hex; resultHash: Hex; uri: string; games: GameRef[];
};

export async function readPurchase(contract: Address, id: Hex): Promise<Purchase> {
  const [p, g] = await Promise.all([
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "purchase", args: [id] }),
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "gamesOf", args: [id] }),
  ]);
  return {
    id, buyer: p.buyer, paidAt: Number(p.paidAt), deliveredAt: Number(p.deliveredAt), status: p.status, gameCount: p.gameCount,
    slipKey: p.slipKey, resultHash: p.resultHash, uri: p.uri,
    games: g.map((x) => ({ league: x.league, eventId: x.eventId.toString(), competitionId: x.competitionId.toString() })),
  };
}

/** Labels the buyer's own transaction wrote into GameSelected events. */
export async function readLabels(contract: Address, id: Hex, fromBlock: number | null): Promise<string[]> {
  const logs = await publicClient.getContractEvents({ address: contract, abi: picksAbi, eventName: "GameSelected", args: { requestId: id }, fromBlock: fromBlock ? BigInt(fromBlock) : 0n });
  const out: string[] = [];
  for (const l of logs) out[Number(l.args.index)] = String(l.args.label ?? "");
  return out;
}

export async function readBuyer(contract: Address, who: Address, slip?: Hex) {
  const [balance, allowance, excluded, slots, prior] = await Promise.all([
    publicClient.readContract({ address: IMD_TOKEN, abi: erc20Abi, functionName: "balanceOf", args: [who] }),
    publicClient.readContract({ address: IMD_TOKEN, abi: erc20Abi, functionName: "allowance", args: [who, contract] }),
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "excludedUntil", args: [who] }),
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "openSlots" }),
    slip ? publicClient.readContract({ address: contract, abi: picksAbi, functionName: "requestOf", args: [who, slip] }) : Promise.resolve(ZERO32),
  ]);
  return { balance, allowance, excludedUntil: Number(excluded), slots, prior };
}

/** Burn verification: the counter, the sink's actual IMD balance, and the sink's bytecode size. */
export async function readBurn(contract: Address) {
  const [total, sink] = await Promise.all([
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "totalBurned" }),
    publicClient.readContract({ address: contract, abi: picksAbi, functionName: "burnSink" }),
  ]);
  const [held, code] = await Promise.all([
    publicClient.readContract({ address: IMD_TOKEN, abi: erc20Abi, functionName: "balanceOf", args: [sink] }),
    publicClient.getCode({ address: sink }),
  ]);
  return { total, sink, held, codeBytes: code ? (code.length - 2) / 2 : 0, code: code ?? "0x" };
}

export const ZERO32 = ("0x" + "0".repeat(64)) as Hex;
