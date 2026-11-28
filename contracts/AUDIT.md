# IMDPicks self-review (v2: 14-game slips, 0.50 / 0.25 / 0.25 split, verified burn)

Scope: `src/IMDPicks.sol` (`IMDPicks` and `IMDBurnSink`, solc 0.8.28, optimizer 2000 runs).
Method: line-by-line review against the IMD Intake v2 interface, 13 unit tests and one mainnet-fork
test against the real IMD token and Intake. This is the builder's own review, not an independent audit.

## Properties checked

- Payment is exactly 1 IMD for 1 to 14 games: `transferFrom` of `PRICE`; `transfer` of 0.25 to the
  immutable developer; `transfer` of 0.25 to the burn sink (`totalBurned` += 0.25); `approve` of 0.5
  to the Intake, which pulls it in `requestWithFailure`. The contract keeps none of the payment and
  the allowance returns to 0 (test_split_is_exact_and_burn_is_verifiable, fork test).
- Burn: the IMD token has no burn function. `IMDBurnSink` is deployed by the constructor and has no
  functions: runtime `0x60806040525f5ffdfe` + metadata, which reverts on every call. It cannot call
  `transfer`/`approve`, and a contract has no private key for a permit. Tested: it holds exactly the
  burned amount and rejects a `transfer` call.
- Game count: `BadGameCount` for 0 or more than 14; `DuplicateGame` for a repeat inside one slip.
- No duplicate charge: `requestOf[buyer][slipKey]` blocks buying the same ordered slip twice unless
  refunded. The site sorts games by event key, so the same set always gives the same slip key.
- Callbacks: only `msg.sender == intake`, only for a Pending request; `onResult` records `deliveredAt`,
  hash and URI and moves no value, well within the Intake's 200,000 gas callback budget.
- Refunds are pull-based. `buy` requires `balance >= liabilities + PRICE`; `withdrawSurplus` keeps
  `liabilities`. A refund returns the full 1 IMD even though 0.25 was burned and 0.25 paid out:
  the reserve funds the difference by design.
- JSON body integrity: built onchain from a fixed template; labels limited to
  `[A-Za-z0-9 .,'&-()/:]`, 120 bytes; leagues are indexes into a fixed table; ids are integers.
  A 14-game body passed `POST /requests/check` with no blockers.
- Reentrancy guard on every function that moves tokens; token calls tolerate missing return values.
- No owner, pause, upgrade or fee switch.

## Residual risks (accepted, disclosed)

- **Trust in the IMD writer key.** The Intake's writer can withhold a result or report a false failure.
  A false failure becomes a refund paid from reserve; exposure is bounded by the reserve funded.
- **Engineered failures.** A buyer could choose obscure games hoping the Swarm fails, then refund.
  The reserve bounds this; the burn and developer share of such a purchase are already spent.
- **Token admin powers.** If the IMD token had an admin function able to move any holder's balance,
  it could also move the sink's. None was found in this review, but the token is not part of this
  contract and was not audited here.
- **Gas.** A 14-game `buy` costs about 1.35M gas (measured on a fork).
