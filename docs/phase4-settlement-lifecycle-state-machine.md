# Phase 4 — Settlement Lifecycle State-Machine Design

**Design snapshot:** 2026-12-10  
**Repository:** `Saleemahhh1/apm-agro-prediction-v3`  
**Branch:** `feature/phase4-backend-keeper-orchestrator`  
**Status:** Architecture/design artifact only. No runtime behavior, contract, API route, database migration, worker, signer, market creation, settlement, claims, refunds, deployment, or main-branch change is authorized by this document.

## 1. Design objective and legacy boundary

Define a deterministic lifecycle for a futures prediction market bound to one exact exchange contract month and one exchange trade date. Preserve the existing APM agriculture/FAO FPMA + FX, BNB/APM, authentication, wallet, existing market, claims/refunds, and dashboard paths. Futures must remain isolated from those paths.

The lifecycle must fail closed whenever identity, schedule, data rights, price provenance, finality, or authority cannot be verified. A missing or uncertain reference is never converted into a guessed outcome.

## 2. Canonical market identity (immutable after creation)

A future market record must bind, at minimum:

- APM instrument key and exact exchange/product.
- Official exchange contract identifier and named contract month.
- Provider instrument identifier mapped by a reviewed server-side mapping version.
- Exchange trade date and its timezone interpretation.
- Official last-trading date and source evidence.
- Currency, quotation unit, tick precision and settlement methodology identifier/version.
- Contract-master source/version, retrieval timestamp, and evidence digest.
- Market policy version and creation-time decision record.

Product roots GC, SI, BRN/B and CL are family identifiers, not sufficient contract identities. Client input must never select or override provider symbols, expiry dates, settlement source, or mapping version.

The approved selection rule remains: trusted reviewed official contract master; reject unknown/ambiguous LTD or LTD on/before target trade date; choose nearest remaining listed month by official ordering; freeze it once; refuse creation on stale, conflicting, incomplete or missing evidence. No automatic rollover. No numerical expiry buffer has been approved, so this rule alone does not authorize market creation.

## 3. Proposed lifecycle states

These are domain states for future implementation; they are not existing on-chain enum values and must not be represented as deployed contract functionality.

| State | Meaning | New staking |
| --- | --- | --- |
| DRAFT | Internal market proposal; identity and schedule not yet fully verified | Blocked |
| ELIGIBILITY_VERIFIED | Exact contract, trade date, expiry evidence, calendar and policy gates passed | Not yet open |
| OPEN | Explicitly activated for the permitted pre-settlement interval | Allowed only while every runtime gate remains valid |
| PAUSE_PENDING | A pause action is durably queued for the exact market | Block immediately at application layer |
| PAUSED | Trading pause is confirmed by authoritative chain read-back | Blocked |
| AWAITING_SETTLEMENT | Target trade date has passed and staking is closed; official final settlement not yet accepted | Blocked |
| SETTLEMENT_CANDIDATE | A source observation has been captured but not yet accepted as final/authoritative | Blocked |
| REVIEW_REQUIRED | Missing, preliminary, stale, corrected, conflicting, disputed or otherwise ambiguous evidence | Blocked |
| SETTLEMENT_VERIFIED | Authorized reviewer has verified exact contract/date/value/finality and evidence package | Blocked |
| RESOLUTION_PENDING | Authorized owner transaction is prepared/submitted under the existing resolution authority | Blocked |
| RESOLVED | Existing contract confirms the authorized resolution on-chain | Existing contract claim rules apply |
| UNAVAILABLE | Required reference/source/schedule cannot be verified; market remains unresolved | Blocked |
| REFUND_REVIEW | A separately approved unavailable-reference policy has been triggered for human review | Blocked; no automatic refund implied |
| REFUNDABLE | Only after an owner-approved policy and verified compatibility with existing contract refund behavior | Existing contract refund rules only |
| CLOSED | Terminal administrative state after claims/refunds and obligations are reconciled | Blocked |

No state transition in this table may bypass the existing contract's authorization or claim/refund protections. In particular, PAUSE_PENDING is not proof of an on-chain pause, SETTLEMENT_VERIFIED is not an on-chain resolution, and REFUND_REVIEW is not permission to issue refunds.

## 4. Required transition guards

