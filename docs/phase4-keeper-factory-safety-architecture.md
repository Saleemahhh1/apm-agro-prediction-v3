# Phase 4 Keeper / Factory Safety Architecture

**Status:** Design proposal — documentation only; not an implementation authorization.
**Date:** 2026-12-10
**Scope:** APM futures markets (GC, SI, BRN, CL) only. Existing FAO commodity services and existing BNB market flows are out of scope and must remain unchanged.
**Design branch:** `feature/phase4-keeper-safety-design`
**Base:** `11ef6a271f0385ebf65b5f6887ad69652521c9d7`

## 1. Owner-approved authority model

The product owner approved this authority split:

- **Keeper:** may pause trading only. It must never resume a market, resolve an outcome, move user funds, claim on behalf of users, or change immutable market metadata.
- **Factory authority:** the existing authorized factory owner/administrator is the only authority that may resume trading, subject to the complete off-chain readiness checks and an explicit authorized transaction. The factory contract does not autonomously decide that off-chain data is safe.
- **PredictionMarket:** remains the final on-chain enforcement point. While paused, new bets/stakes are rejected.
- **Users:** existing valid claim and refund paths must remain available while trading is paused.

The term “factory resumes” means the authorized factory owner/administrator invokes the factory-controlled resume path. It does not mean an untrusted backend or keeper can call resume.

## 2. Non-negotiable safety invariants

1. Fail closed: missing, stale, malformed, contradictory, unauthenticated, or unavailable safety evidence means trading is blocked.
2. Pause is monotonic with respect to authority: keeper can move an eligible market into paused state, but cannot reverse that state.
3. No automatic resume: provider recovery, a passing health check, or a retry must never itself resume on-chain trading.
4. No user-fund lockout: pause must not add restrictions to valid claim/refund paths.
5. Immutable contract identity: once a futures market is created, its exchange, product, exact contract month/identifier, official last-trade date, target trade date, currency/unit, and mapping/rule version cannot be silently changed or rolled.
6. Separation: futures safety services must not become dependencies of FAO price services or existing BNB market APIs.
7. Evidence before action: every pause/resume decision must be attributable to a reason, evidence snapshot, policy version, actor, and transaction receipt where applicable.
8. No trust in frontend state: all authorization and trading enforcement is server-side and on-chain.

## 3. Proposed end-to-end architecture

```text
Licensed Provider + Authenticated Exchange Sources
                     |
                     v
        Server-side Source Adapters
                     |
                     v
    Quote / Calendar / Contract / Settlement
             Independent Validators
                     |
                     v
          Futures Eligibility Engine
                     |
           +---------+----------+
           |                    |
        BLOCKED              ELIGIBLE
           |                    |
           v                    v
   Safety Orchestrator     Readiness Evidence
           |                    |
           v                    v
  Pause Request Queue     Owner Review / Approval
           |                    |
           v                    v
 Restricted Keeper       Factory Owner Transaction
 (PAUSE ONLY)             (RESUME ONLY)
           |                    |
           +---------+----------+
                     |
                     v
        PredictionMarket on-chain state
                     |
                     v
        Receipt + Event + State Verification
                     |
                     v
           Append-only Audit Evidence
```

The backend may recommend and prepare an action. It cannot make the chain state true by returning an HTTP success response. A pause/resume is considered complete only after the transaction is confirmed, the expected event is present, and the contract state is read back and matches.

## 4. Keeper authorization design

### 4.1 Least privilege

The future contract design should expose a narrowly scoped keeper permission for pause operations only. It should not reuse the factory owner key as the automated keeper key.

Before implementation, inspect the actual Factory and PredictionMarket source and deployed ABI to determine the smallest compatible extension. Prefer a factory-managed keeper allowlist or role with:
- explicit grant/revoke authority held by the factory owner;
- pause-only capability;
- no resume, resolve, fee, ownership, withdrawal, or user-fund permissions;
- per-market scope where practical, otherwise a carefully bounded factory-level pause that cannot affect unrelated legacy markets;
- emitted role-change and pause events;
- safe behavior for unknown market IDs and repeated pause requests.

