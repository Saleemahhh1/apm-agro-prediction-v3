# Phase 4 — Trust-Boundary and Activation-Gate Audit

**Audit date:** 2026-12-10  
**Repository:** `Saleemahhh1/apm-agro-prediction-v3`  
**Branch:** `feature/phase4-backend-keeper-orchestrator`  
**Baseline reviewed:** `973179b787ec627e2414c441fa5ee365a04e4ae5`  
**Status:** Updated remediation tracking after the audit. F4-AUD-001 is now fail-closed but the official adapter remains unimplemented; F4-AUD-002 code remediation is implemented and tested but not operationally activated; F4-AUD-003 and F4-AUD-004 remain open.

## Scope and preservation boundary

Reviewed the Phase 4 futures calendar/quote eligibility path, read-only keeper preflight, reviewed artifact verifier, futures registry/chain reader, and Phase 4 lifecycle/registry design notes.

The current futures catalog route remains hard-coded read-only and reports every futures instrument unavailable/non-tradable. The eligibility evaluator is not wired into that route. The registry is not wired into market creation, the keeper worker, signer, resolver, or production database. No provider, worker, signer, contract deployment, migration, or live futures activation is authorized.

Existing agriculture/FAO FPMA + FX, BNB/APM, authentication, wallet, ordinary markets, claims/refunds, and frontend behavior remain outside this audit's change scope.

## Findings

### F4-AUD-001 — Calendar trust is now fail-closed; official source adapter remains outstanding

**Severity:** HIGH — activation blocker; caller-supplied normalized envelopes are rejected.

**Evidence:**
- The initial audit found that `backend/src/services/commodityMarketCalendar.js` trusted a caller-supplied normalized envelope.
- Remediation now requires an unexported process-local `WeakSet` trust marker before any normalized snapshot can be considered. No public registration helper exists, so caller-created objects, JSON copies, spoofed authority fields and official-looking URLs cannot pass.
- As no reviewed official CME/ICE adapter currently registers a verified snapshot, all supplied calendar envelopes return `calendar_source_unverified`; the gate remains intentionally closed.
- `backend/src/services/commodityMarketEligibility.js` composes this validator with quote validation and can return `tradable: true` when both caller-provided normalized envelopes pass.
- A URL on an official hostname and a boolean `breaksComplete` value do not prove that the data came from that source or that every product break/holiday/early close was represented.

**Impact after remediation:** Forged envelopes cannot assert an open session. The remaining limitation is that no authentic official schedule can currently make the gate pass; this safely prevents trading but means live futures remain unavailable.

**Remediation completed:**
- Caller-supplied normalized objects cannot pass the trust boundary.
- Adversarial tests cover forged authority, spoofed URL, `breaksComplete`, and all four supported instruments.
- CI Run #213 passed backend syntax/unit tests, disposable MongoDB integration, and frontend build.

**Still required before activation:**
1. Implement the private server-only CME/ICE adapter that alone can register a snapshot after a real official-source fetch and schema validation.
2. Validate redirects/final host, TLS, exact product, timezone, sessions, holidays, early closes, daily breaks, publication/retrieval timestamps, and evidence digest.
3. Add source fixture and adversarial tests for malformed payloads, missing breaks, stale data, redirect attacks and schema drift.
4. Keep all markets unavailable until this adapter is implemented, reviewed and licensed evidence retention is settled.

### F4-AUD-002 — Keeper preflight hardened against substituted contracts and stale leases

**Severity:** HIGH — code remediation implemented; operational activation remains blocked.

**Evidence:**
- `backend/src/services/keeperPreflight.js` now requires a leased `PAUSE_MARKET` action, current worker lease owner, positive fencing token, unexpired lease, read-only provider, expected chain, chain-specific trusted factory/token/treasury configuration, and an injected reviewed bytecode verifier.
- It verifies factory and market runtime bytecode, factory allowlist, market membership, market-scoped keeper authorization, factory/token/treasury bindings, unresolved state and current pause state before returning `READY_FOR_SEPARATE_SIGNER`.
- Focused adversarial tests cover wrong factory, bytecode mismatch, missing verifier/config, stale lease/fencing token, token/treasury mismatch and RPC failure.
- CI Run #210 passed all jobs.
- The separate futures registry chain reader already has a stronger pattern: it requires an injected bytecode verifier and the reviewed reader constructor pins that verifier to the reviewed artifacts.

**Impact after remediation:** The preflight no longer reports readiness based on getters alone. It remains read-only and has no signer or transaction-send capability; production trusted configuration, a separately implemented signer-side recheck, live-chain validation and operations controls remain mandatory.

**Remaining activation gates:**
1. Supply and independently verify production chain-specific factory/token/treasury configuration.
2. Add a separate signer component only after a separate explicit approval; it must repeat action identity, lease, fencing, authorization, exact call target and argument checks immediately before signing.
3. Test against the exact deployed BNB Testnet factory/market bytecode and real RPC/reorg conditions.
4. Keep the worker dormant until monitoring, recovery, alerting, key custody and incident runbooks are reviewed.