1. DRAFT → ELIGIBILITY_VERIFIED: complete, authenticated, current official contract master; exact contract and LTD; approved expiry-risk control; exact target trade date; authenticated complete product-specific calendar; approved data rights and source mapping.
2. ELIGIBILITY_VERIFIED → OPEN: explicit authorized activation; exact product session open; no daily break, holiday, early-close conflict or Nigeria Saturday/Sunday restriction; current trusted source health; creation/staking window policy satisfied.
3. OPEN → PAUSE_PENDING: any fail-closed condition, scheduled product-specific staking cutoff, owner/admin pause, or keeper-detected risk. Persist evidence and idempotent action before any separate transaction submission.
4. PAUSE_PENDING → PAUSED: only after chain reconciliation verifies exact market, factory binding, successful receipt, canonical block, configured confirmations, exact pause event and paused-state read-back. A queued or submitted transaction is not confirmation.
5. OPEN → PAUSE_PENDING → PAUSED → AWAITING_SETTLEMENT: the verified exact-product schedule reaches the owner-approved staking cutoff before the settlement period. AWAITING_SETTLEMENT requires confirmed on-chain pause, unless the immutable contract deadline has independently closed betting. If cutoff verification or pause confirmation is missing, do not claim staking is closed.
6. AWAITING_SETTLEMENT → SETTLEMENT_CANDIDATE: receive official settlement record for the frozen contract and exact target trade date. Preserve source publication time and retrieval time separately.
7. SETTLEMENT_CANDIDATE → SETTLEMENT_VERIFIED: source is authorized for APM's use; record is explicitly final under documented source semantics; exact instrument/date/currency/unit/methodology match; no unresolved correction/conflict; evidence is complete; authorized reviewer signs off.
8. Any state → REVIEW_REQUIRED or UNAVAILABLE: missing/stale/unauthenticated schedule or settlement; wrong instrument/date; preliminary/delayed/indicative value; conflicting sources; unknown finality; provider outage; suspected correction; invalid contract identity; or evidence-integrity failure.
9. SETTLEMENT_VERIFIED → RESOLUTION_PENDING → RESOLVED: only through the existing authorized owner/resolver workflow, with exact evidence reference and on-chain confirmation. AI and keeper do not determine outcomes or submit resolution.
10. Any unavailable-reference path → REFUND_REVIEW: only after a separately approved deadline and policy. REFUNDABLE requires a separate verified contract-compatibility review. Never infer refund eligibility from a timeout alone.

## 5. Settlement evidence record — append-only

Each observation and review decision should be immutable/append-only and include:

- Market ID, chain ID, factory address and exact contract address.
- Exchange, product, frozen contract identifier/month and target exchange trade date.
- Official settlement field/type and methodology version (daily settlement, not last trade, spot, generic close, continuous series or expiry index unless a separately approved rule explicitly says otherwise).
- Settlement numeric value as a decimal-safe representation, currency, unit and tick precision.
- Provider/source identity, licensed entitlement scope reference, source record identifier and mapping version.
- Source publication timestamp, provider retrieval timestamp, ingestion timestamp and timezone/date interpretation.
- Final/preliminary/corrected status and correction lineage; never infer finality from a populated price field.
- Raw evidence location/reference where licensing permits, canonical payload digest, parser version and validation result.
- Calendar/schedule identifier, session window, break/holiday/early-close evidence and staking cutoff.
- Reviewer identity/role, review timestamp, decision, reason and evidence digest.
- Resolution transaction hash, receipt/block information and final on-chain read-back.

Never store API keys, bearer tokens, signed URLs or secret-bearing headers in evidence records or logs. Retention duration and raw-payload retention rights remain unresolved; retain only what the license permits until an approved retention policy exists.

## 6. Correction, dispute and unavailable-reference handling

- Before resolution: preserve all observations; if an official correction appears, invalidate the prior candidate and return to REVIEW_REQUIRED. Only a newly verified final record can proceed.
- After on-chain resolution: do not mutate the historical evidence, silently re-resolve, or automatically reverse the contract outcome. Escalate under an owner-approved dispute policy. Any challenge/refund mechanism requires explicit contract review and tests.
- Missing or delayed settlement: remain unresolved and paused. No generic close, last trade, spot, delayed quote, alternate month, estimate or AI-generated value may be substituted.
- Conflicting sources: REVIEW_REQUIRED until the designated authority and precedence rule are approved and the conflict is resolved.
- Refunds: no timeout, provider failure or unresolved status by itself authorizes a refund. The owner must approve the deadline, eligibility rule and exact compatibility with the existing deployed contract's refund mechanism.

