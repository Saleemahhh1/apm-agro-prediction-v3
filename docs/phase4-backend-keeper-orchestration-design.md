# Phase 4 Backend Keeper Orchestration Readiness Audit

**Status:** Read-only architecture audit and implementation specification; no runtime implementation.
**Date:** 2026-12-10
**Audited application branch:** `feature/apm-commodity-intelligence-v2`
**Audited application head:** `11ef6a271f0385ebf65b5f6887ad69652521c9d7`
**Design branch:** `feature/phase4-keeper-safety-design`
**Scope:** Futures-only backend verification, pause orchestration, keeper transaction lifecycle, factory-owner resume evidence and legacy isolation.

## 1. Executive result

The current backend contains the read-only futures catalog and provider-neutral quote/calendar/eligibility validators. It does **not** yet contain a keeper worker, durable pause-action queue/outbox, on-chain transaction coordinator, keeper signer, owner-resume approval workflow, or on-chain action reconciliation service.

This is the correct safe state while provider rights, official source adapters, expiry-risk controls and settlement finality remain unresolved. Do not enable a signer or queue that can act on incomplete evidence.

## 2. Current source observations

Inspected on `feature/apm-commodity-intelligence-v2`:

- `backend/src/server.js`: Express app, MongoDB connection, security middleware, rate-limited API routes and leaderboard indexer startup. It does not start a futures keeper worker.
- `backend/src/routes/futures.js`: `GET /catalog` only; returns `catalog_only`, four configured futures products, `available:false`, `tradable:false`, no price and no signing/action endpoint.
- `backend/src/services/commodityMarketEligibility.js`: calendar-first, quote-second validation composition; returns fail-closed unavailable decisions.
- `backend/src/services/commodityMarketCalendar.js`: validates a normalized snapshot and its fields, but explicitly is not an authenticated exchange source adapter. HTTPS host allowlisting alone cannot authenticate the payload or prove its contents.
- `backend/package.json`: ethers v6 and Mongoose are present; no dedicated durable queue package or keeper process script is currently configured.
- Provider adapter contract and futures integration boundary documents prohibit client-selected symbols, unverified calendars, stale-data tradability, and provider integration before rights/identity/calendar gates close.

## 3. Required backend process separation

Do not run transaction signing inside an Express request handler or a user-facing route.

Recommended deployment separation:

1. **APM API service:** read-only futures catalog/status and authenticated operator evidence views. It has no keeper private key and no resume capability.
2. **Futures Safety Evaluator:** server-side scheduled/event-driven evaluator. It consumes only trusted, validated source adapters and produces a signed/versioned internal decision record. It cannot sign chain transactions.
3. **Durable Pause Outbox / Action Store:** persists pause intents before any transaction is attempted. Use a durable database-backed outbox (MongoDB is already present) or another explicitly selected durable queue. A process-local array, timer-only memory queue, or HTTP request lifecycle is not acceptable.
4. **Restricted Keeper Worker:** separate background process/service with only the dedicated keeper signer secret. It can submit pause calls only for explicitly authorized market addresses. It has no owner key and no resume method/path.
5. **Chain Reconciler:** reads transaction receipts, events and current contract state from trusted RPC endpoints; updates action records only after on-chain verification.
6. **Factory Owner Approval:** separate human-controlled owner/multisig wallet process. Resume is never submitted by the keeper worker or API.

The keeper worker should have independent health/alerting and bounded resource usage. If the API, database, evaluator, queue, worker, RPC or source adapter is unavailable, new staking remains blocked; no service outage can trigger a resume.

## 4. Evidence-to-pause decision pipeline

The evaluator must not consume raw request payloads or frontend-provided booleans. The only valid input is a fully normalized, validated evidence package produced by trusted server-side adapters.