### F4-AUD-003 — Evidence digests are stored without the underlying evidence package

**Severity:** HIGH — operational evidence-governance blocker.

**Evidence:**
- The registry stores hashes, source URLs, retrieval times and version labels.
- The registry design explicitly states that evidence hashes are not the evidence files themselves and that a controlled evidence store, access control, retention, and digest recomputation remain outstanding.
- Mongoose `immutable` schema flags do not protect against privileged database operators.

**Impact:** A hash cannot independently support a later review if the corresponding source payload/package is unavailable, cannot be re-hashed, or its retention/use is not permitted by the data license.

**Required remediation before activation:**
1. Decide evidence storage and retention based on official-source/provider rights.
2. Store immutable evidence objects or durable permitted references, with access controls and content digest recomputation.
3. Record parser version, source publication time, retrieval time, and reviewer decision as append-only evidence.
4. Define privileged-operator audit, backup, deletion/retention, and incident procedures.
5. Test that missing, altered, or inaccessible evidence blocks registration/review.

### F4-AUD-004 — Runtime bytecode verification and build provenance are distinct checks

**Severity:** MEDIUM — documentation/verification boundary to preserve.

**Evidence:**
- `createPinnedHardhatArtifactVerifier` checks the shape of the pinned metadata and compares deployed runtime bytes (after masking pinned immutable ranges) with the pinned normalized runtime hash.
- The runtime verifier does not independently download or recompute the artifact bundle SHA-256, build-info SHA-256, package-lock hash, source-file SHA-256, or compiler-settings fingerprint. Those were reviewed offline from the retained artifact bundle and recorded in the pin metadata.
- The separate build-info-aware verifier does inspect artifact/build-info consistency when those inputs are supplied.

**Impact:** It would be inaccurate to describe a successful runtime check as a fresh end-to-end revalidation of the original source/build bundle. The current check establishes runtime equivalence to the reviewed pinned template, with immutable slots separately validated by on-chain getters in the chain reader.

**Required remediation before activation:**
1. Keep the offline reviewed-bundle verification record and exact bundle accessible to reviewers.
2. If continuous provenance revalidation is required, add a separate deterministic bundle verifier that recomputes the pinned hashes from the actual artifact/build-info/source/lock/config files.
3. Keep runtime identity verification and build provenance verification as separately reported results; never collapse them into one generic "verified" flag.

## Verified positive controls

- Futures catalog route returns `catalog_only`, no price, and `available: false` / `tradable: false` for all four products.
- Quote validation rejects missing provider mapping, symbol mismatch, non-real-time quote modes, invalid/nonpositive price, malformed/future/stale timestamp, and a caller-supplied `marketOpen` value other than `true`.
- Eligibility composition obtains `marketOpen` from the calendar validator rather than accepting it as a direct evaluator argument.
- Registry chain reader requires a bytecode verifier, checks chain/factory/market/token/treasury/creator/deadline/fee/resolution/creation receipt/event/canonical block/confirmations, and captures runtime code hashes.
- Reviewed futures registry remains dormant and is not connected to a route, market creation, worker, signer, resolver, or production DB.
- Keeper preflight remains read-only and has no signer, transaction builder, or send method.
- CI Run #213 passed backend syntax/unit tests, disposable MongoDB replica-set integration, and frontend build after the calendar fail-closed change. CI Run #210 passed all jobs after Keeper Preflight hardening. Barchart adapter CI is tracked separately and must complete before its code is treated as verified.

## Ordered next work

1. Complete Barchart OnDemand adapter tests and verify actual account entitlement, exact symbols and licensing before making a real request.
2. Implement the private official CME/ICE calendar adapter; keep the current fail-closed trust boundary intact.
3. Complete evidence package/storage and retention controls for F4-AUD-003 only within the data license.
4. Add deterministic offline artifact-bundle re-verification for F4-AUD-004 and keep it separate from runtime bytecode identity.
5. Complete settlement/finality and frozen contract-month integration; do not substitute last trade or delayed data.
6. Re-run complete backend, disposable MongoDB integration, and frontend build checks after each scoped change.
7. Continue read-only BNB Testnet verification only after exact factory, market, token, and creation transaction identifiers are supplied and independently confirmed.

## Explicit non-actions

No change to Solidity source, deployed contracts, frontend, FAO/FPMA, FX, BNB/APM, authentication, wallet, ordinary markets, claims/refunds, production database, production deployment, or main branch. Provider adapter code is now present but no live provider request has been made; no API key/account entitlement or licensed symbol map is configured. No provider route, signer, worker activation, market creation, pause/resume, resolution, refund, or live futures activation.