## 7. Roles and separation of duties

- Provider adapter: retrieves and normalizes licensed data; cannot resolve markets.
- Calendar adapter: retrieves authenticated official product schedules; cannot authorize market creation alone.
- Eligibility service: evaluates deterministic policy; fail-closed, no signer.
- Keeper: may request/persist PAUSE only for a market where authorized; cannot resume or resolve.
- Reviewer: verifies settlement evidence under an approved role policy; cannot bypass contract owner authorization.
- Factory Owner: sole authority for resume in the keeper-enabled branch. Resolution authority is NOT Factory-Owner-only in the reviewed source: the market creator (`market.owner()`) OR Factory Owner may resolve. A futures-specific Factory-Owner-only rule requires a separately reviewed contract change.
- AI assistant: may summarize evidence and flag anomalies; cannot choose an outcome, approve finality, or submit a transaction.

## 8. Invariants and regression protection

- No staking when Nigeria local day is Saturday or Sunday, regardless of exchange session.
- No staking during product-specific daily break, holiday, early close, closed session, or from the verified pre-settlement cutoff onward.
- No market opens without authenticated contract master, exact immutable contract identity, approved expiry-risk control, authenticated calendar and written data rights.
- No automatic contract rollover.
- No outcome from a non-final or non-authoritative source.
- No pause marked confirmed without chain reconciliation.
- Keeper cannot resume; only Factory Owner can resume.
- No AI or keeper resolution.
- Claims/refunds for existing valid markets must not be disabled by futures fail-closed logic.
- Futures provider/calendar failures must not affect FAO/FPMA + FX, BNB/APM, auth, wallet, existing market, claims or refunds.
- Existing contract source, deployed contract state, and legacy data must not be rewritten by this design.

## 9. Unresolved owner/product/legal decisions — hard blockers

The following must be researched and approved before implementation or activation; no defaults are silently selected here:

1. Per-product expiry buffer or a defensible alternative risk control based on licensed contract-specific liquidity/volume/open interest. No numeric buffer is approved.
2. Exact user-facing market wording and the definition of target exchange trade date.
3. Authenticated official contract-master and calendar feed for each exchange/product.
4. Licensed provider and written rights for real-time data, public display, prediction-market/reference use, settlement, historical retention, redistribution, derived data/AI and automated operational use.
5. Exact settlement source field and finality/correction semantics for each contract.
6. Provider/exchange publication SLA, escalation deadline and service outage policy.
7. Pre- and post-resolution correction/dispute policy.
8. Unavailable-reference timeout and refund policy, plus proof that the existing contract supports it safely.
9. Reviewer roles, separation-of-duties policy and evidence retention period.
10. Market creation window, cancellation/invalidation procedure and handling if a frozen contract is later suspended or delisted.
11. Production database index migration, database-server/trusted-clock lease semantics, concurrency tests, signer custody, broadcast recovery, worker operations, alerting and runbook for keeper activation.

## 10. Verification plan before any implementation

- Unit tests for every allowed and forbidden state transition.
- Property/invariant tests proving no path reaches OPEN without every required gate.
- Time-zone/DST tests for America/Chicago, Europe/London and Africa/Lagos, including US/UK DST mismatch weeks.
- Calendar fixtures for normal sessions, breaks, holidays, early closes, schedule revisions and incomplete feeds.
- Contract-master fixtures for unknown/ambiguous LTD, stale/conflicting records, no candidate, nearest eligible month and immutable binding.
- Settlement fixtures for preliminary/final/corrected/missing/stale/delayed/conflicting/wrong-contract/wrong-date/wrong-currency records.
- Replay/idempotency and concurrent-worker tests for pause outbox; database replica-set and unique-index migration tests.
- Chain tests for pause submission ambiguity, reorg, confirmation depth, exact event and state read-back.
- Regression tests proving existing FAO/FPMA + FX, BNB/APM, authentication, wallet, market creation, claims and refunds are unchanged.
- Manual owner review of the exact evidence package and user-facing unavailable behavior.


## 12. Contract compatibility audit — verified source-level constraints