Do not assume an OpenZeppelin role exists or add a new dependency until the current Solidity source and compiler/dependency versions are inspected.

### 4.2 Compromised or unavailable keeper

- The factory owner must be able to revoke keeper permission.
- Keeper outage must not reopen trading; the backend must report the market as blocked and alert operators.
- Duplicate pause requests must be idempotent at the orchestration layer and harmless at the contract layer.
- A compromised keeper may at worst pause the markets within its explicit scope; it must not resume, resolve, or transfer funds.
- Keep private keys out of source control, frontend bundles, logs, and ordinary configuration files. Use an appropriate managed secret/KMS or hardware-backed signing arrangement when implementation is authorized.

### 4.3 Transaction safety

Use a durable action record and idempotency key derived from chain ID, contract address, market ID, action, and safety-event/version. Serialize conflicting actions per market. Check chain ID, contract address, expected current state, signer role, nonce, gas limits, and transaction replacement policy. Retry only after checking whether the prior transaction was mined or remains pending. Verify receipt, event, and read-back state. Alert on reorgs, reverted transactions, prolonged pending transactions, or state mismatch.

## 5. Resume protocol — factory authority only

Resume must be a deliberate, auditable owner action. A green provider health check is not sufficient.

Before preparing a resume transaction, the backend must produce a fresh readiness package proving, at minimum:
- licensed provider entitlement and permitted use for this APM product;
- exact provider instrument-to-exchange/product/contract-month mapping;
- valid real-time quote only where live quote is needed for eligibility (never substitute delayed/EOD data);
- authenticated, current, product-specific exchange session/calendar including holidays, early closes, DST and breaks;
- Nigeria weekend prohibition satisfied;
- contract master and official LTD verified; fixed contract month unchanged;
- approved product-specific expiry-risk control satisfied using evidence, not an invented universal day count;
- staking cutoff and settlement schedule verifiable for the frozen contract/date;
- no unresolved provider, calendar, settlement, correction, or security incident;
- all on-chain market state and pause reason reconciled.

The readiness package must have a short, explicit validity window and be bound to chain ID, factory/market address, market ID, contract identity, target trade date, policy version, and evidence hashes. If any bound field changes or the package expires, it cannot be used.

The factory owner reviews the evidence and submits the resume transaction from the authorized owner/admin wallet (preferably a multisig for production). Backend automation must never possess resume authority. Record the human approver, evidence package, transaction hash, event, and verified final state.

If a pause was triggered by settlement cutoff, settlement finality, contract expiry, or an irreversible lifecycle transition, ordinary resume is prohibited. Such a market must proceed through the approved settlement/resolution/refund lifecycle, not reopen.

## 6. Market lifecycle and state separation

Do not overload a single boolean to represent every reason a market cannot trade. The design should distinguish:
- lifecycle state (created, pending verification, trading, settlement pending, resolved/refundable);
- safety pause state (not paused / paused);
- eligibility decision (eligible / blocked, with reason codes);
- on-chain trading state (read directly from the contract).

A market is tradable only when all required dimensions agree. Any disagreement, unknown state, stale evidence, or failed chain read results in blocked status.

Candidate pause reason codes include: `PROVIDER_UNAVAILABLE`, `QUOTE_STALE`, `QUOTE_MODE_UNSUPPORTED`, `INSTRUMENT_MISMATCH`, `CALENDAR_UNVERIFIED`, `SESSION_CLOSED`, `EXCHANGE_BREAK`, `NIGERIA_WEEKEND`, `CONTRACT_MASTER_UNVERIFIED`, `EXPIRY_RISK_UNVERIFIED`, `SETTLEMENT_CUTOFF`, `SETTLEMENT_UNVERIFIED`, `SECURITY_INCIDENT`, and `MANUAL_EMERGENCY`. Final enum names and storage/event design require source and ABI review.

