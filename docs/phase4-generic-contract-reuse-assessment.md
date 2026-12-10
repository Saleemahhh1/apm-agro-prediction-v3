# Phase 4 — Generic Contract Reuse Assessment

Date: 2026-12-10  
Repository: `Saleemahhh1/apm-agro-prediction-v3`  
Target branch: `feature/phase4-backend-keeper-orchestrator`  
Related Solidity repository: `Saleemahhh1/Apm-hardhat-contract`

## Executive decision

**RECOMMENDATION: REUSE THE EXISTING GENERIC BINARY MARKET CONTRACT FOR THE FIRST FUTURES INTEGRATION, WITH STRICT OFF-CHAIN CONTROLS AND A SMALL, ISOLATED BACKEND REGISTRY. DO NOT REBUILD THE WHOLE SMART-CONTRACT SYSTEM.**

This is a conditional architecture recommendation, not approval to activate live futures markets. The existing generic contract already provides the core functions needed for binary prediction: YES/NO positions, ERC-20 escrow, immutable betting deadline, fee accounting, resolution and claims. Replacing that core would add migration and regression risk without being necessary for those functions.

However, the existing contract does **not** provide every futures-specific guarantee. The restrictions below are mandatory. If product requirements insist on on-chain immutable futures identity, an emergency pause before deadline, Factory-Owner-only resolution for every market, or a general provider-outage refund, the current generic contract cannot guarantee those properties without a narrowly scoped contract extension/new deployment.

## 1. Source-level facts verified

Inspected both `main` and `feature/phase4-keeper-safety` in the Solidity repository, plus the app's futures route and Phase 4 services.

### Generic contract capabilities

- `MarketFactory.createMarket(question, deadline, feeBps)` deploys a generic binary market.
- `PredictionMarket` stores an immutable `deadline`, token, factory, treasury and fee.
- `placeBet` accepts YES/NO positions only before the immutable deadline (and, on the Keeper branch, while not paused).
- `resolveMarket` is available to the market creator or Factory Owner in the inspected source.
- `claim` pays winners under the existing pool/fee accounting.
- Existing `refundMode` is set when the selected winning side has no winning participants. It is not a general provider-outage or cancellation refund.
- The contract does not store exact futures contract ID/month, exchange trade date, settlement field, currency/unit, source evidence digest or policy version.

### Branch/deployment distinction

- Solidity `main` does not contain `tradingPaused` or market-scoped Keeper authorization.
- Those controls exist only on the isolated `feature/phase4-keeper-safety` branch.
- Neither source branch inspection nor CI proves that a deployed address runs that bytecode. Deployed bytecode and addresses must be checked independently before any operational use.
- The existing deployed contracts are immutable; changing source does not retrofit them.

### App/backend capabilities

- `GET /api/futures/catalog` is read-only and all instruments are unavailable/non-tradable.
- The futures eligibility validators are not wired into a live market-creation or betting path.
- Calendar validation currently checks a normalized caller-supplied envelope; it does not authenticate the official source payload.
- Quote validation currently does not enforce all exact-contract identity, currency, unit and settlement metadata needed for a futures reference.
- Keeper outbox/preflight/reconciliation are dormant code-level foundations; there is no registered signer or running Keeper worker.

## 2. Option comparison

| Requirement | Reuse generic contract as-is | Narrow generic-contract extension |
|---|---|---|
| YES/NO staking and escrow | Supported | Supported |
| Fixed staking cutoff | Supported by setting immutable `deadline` equal to the verified cutoff | Supported |
| Exact futures contract identity enforced on-chain | Not supported; needs trusted off-chain registry | Can add a metadata digest/identifier, but needs new factory/market deployment |
| Exact contract identity audited off-chain | Can be supported by append-only registry keyed to chain + factory + market address | Can be supported and anchored to an on-chain digest |
| Routine resolution | Supported | Supported |
| Creator cannot resolve a futures market | Not inherently guaranteed; control who creates/registers futures markets and verify resolver identity | Can be enforced with a futures-specific authorization rule |
| Emergency pause before deadline | Not supported on Solidity `main`; deadline is the only hard stop | Keeper pause branch supports it after new deployment |
| General provider-outage refund | Not supported | Requires carefully designed refund/cancel accounting and new deployment |
| Existing deployed markets preserved | Yes; no contract change | Yes, if new factory is deployed alongside old one; never overwrite old addresses |
| Regression/migration risk | Lowest | Higher; new bytecode, audits, deployment and migration required |

## 3. Recommended reuse model and mandatory boundaries

### 3.1 Reuse the current generic market as the settlement/payout engine

Use the existing factory/market mechanics for YES/NO staking, escrow, deadline enforcement, authorized resolution and claims. Do not rewrite the pool math, fee calculation, claim accounting or deployed market state as part of the futures work.

### 3.2 Make the immutable deadline the actual staking cutoff

For a market created under the generic `main` contract, set `deadline` to the verified product-specific staking cutoff, not to an arbitrary later settlement time. Since `placeBet` checks the immutable deadline on-chain, this is enforceable even for direct contract calls.

The cutoff must be calculated from an authenticated official schedule for the exact product, contract month and target trade date. If the cutoff cannot be verified at creation time, do not create the market.

A generic `main` deployment has no emergency pause. If a critical provider/calendar failure occurs after market creation but before deadline, the app can stop advertising/accepting bets through its own UI, but it cannot prevent direct on-chain calls. Therefore:
- Use conservative, pre-verified creation/cutoff rules.
- Do not promise an emergency on-chain stop on `main`.
- Keep markets unavailable unless this residual risk is explicitly accepted.
- If emergency on-chain pause is a hard requirement, use the separately audited Keeper-enabled factory/market branch as a new deployment, not a retrofit to existing addresses.

