# Phase 4 — Generic Futures Registry Foundation

Status: **DORMANT CODE-LEVEL FOUNDATION — NOT LIVE, NOT PRODUCTION-READY**

## Why generic contracts are reused

The existing APM binary PredictionMarket can represent YES/NO positions, token escrow, immutable betting deadline, resolution and claims. This work deliberately does not redesign or replace that contract system. The futures-specific identity is stored in a separate backend registry keyed by chain ID, factory address and market address.

## Added on the isolated backend keeper branch

- `FuturesMarketRegistry`: immutable market-to-futures binding, including exact provider contract ID, contract month, target exchange trade date, official last-trade date, official daily-settlement method, currency/unit, verified cutoff, on-chain deadline, creator, token, immutable market treasury, fee, creation transaction hash, canonical creation block number/hash, deployed factory/market runtime code hashes, contract-master evidence digest, calendar evidence digest, and version identifiers.
- `FuturesMarketEvidence`: append-only evidence record schema with unique registry/type/hash identity.
- `futuresMarketRegistry.js`: strict validation and an injected read-only chain identity gate. It refuses mismatched chain, factory, market, creator, factory/market token, deadline, fee, resolution state, or creation transaction. Duplicate registration compares every frozen field, not a partial subset.
- `futuresMarketRegistryRepository.js`: MongoDB session transaction adapter; registry and initial contract-master/calendar evidence are written in one transaction. It intentionally exposes no update/delete method.
- `futuresMarketChainReader.js`: read-only ethers provider adapter verifies chain ID, deployed code presence, factory market membership, factory/market token identity, market creator/owner, deadline, fee, unresolved state, successful creation receipt, exact MarketCreated event, canonical block hash, and configurable confirmation depth. It records the canonical creation block and keccak runtime-code hashes, and permits contract-wallet creators while requiring the factory creation event creator to match the market owner. It accepts a provider only and has no signer/send method.
- `hardhatArtifactVerifier.js`: includes the build-info-aware verifier and a provenance-pinned runtime verifier. The pinned verifier masks only compiler-declared immutable slots and compares the remaining runtime bytes against the reviewed normalized-runtime hash. `createReviewedFuturesMarketChainReader` wires these exact pins into the read-only chain reader; callers cannot accidentally pass a permissive verifier through that helper. Linked libraries are rejected unless a reviewed linker-aware verifier is supplied.
- `reviewedHardhatArtifactPins.js`: records exact Solidity source commit, compiler/Hardhat versions, compiler settings fingerprint, source hashes, build-info SHA-256, lockfile/config hashes, artifact fingerprints, runtime lengths, and immutable-reference offsets for `MarketFactory` and `PredictionMarket`.
- Additional unit tests exercise repository transaction boundaries, mocked JSON-RPC chain identity/finality, immutable-aware artifact fingerprint verification, pinned runtime matching, rejection of modified non-immutable bytes, and treasury mismatch rejection.
- `futuresMarketRegistryMongo.integration.test.js` runs against a disposable single-node MongoDB replica set in CI. CI Run #171 verified atomic registry/evidence persistence, rollback on failed evidence insertion, unique market identity enforcement, and creation of the required compound index. CI Run #180 also passed backend syntax/unit tests and the MongoDB replica-set integration job after the chain-evidence fields were added.
- Registration is deliberately exposed only through an injected repository contract. `createWithEvidence` MUST commit the registry record and both initial evidence records in one MongoDB transaction. The unique compound registry index is the duplicate-registration boundary. Concurrent identical registrations converge; conflicting mappings are rejected.
- Unit tests cover product/exchange/timezone mapping, exact contract identity, calendar and master evidence provenance, cutoff/deadline equality, invalid dates, mismatch rejection, and immutable mapping conflict.

## Explicit boundaries

This is not an API route and is not wired into market creation, the catalog, frontend, keeper worker, signer, resolver, or production MongoDB. No existing markets are registered or changed. Futures catalog remains unavailable and non-tradable.