## 7. Backend orchestration requirements

The future Safety Orchestrator must:
- consume validated decisions, not raw provider payloads;
- fail closed when any required validator is unavailable;
- persist an action intent before submitting a transaction;
- use a durable queue/outbox and idempotency keys;
- serialize actions per market and prevent stale jobs from acting on newer market state;
- re-read market state immediately before transaction submission;
- handle retries, timeouts, nonce conflicts, chain congestion, reorgs, and RPC disagreement;
- verify on-chain receipt, event and final state;
- maintain append-only audit records and operator alerts;
- expose read-only operational status to the frontend;
- never expose signing keys or allow frontend-triggered keeper signing.

A backend database flag alone must never be treated as proof that a market is paused on-chain.

## 8. Contract compatibility and legacy protection

Before any Solidity change:
1. Read the complete current `MarketFactory.sol`, `PredictionMarket.sol`, interfaces, deployment scripts, tests, and generated artifacts.
2. Record current ABI, storage layout (if upgradeable), compiler settings, deployed addresses, and all existing call sites.
3. Confirm whether markets are immutable/non-upgradeable clones or another deployment pattern.
4. Confirm whether creator pause and factory-owner resume already exist and how factory authorization is enforced.
5. Model any keeper permission without changing existing function selectors or semantics unless a separate compatibility review explicitly approves it.
6. Add regression tests proving existing create-market, bet, claim, refund, resolve, fee and ownership behavior remains unchanged.
7. Re-run compilation, full test suite, EIP-170 size checks, and inspect ABI/artifact diffs.
8. Do not redeploy, migrate, merge, or change existing deployed markets without separate explicit approval.

The current branch history records an existing pause guard and tests, but this document does not assert that the proposed keeper role is already implemented. Source-level verification is still required before deciding whether a contract change is necessary.

## 9. Required security and failure tests

At minimum:
- unauthorized address cannot pause or resume;
- keeper can pause only within authorized scope;
- keeper cannot resume, resolve, withdraw, or modify market parameters;
- factory owner can resume only through the approved authority path;
- repeated pause is safe and idempotent;
- unknown market IDs and wrong chain/contract are rejected;
- paused market rejects new bets;
- valid claims and refunds continue while paused;
- stale queued jobs cannot pause/resume a newer lifecycle state incorrectly;
- provider/calendar/RPC/database/queue outage fails closed;
- transaction timeout/replacement/reorg is reconciled without duplicate unsafe action;
- owner revocation takes effect;
- old market creation, trading, resolution, claims, refunds, and FAO/BNB frontend/backend flows pass regression tests.

## 10. Explicitly unresolved gates

This design does not close these Phase 4 gates:
- provider account, API entitlement and written redistribution/prediction-market/reference-settlement rights;
- authenticated official exchange calendar feed/adapter;
- trusted official contract master and exact active contract identifiers;
- evidence-based product-specific expiry-risk thresholds;
- official daily settlement source, finality/correction semantics and publication SLA;
- unresolved settlement, dispute and refund policy;
- keeper custody, multisig/owner operations, monitoring and incident runbooks;
- final Solidity source/ABI/storage compatibility audit.

Until all gates are closed and separately approved, futures remain catalog-only, unavailable and non-tradable. No live provider integration is authorized by this design.

## 11. Change-control boundary

This commit is documentation-only on `feature/phase4-keeper-safety-design`, branched from the existing APM v3 feature head. It must not be merged into `main`, deployed, or treated as authorization to change Solidity, backend runtime code, ABI, database schema, or infrastructure.

Any implementation proposal must first identify exact files and functions, explain why the change is necessary, list legacy compatibility risks, specify tests, and be reviewed before code changes. Main, existing deployments, and the separate Solidity repository remain untouched.