Before a market may be considered eligible, require:
- exact chain ID, factory address, market address and market ID;
- frozen exchange/product/contract-month/official LTD/target trade date;
- reviewed provider-to-contract mapping version;
- valid provider entitlement and documented APM use rights;
- authenticated exchange calendar snapshot with source identity, effective date, holidays, early close and complete intraday breaks;
- quote identity/mode/timestamp/price/currency/unit as relevant to the lifecycle;
- approved product-specific expiry-risk policy and supporting evidence;
- verified staking cutoff schedule;
- settlement lifecycle/finality evidence when resolution is relevant;
- current on-chain lifecycle and pause state read immediately before action.

Any missing, stale, contradictory, unauthenticated or ambiguous evidence must create a BLOCKED decision. A successful provider ping or API health check is not proof of market eligibility.

For an unsafe or unverifiable active market, the evaluator records a pause intent with:
- deterministic reason code;
- market and chain identity;
- evidence snapshot/hash and source timestamps;
- validator outcomes;
- policy/mapping/schedule versions;
- event/version identifier;
- creation time and validity window.

The action intent is persisted before the worker attempts to sign.

## 5. Durable action and idempotency model

A future action record should include, at minimum:

- immutable action ID;
- idempotency key derived from chain ID, factory address, market address, action type, and safety-event/version;
- action type limited to `PAUSE` for keeper actions;
- market ID/address and frozen contract identity;
- pause reason and evidence package/hash;
- policy and adapter versions;
- state (for example `PENDING`, `LEASED`, `SUBMITTED`, `CONFIRMED`, `REVERTED`, `RECONCILIATION_REQUIRED`, `CANCELLED`);
- attempt count, lease owner, lease expiry and fencing/version token;
- transaction hash, nonce, gas/fee metadata, block number/hash and confirmation status;
- expected event and read-back contract state;
- created/updated timestamps and operator/worker identity.

Enforce a unique idempotency index. Serialize actions per market. Use atomic leases/fencing so two workers cannot submit conflicting actions concurrently. A stale job must re-read the current market lifecycle, contract address, chain ID, pause state and evidence version before submission. If a newer event supersedes the queued job, mark the old job stale/cancelled instead of executing it.

Do not retry blindly after timeout. First inspect the original transaction hash/nonce and chain state. Reconcile pending, replaced, mined, reverted and reorged transactions before creating another attempt. Repeated pause requests should be harmless at the orchestrator layer; the contract's current unchanged-state revert must not become an infinite retry loop.

## 6. Keeper transaction boundary

The worker should:
1. Load a pending, unexpired, non-superseded PAUSE action.
2. Acquire an exclusive market-scoped lease.
3. Verify chain ID, configured factory address and deployed bytecode/code hash.
4. Read the factory's market allowlist and current market pause/lifecycle state.
5. Verify that the keeper address is authorized for this exact market on-chain.
6. Confirm the action's evidence and policy versions remain current.
7. Submit only the existing factory pause function with `paused=true`.
8. Persist the transaction hash immediately.
9. Wait for configured confirmations and verify the expected factory and market events.
10. Read the pause state back from the market using an independently configured RPC path.
11. Mark CONFIRMED only when receipt, event and read-back state agree; otherwise alert and set reconciliation required.

Never accept a market address, factory address, chain ID, calldata, ABI, provider symbol, or action type directly from a browser request. Resolve them from server-side allowlists and immutable records. Never expose the keeper signer or signed raw transactions to the frontend.

Use a managed secret store or hardware-backed signing service. Keep the key out of Git, frontend builds, logs, database documents, API responses and general-purpose environment dumps. Restrict outbound access and RPC methods where practical. Establish key rotation/revocation procedures and alert on unexpected keeper activity.

## 7. Factory-owner resume protocol

There must be no API route, worker method, job type, or keeper signer path that can resume.

The backend may prepare a read-only resume-readiness dossier, but the owner/multisig must review and sign the actual factory resume transaction outside the keeper worker.

The dossier must bind:
- chain ID, factory and market addresses;
- market ID and current pause state/reason;
- immutable exchange/product/contract-month/LTD/target date;
- fresh official calendar and current session;
- current licensed provider and exact mapping evidence;
- approved expiry-risk rule and its supporting exact-contract evidence;
- verified staking cutoff and settlement lifecycle state;
- unresolved incident/correction/dispute status;
- policy version and hashes of all supporting evidence;
- current block/read timestamp and dossier expiry.