A source review of the isolated Solidity branch `feature/phase4-keeper-safety` found constraints that any later implementation must respect. These are observations of that branch's source, not claims about a deployed bytecode instance:

- The Solidity `main` branch was separately checked: its current `MarketFactory.sol` and `PredictionMarket.sol` do not contain the trading-pause or keeper controls. Those controls exist only on the isolated `feature/phase4-keeper-safety` branch, which is 17 commits ahead of and 0 behind `main`. The feature branch also changes `PredictionMarket.sol` to add `tradingPaused`, a trading-open guard and a factory-only pause setter. Thus, no existing deployment or main-branch market gains Keeper protection from this work; activating it would require a separately reviewed new factory/market deployment or migration strategy, which is not approved.\n- `MarketFactory.createMarket(question, deadline, feeBps)` creates the current generic binary market. It does not accept or persist a futures contract ID, contract month, exchange trade date, settlement source, evidence digest or policy version. The immutable futures identity described above therefore cannot be enforced on-chain by this factory version.
- `PredictionMarket.deadline` is immutable and `placeBet` is permitted only before that timestamp and while `tradingPaused == false`. The application lifecycle must not assume that a backend cutoff alone closes on-chain staking. If early cutoff is required, a confirmed on-chain pause must be reconciled before the cutoff; a queued or submitted pause is not enough.
- The factory's `resolveMarket` authorization in this branch permits either the market's `owner()` (the creator) or the Factory Owner. Therefore, the earlier role description saying Factory Owner is the sole resolver was too narrow. Any futures policy requiring Factory Owner-only resolution needs a separately reviewed contract change and tests; it cannot be imposed by documentation or backend checks alone.
- The market's `refundMode` is set automatically only when the winning pool is zero at resolution. The current contract does not expose a general owner-triggered refund mode for provider outage, missing settlement, dispute, or unavailable reference. Such a refund policy is not implementable safely through the existing claim path without a contract design change.
- `claim()` remains available only after `resolved == true`; normal claims pay winning positions, while the existing refund path pays each participant's recorded stakes only when the contract's no-winning-participant refundMode is set. Futures outage handling must not pretend that this is a general cancellation/refund facility.
- `setMarketTradingPaused(false)` in the keeper branch is restricted to Factory Owner; creator/keeper can pause under their respective permissions. This is consistent with the approved Keeper rule, but it does not change the resolver authority above.

**Required architecture decision:** Before any futures market can be created or activated, decide whether to (a) use the existing generic contract only with its current semantics and accept the limitations, or (b) design a separately versioned futures-capable contract that immutably binds the approved contract identity and settlement policy and safely supports the required lifecycle. No choice is made here. Do not retrofit or replace deployed contracts as part of this audit.

The state machine above is an off-chain proposed domain model. It cannot claim stronger guarantees than the deployed contract enforces. In particular, `PAUSE_PENDING` blocks new actions only in the backend/UI until the chain confirms the pause; direct contract calls remain possible until then. If a market's deadline is reached first, the immutable on-chain deadline itself blocks further bets.

## 13. Current disposition

**DESIGNED — NOT IMPLEMENTED; ACTIVATION BLOCKED.**

The Keeper Foundation remains verified and dormant at code/CI level only. Its current production blockers remain open, including live MongoDB/concurrency, database-server clock/lease correctness, explicit unique-index migration, signer/broadcast recovery, worker operations, and live-chain/reorg verification.

The futures catalog must remain read-only, unavailable and non-tradable. No provider integration is possible until credentials and written rights are obtained. No market creation, staking, settlement resolver, automated resolution, refund path, worker, signer, migration, merge or deployment is introduced by this document.

This design deliberately respects the original APM foundation: improve one bounded subsystem at a time, prove it with targeted tests, preserve existing behavior, and require explicit owner approval before consequential activation.


## 14. Contract compatibility and implementation-gap audit — 2026-12-10

**Audit method:** Read-only source inspection of both repositories' `main` and isolated feature branches, branch comparisons, route/service composition, and current CI run #122. No source runtime code or contract was changed by this audit.

### Verified contract facts

