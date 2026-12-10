# Phase 4 — Trust-Boundary and Activation-Gate Audit

**Audit date:** 2026-12-10  
**Repository:** `Saleemahhh1/apm-agro-prediction-v3`  
**Branch:** `feature/phase4-backend-keeper-orchestrator`  
**Baseline reviewed:** `973179b787ec627e2414c441fa5ee365a04e4ae5`  
**Status:** Read-only code audit. Findings below are activation blockers, not evidence of a currently exposed production endpoint. No runtime behavior is changed by this document.

## Scope and preservation boundary

Reviewed the Phase 4 futures calendar/quote eligibility path, read-only keeper preflight, reviewed artifact verifier, futures registry/chain reader, and Phase 4 lifecycle/registry design notes.

The current futures catalog route remains hard-coded read-only and reports every futures instrument unavailable/non-tradable. The eligibility evaluator is not wired into that route. The registry is not wired into market creation, the keeper worker, signer, resolver, or production database. No provider, worker, signer, contract deployment, migration, or live futures activation is authorized.

Existing agriculture/FAO FPMA + FX, BNB/APM, authentication, wallet, ordinary markets, claims/refunds, and frontend behavior remain outside this audit's change scope.

## Findings

### F4-AUD-001 — Calendar trust is based on a caller-supplied normalized envelope

**Severity:** HIGH — activation blocker; not currently exposed through the futures catalog route.

**Evidence:**
- `backend/src/services/commodityMarketCalendar.js` accepts a plain `calendar` object and checks its claimed exchange, product, timezone, authority, official-looking HTTPS hostname, timestamps, `status: "OPEN"`, and `breaksComplete: true`.
- It does not itself fetch an exchange source, authenticate a server-side fetch result, parse an official source payload, or recompute a digest over retained source evidence.
- `backend/src/services/commodityMarketEligibility.js` composes this validator with quote validation and can return `tradable: true` when both caller-provided normalized envelopes pass.
- A URL on an official hostname and a boolean `breaksComplete` value do not prove that the data came from that source or that every product break/holiday/early close was represented.

**Impact:** If a future route or provider adapter passes untrusted client/cache data into this evaluator, a forged calendar envelope could assert an open session and enable eligibility despite no authenticated official schedule.

**Required remediation before activation:**
1. Define a server-only calendar adapter boundary. The evaluator must accept only a verified adapter result, not a generic client-shaped object.
2. The adapter must fetch from a fixed official source allowlist over TLS, validate the final response host/redirect chain, parse the source's documented schema, and retain permitted raw evidence plus a recomputable digest and parser/version metadata.
3. Verify exact product, exchange, timezone, session, holidays, early closes, and every daily break from the official source; fail closed on unsupported or incomplete source fields.
4. Add adversarial tests proving a caller-forged object, spoofed official URL, omitted break, redirect to an untrusted host, malformed source payload, stale payload, and source/schema drift cannot produce `tradable: true`.
5. Keep the catalog unavailable until this adapter and its tests are reviewed.

No official calendar provider/source schema is selected or integrated by this audit.

### F4-AUD-002 — Keeper preflight treats any non-empty contract bytecode as sufficient identity

**Severity:** HIGH — must be fixed before any separate signer or operational keeper is introduced.

**Evidence:**
- `backend/src/services/keeperPreflight.js` checks chain ID, non-empty factory/market code, factory market membership, market factory binding, market-scoped keeper authorization, unresolved state, and current pause state.
- It does not verify the factory or market runtime bytecode against the reviewed Solidity artifact pins, nor does it compare the supplied factory address with an independently trusted configured factory allowlist.
- On those checks alone it can return `READY_FOR_SEPARATE_SIGNER`.
- The separate futures registry chain reader already has a stronger pattern: it requires an injected bytecode verifier and the reviewed reader constructor pins that verifier to the reviewed artifacts.

**Impact:** A wrong or substituted contract at a configured address could satisfy simple view-call checks and be reported as ready for a later signer. The current preflight does not send transactions, so this is a readiness-integrity gap, not a transaction already broadcast.

**Required remediation before activation:**
1. Require an explicit trusted factory-address allowlist keyed by chain ID.
2. Verify factory and market runtime bytecode against the exact reviewed artifact pins before reporting readiness.
3. Bind the market to the expected factory and, where applicable, the expected token/treasury configuration.
4. Keep the signer separate. Before signing, re-check action identity, lease owner, fencing token, authorization, pause state, and the exact call target/arguments; stale leases must not be signable.
5. Add tests for wrong factory, substituted market code, wrong chain, unauthorized keeper, resolved market, already-paused market, stale lease/fencing token, and RPC failure.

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
- Prior CI Run #207 passed backend syntax/unit tests, disposable MongoDB replica-set integration, and frontend build for the recorded baseline. The separate Vercel status check on that commit was failure due deployment/build-rate limit; it is not a failed frontend build and no new preview was created.

## Ordered next work

1. Fix F4-AUD-002 in the isolated app branch and add focused adversarial tests. Do not add a signer or worker.
2. Design and implement the server-only verified calendar boundary for F4-AUD-001, only after the official source/schema and permitted evidence handling are confirmed.
3. Design the evidence package/storage and retention controls for F4-AUD-003.
4. Keep F4-AUD-004 wording precise and add deterministic offline bundle re-verification only if required by the final assurance model.
5. Re-run complete backend, disposable MongoDB integration, and frontend build checks after each scoped change.
6. Continue read-only BNB Testnet verification only after exact factory, market, token, and creation transaction identifiers are supplied and independently confirmed.

## Explicit non-actions

No change to Solidity source, deployed contracts, frontend, FAO/FPMA, FX, BNB/APM, authentication, wallet, ordinary markets, claims/refunds, production database, production deployment, or main branch. No provider integration, signer, worker activation, market creation, pause/resume, resolution, refund, or live futures activation.