The chain reader implementation is unit-tested against a mocked JSON-RPC provider, including contract-wallet creation and immutable chain-evidence capture. Reviewed Artifact Build #8 (Solidity workflow run `48528261494`) generated the exact artifact bundle from source commit `bb9c7239e1a024a31fdfd2a8d0704bc792f0385d`; its artifact was downloaded and inspected. Provenance confirms solc `0.8.20`, Hardhat `2.30.0`, optimizer enabled with 200 runs, EVM target `paris`, and no linked libraries. Artifact deployed bytecode matched the corresponding compiler build-info byte-for-byte. The reviewed bundle SHA-256 is `951c2429fec4d3b261f117d2a3aa677984d2b77a22299949f8d6955fb803950a`. The pinned verifier now compares runtime bytecode after masking only compiler-declared immutable slots; the exact pin metadata is in `backend/src/config/reviewedHardhatArtifactPins.js`. Factory and market immutable values are checked separately through on-chain getters, including the market's `treasury()` getter. The treasury address is now required and frozen in the registry, and a mismatch blocks registration.

APM CI Run #206 (`48532859175`) passed all three jobs on the reviewed-pin and treasury-verification implementation: backend syntax/unit tests, disposable MongoDB replica-set integration, and frontend build. Earlier failed runs exposed incomplete treasury test fixtures and one incorrect synthetic immutable-slot test expectation; both were corrected before Run #206. This is still mocked-RPC verification only. No exact BNB Testnet factory/market deployment addresses and creation transaction hashes have been supplied or independently verified, so a live read-only testnet comparison has not been performed. A browser or client payload must never be trusted as chain evidence.

The registry's evidence hashes are not the evidence files themselves. A controlled evidence store, access controls, retention, digest recomputation, and append-only operational enforcement are still required. The repository adapter has passed a disposable MongoDB replica-set CI integration test, including atomic commit/rollback and unique-index verification. This is not a production migration: the production database still requires a separately reviewed index migration and verification. Mongoose schema `immutable` flags are not a security boundary against privileged database operators.

No numerical freshness window or expiry buffer is invented by this change. The trusted provider/calendar adapters must enforce their approved freshness and session policies before registration. Contract-month eligibility, exchange holiday/early-close/break validation, provider licensing, active symbol mapping, official settlement availability/finality/correction policy, resolver governance, outage/refund policy, and post-settlement dispute handling remain activation blockers.

## Preservation

- No Solidity source, ABI, deployment script, deployed contract, frontend, FAO/FPMA commodity flow, FX provenance, BNB/APM quote flow, authentication, wallet, ordinary-market, claims or refund code was changed by this registry work.
- No changes to `main`; no merge, PR merge, deployment, contract deployment, production DB migration, live market creation, pause, resolution or claim action.
- The existing keeper branch remains a separate dormant safety foundation. Keeper CI and Solidity CI do not establish live chain or production database safety.

## Required next gates

1. Obtain and independently verify exact BNB Testnet factory, market, token and creation-transaction identifiers; run the pinned verifier against read-only RPC and confirm all immutable getters, canonical receipt/block, and confirmation depth.
2. Implement authenticated official contract-master and exchange-calendar evidence ingestion, retaining source payloads and recomputing evidence digests.
3. Close contract expiry-risk buffer, exact product session cutoff, provider license, active-contract mapping and official settlement finality/correction policy.
4. Close resolver authority and outage/refund/dispute rules.
5. Complete live Mongo index migration review, operational evidence retention, trusted clock policy, worker/signer runbooks and alerting before considering any operational activation.
6. Run complete regression checks and obtain separate approval before any route, UI, provider, worker, signer, contract, migration or deployment activation.

A successful CI run verifies code-level tests/build only. It does not establish live chain identity, production database safety, provider licensing, or live futures readiness, and it does not change this status to live or production-ready.