1. Solidity `main` has neither `tradingPaused` nor market-scoped Keeper authorization. Those controls exist only in `feature/phase4-keeper-safety`. The feature branch is 17 commits ahead / 0 behind `main`; it is not deployed. Existing deployed markets therefore must not be assumed to have this pause capability.
2. In the Keeper branch, `PredictionMarket.placeBet` requires both `block.timestamp < deadline` and `!tradingPaused`. The immutable deadline is an independent hard stop; a backend-only cutoff cannot stop direct contract calls.
3. In the Keeper branch, `MarketFactory.setMarketTradingPaused` permits the creator, Factory Owner, or market-scoped Keeper to pause. Only Factory Owner may resume. Keeper cannot resolve.
4. `MarketFactory.resolveMarket` permits either `market.owner()` (the creator) or Factory Owner. The earlier statement that Factory Owner is the sole resolver was incorrect and is superseded by section 7 above. A Factory-Owner-only futures resolution policy requires a separately reviewed contract change and tests.
5. `createMarket(question, deadline, feeBps)` does not persist exact exchange contract ID/month, exchange trade date, settlement source, currency/unit, evidence digest, or policy version. The current generic factory cannot enforce immutable futures identity.
6. Existing `refundMode` is activated by the no-winning-pool resolution condition. It is not a general provider-outage, missing-settlement, cancellation, or dispute refund facility. Claims remain dependent on `resolved == true`; no outage refund must be promised or implemented using the current claim path without new contract design.
7. The feature branch's pause event and market read-back can support the current reconciliation design at source level, but no live deployed bytecode, RPC, reorg, or production transaction behavior was verified in this audit.

### Verified backend boundaries and gaps

1. `/api/futures/catalog` is read-only and returns all four futures instruments as unavailable/non-tradable. It does not create markets or invoke a provider.
2. `evaluateCommodityMarketEligibility` composes calendar validation before quote validation, which is the correct fail-closed direction. However, it is not currently a live market activation path.
3. `validateCommodityMarketSession` validates a caller-supplied normalized calendar envelope, timestamp freshness, host suffix, session window and declared breaks. It does not authenticate the feed payload, prove that the source is an official licensed machine-readable feed, or prove that `breaksComplete` is truthful. A caller can supply a structurally valid fabricated envelope. This validator is not an authenticated official-calendar adapter.
4. `validateCommodityMarketQuote` checks provider, configured expected symbol, real-time mode, positive price, timestamp freshness and market-open flag. It does not itself require a non-empty exact contract identifier, currency, quotation unit, settlement methodology or mapping-version evidence; `contract` is currently optional. The provider adapter must enforce those fields before this validator can be used for futures trading.
5. The app branch includes inherited non-futures changes, including commodity-price service/tests and route/server changes, in addition to futures/keeper files. The branch is 135 commits ahead / 0 behind `main`, with merge base `a98a801e1889891f0b13e862308691e05d6f11d8`. The ahead count includes inherited history; it is not a count of changes from this audit. Before any PR/merge, perform a separate scope and regression review of every changed legacy file.
6. CI run #122 completed successfully for backend install, syntax checks and tests, and frontend install/build. This verifies the current branch at CI level; it does not resolve the runtime, licensing, calendar authenticity, deployment, or contract blockers listed here.

### Required correction to lifecycle semantics

- `PAUSE_PENDING` is an application/outbox state, not an on-chain trading lock. It must never be represented to users or downstream services as confirmed paused.
- The lifecycle must require a confirmed on-chain pause before entering `AWAITING_SETTLEMENT` when the staking cutoff precedes the immutable contract deadline. If the transaction cannot be confirmed, the market remains unresolved and operationally blocked; direct contract calls may still be possible until pause confirmation or deadline.
- The current generic contract cannot enforce exact futures identity or a Factory-Owner-only resolver rule. Do not implement a futures settlement resolver against it until the owner chooses and separately approves either a compatible limitation set or a versioned futures-capable contract.
- No refund, auto-resolution, alternate settlement source, automatic rollover, or signer capability is authorized by this audit.

### Audit disposition

**SOURCE-LEVEL AUDIT COMPLETE FOR THIS PASS; IMPLEMENTATION AND ACTIVATION BLOCKED.**

Next engineering task is a read-only design comparison of (A) generic contract reuse with explicit limitations versus (B) a separately versioned futures-specific contract. That comparison must include storage/immutability, pause/cutoff guarantees, resolver authority, settlement evidence binding, claim/refund accounting, migration/deployment isolation, bytecode size, and regression risks. No option is selected in this audit.
