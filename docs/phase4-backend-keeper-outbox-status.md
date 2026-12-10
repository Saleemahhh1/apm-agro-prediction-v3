# Phase 4 Backend Keeper Outbox — Implementation Checkpoint

## Scope delivered on this branch

- Adds a dedicated MongoDB `KeeperAction` collection with a unique idempotency key.
- Stores only a SHA-256 evidence digest and policy/source reason metadata; it does not store browser quote payloads or credentials.
- Supports durable QUEUED → LEASED → SUBMITTED → CONFIRMED lifecycle, plus FAILED.
- Uses atomic MongoDB lease claims and monotonically increasing fencing tokens.
- A stale worker cannot mark a transaction submitted or failed after its lease expires or a newer worker has reclaimed the action; both writes require the current owner, fencing token and unexpired lease.
- The action type is constrained to `PAUSE_MARKET`.
- Adds a read-only chain preflight that checks chain ID, contract code, factory market registration, market-to-factory binding, exact market-scoped keeper authorization, and that the market is unresolved and not already paused. It returns readiness only and cannot submit a transaction.
- Adds a read-only RPC reconciliation service. It verifies chain ID, deployed factory/market code presence, factory market membership, market's factory binding, exact persisted transaction hash, exact factory pause event, transaction success, canonical block hash, confirmation depth and on-chain paused read-back before marking CONFIRMED.
- Reconciliation has no signer and cannot submit transactions.

## Deliberate safety boundary

This remains an outbox, read-only preflight and read-only reconciliation layer. It does not start a background worker, create a wallet, read a private key, sign a transaction, submit an on-chain transaction, or change Render environment variables.

Before a pause-submission worker can be enabled, separate gates remain mandatory:
1. Deploy/verify the exact factory runtime bytecode and keeper authorization for the exact market.
2. Verify chain ID, RPC endpoint, factory address, market membership, current pause state and keeper permission immediately before signing.
3. Integrate an authenticated official exchange calendar and licensed, exact-contract market-data/settlement source.
4. Define bounded retry/backoff, a maximum attempt count, dead-letter/manual-review handling, and recovery for the case where an on-chain transaction is broadcast but the database write of its hash fails. Expired leases are currently reclaimable without an attempt cap; this branch must not be wired to an autonomous worker until that policy is implemented and tested.
5. Define transaction confirmation depth, replacement/reorg reconciliation, nonce management, duplicate-broadcast prevention and operational recovery.
6. Provision and verify the required MongoDB indexes (especially the unique `actionKey` index) through a controlled migration before enabling writes; do not rely on automatic production index creation.
7. Provide restricted signing custody for pause-only permissions; factory-owner resume remains outside this service and requires the owner's separate approval.

## Isolation

- New files only: keeper model, outbox service, read-only reconciliation service, tests and this document.
- No route registration, scheduled timer, worker startup, provider integration or signing configuration.
- Existing FAO, BNB, authentication, wallet, prediction market, claims/refunds and frontend paths are unchanged.
- All futures markets remain catalog-only, unavailable and non-tradable.
- This branch is not merged or deployed.


## Focused hardening review — 2026-12-10

- Failure updates now use the same lease-safety boundary as submission updates: exact action, worker owner, fencing token and unexpired lease.
- Added a unit test for the failure-update filter and invalid fencing/clock inputs.
- This does not introduce a worker, signer, provider integration, transaction sender or production index migration.
- The backend outbox is a safety foundation only. Unlimited lease reclaim is not an approved retry strategy and remains an explicit activation blocker.

## Bounded retry and dead-letter policy — implementation status

The isolated outbox now defines a conservative retry envelope for pause actions:

- Maximum automatic claim attempts: **5**.
- Retryable failures return to QUEUED only while attempts remain.
- Exponential backoff starts at 30 seconds and is capped at 15 minutes.
- Non-retryable failures become terminal FAILED.
- A retryable failure at the attempt limit becomes DEAD_LETTER.
- Expired leases at/above the attempt limit are moved to DEAD_LETTER by the explicit deadLetterExhaustedPauseActions maintenance function.
- Claims exclude exhausted records and respect nextAttemptAt.
- Dead-letter records require human review; no automatic replay or resume is provided.

The retry transition is unit-tested. Database-level concurrency, index migration, maintenance scheduling, alerting and operator review workflow still require integration tests and operational ownership. The maintenance function is not registered or scheduled by the application.

## Broadcast / database-write recovery — activation blocker

A future signer must not broadcast first and only then attempt to persist the transaction hash. The safe design must persist a durable transaction intent (including chain, factory, market, nonce, deterministic transaction hash, action ID and fencing token) before broadcast. The signer must then broadcast the exact same signed transaction on retry, never construct a second transaction merely because the first RPC response timed out.

Signed raw transactions are bearer capabilities and must not be stored in plaintext or ordinary logs. If exact rebroadcast is required, signed payload custody must be encrypted under an approved KMS/HSM-backed mechanism with strict access controls and retention. If that custody, nonce coordination, transaction replacement policy, and crash-recovery state machine are not implemented and tested, automatic broadcasting remains disabled. A read-only reconciler can discover a known hash but cannot recover a hash that was never durably recorded.

No signer, transaction sender, raw transaction storage, worker, scheduler, RPC credential or deployment was added by this change.