### 3.3 Restrict who can create/register futures markets

Because the existing factory permits a market creator to resolve, futures market creation must be a controlled owner-operated workflow:
- Only the designated APM-controlled creator wallet may create futures markets.
- The backend must verify the on-chain market creator and factory address before registering it as an APM futures market.
- Do not treat arbitrary markets created by public users as APM futures markets.
- Before resolution, independently verify the on-chain resolver against the approved APM authority policy.
- This is an operational control, not a Solidity guarantee that the creator can never resolve. If strict Factory-Owner-only resolution must be enforced against every direct call, a contract change is required.

### 3.4 Bind futures identity in an append-only off-chain registry

Create a separate backend registry record keyed by `chainId + factoryAddress + marketAddress`. The record must include:
- Instrument/product, exchange, exact provider/exchange contract identifier and month.
- Exact target exchange trade date and official last-trading-day evidence.
- Verified immutable cutoff timestamp and timezone interpretation.
- Settlement source/field/methodology, currency, unit and tick precision.
- Provider entitlement/source reference, mapping version and policy version.
- Canonical evidence digest, publication/retrieval timestamps and reviewer approval.
- On-chain creation transaction hash, market address, creator and immutable on-chain deadline.

Enforce append-only transitions: never overwrite a contract month or target date after market creation. Corrections create a new evidence/review record and move the market to review/unavailable; they do not silently mutate the frozen identity.

**Important limitation:** the registry is a trusted backend control, not on-chain enforcement. A database administrator or compromised backend could alter ordinary records unless append-only controls, access separation, backups and integrity verification are implemented. A digest stored only off-chain is not an on-chain commitment.

### 3.5 Keep settlement verification separate from resolution

Only accept the exact official daily settlement for the frozen contract and target trade date. Require documented finality/correction semantics, exact currency/unit, no unresolved conflict and human reviewer approval. AI and Keeper do not select outcomes.

The current generic contract's resolver remains the market creator or Factory Owner. Use a controlled creator wallet and enforce an independent pre-resolution authorization check. If that cannot meet the owner's authority policy, stop and design a narrow contract extension.

### 3.6 Do not promise provider-outage refunds under the current contract

The existing refund mode is only triggered by the no-winning-participant condition. A missing quote, provider outage, disputed settlement or market cancellation does not enable it. Until a separately audited refund mechanism exists:
- Keep the market unresolved and block further APM-side actions.
- Do not describe the market as refundable.
- Do not submit a guessed result merely to unlock claims.
- Do not invent an off-chain reimbursement process that is not backed by an approved treasury/legal policy.

If a guaranteed refund for unavailable settlement is a product requirement, current generic contract reuse alone is insufficient.

## 4. Minimal build scope that preserves the generic contracts

The next implementation should be backend-only and isolated. It should not change Solidity or frontend behavior yet.

1. Add a futures market registry model with unique chain/factory/market identity and immutable frozen-instrument fields.
2. Add schema validation for exact contract ID/month, trade date, official source reference, currency, unit, settlement method, cutoff, evidence digest and policy version.
3. Add append-only evidence/review records; prohibit ordinary update/delete of frozen identity.
4. Add a controlled registration service that verifies on-chain factory membership, market.factory, market.deadline, creator, token and fee against expected configuration.
5. Add a read-only compatibility/preflight service for the generic contract ABI. It must not create markets, sign, pause, resolve or claim.
6. Add tests for wrong factory, unknown market, creator mismatch, wrong deadline, wrong token, wrong fee, missing contract identity, duplicate market registration, attempts to mutate frozen fields, stale/conflicting evidence and replay.
7. Keep `/api/futures/catalog` read-only and unavailable/non-tradable until all legal, provider, calendar, expiry, settlement and refund/authority decisions are closed.
8. Run the complete backend and frontend CI, plus Solidity regression tests even though Solidity is unchanged, and explicitly verify no FAO/FPMA + FX, BNB/APM, auth, wallet, ordinary markets, claims or refunds regress.

No signer, Keeper worker, production database migration, API provider, new contract deployment, frontend activation or production route is included in this first build.

## 5. Activation blockers that reuse cannot remove

These remain hard blockers:
- Barchart/provider account, API credentials and written rights for public display, real-time/delayed use, prediction-market reference use, settlement, retention, redistribution, derived data/AI and automated controls.
- Authenticated official contract-master and product calendar feeds for CME/ICE.
- Exact provider active-contract mapping and official LTD.
- Approved expiry-risk control; no numeric buffer has been approved.
- Exact daily-settlement field and finality/correction rules.
- Owner-approved resolver authority policy.
- Owner-approved unavailable-reference timeout and refund policy, with proof the selected contract supports it.
- Production Keeper/database/clock/index/signer/broadcast/monitoring controls if Keeper is selected.
- Deployed bytecode and chain-address verification.

## 6. Decision and next gate

**Architecture recommendation: keep the existing generic contract as the core; do not rebuild the whole smart-contract system. Build a narrow backend registry and compatibility layer first.**

This recommendation supports a restricted futures pilot only if the owner accepts the generic contract's limitations: off-chain futures identity, immutable deadline as the sole cutoff on `main`, creator-or-Factory-Owner resolver authority, and no general outage refund. If any of those limitations are unacceptable, stop before activation and consider only the smallest targeted contract extension needed to enforce the missing invariant.

**Current status: DESIGN RECOMMENDED — NO LIVE IMPLEMENTATION OR ACTIVATION.** The catalog remains read-only/unavailable/non-tradable. No main branch, deployed contract, production data, FAO/FPMA path, BNB/APM path, wallet, claims or refunds are modified.