Resume must be prohibited for a market that has reached settlement cutoff, settlement pending, resolved/refund lifecycle, expired contract, unresolved correction/dispute, or any terminal/irreversible state. Provider recovery alone is never sufficient. A stale/expired dossier must be regenerated. The factory owner should be a multisig or equivalent production governance wallet; current deployed owner identity must be verified rather than assumed.

After an owner-signed resume transaction, the chain reconciler verifies receipt, event and read-back state. The backend must not report the market tradable until the on-chain state and all fresh eligibility gates agree.

## 8. Failure handling and observability

Fail closed for:
- provider/calendar/contract-master/settlement source timeout, authentication error, rate limit or malformed response;
- missing or expired evidence;
- database or outbox unavailability;
- worker crash, key-service outage or signer mismatch;
- RPC disagreement, wrong chain, wrong factory, missing bytecode, transaction revert, prolonged pending transaction, reorg or state mismatch;
- keeper authorization revoked or missing;
- stale queued action or concurrent market lifecycle transition.

Required alerts include pause intent not submitted, pending too long, reverted transaction, confirmation timeout, receipt/event/state mismatch, keeper permission revoked, unexpected pause, repeated source failures, and inability to reconcile chain state.

Logs must be structured and redact credentials, authorization headers, signed URLs, private keys and raw signed transactions. Retain audit evidence according to a separately approved retention policy.

## 9. Legacy isolation

The new evaluator, outbox, worker, chain reconciler, schemas and routes must be futures-only.

Do not:
- alter `/api/commodities` or FAO FPMA/GIEWS price semantics;
- alter `/api/market` BNB/APM behavior;
- reuse the futures evaluator as a dependency of agriculture or BNB routes;
- change login/session/wallet/claim/refund flows;
- add a generic frontend endpoint capable of triggering arbitrary transactions.

The existing futures catalog must remain read-only, unavailable and non-tradable until all activation gates close. No keeper key should be configured in Render or any environment before contract authorization and security reviews are complete.

## 10. Acceptance and operational tests

Before production:
- source adapters reject untrusted or incomplete data;
- missing dependency yields BLOCKED and no resume;
- outbox persists intent before any submission;
- unique idempotency and per-market serialization prevent duplicate/conflicting actions;
- stale/superseded jobs cannot execute;
- keeper can pause only a market for which the on-chain factory has granted permission;
- keeper cannot resume, resolve, alter fees/treasury/ownership or move funds;
- revoked keeper is rejected;
- timeout/replacement/reorg reconciliation does not duplicate actions;
- receipt + event + read-back are all required for confirmed status;
- API/database/worker/RPC/provider failures fail closed;
- owner resume dossier expires and cannot be used for terminal markets;
- owner/multisig resume is separately signed and reconciled;
- claims/refunds continue and FAO/BNB regression suites pass;
- secret scanning confirms no keeper or owner key leakage;
- monitoring, alert delivery and incident runbooks are exercised.

## 11. Open gates

This design does not close:
- provider account, credentials, real-time entitlement and written display/redistribution/prediction-market/settlement rights;
- authenticated official CME/ICE calendar adapters;
- trusted contract master and exact contract identifiers;
- evidence-based per-product expiry-risk buffer;
- official daily settlement finality, correction/dispute and publication SLA;
- owner/multisig identity and deployed factory verification;
- keeper grant/revoke contract implementation and tests;
- production key custody, queue/worker deployment, monitoring and recovery runbooks;
- refund/unavailable-reference policy and evidence retention period.

Until all are closed and implementation/deployment separately approved, keep all futures markets catalog-only, unavailable and non-tradable.

## 12. Change-control boundary

This document is design/audit output only on `feature/phase4-keeper-safety-design`. It does not change backend runtime code, database schema, routes, infrastructure, Solidity, ABI, deployment or `main`. Any implementation must be separately scoped, reviewed, tested, and authorized. No provider integration, keeper secret provisioning, contract redeployment, merge or production deployment is authorized here.
