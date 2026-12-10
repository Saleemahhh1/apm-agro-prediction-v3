# Phase 4 — Generic Futures Registry Foundation

Status: **DORMANT CODE-LEVEL FOUNDATION — NOT LIVE, NOT PRODUCTION-READY**

## Why generic contracts are reused

The existing APM binary PredictionMarket can represent YES/NO positions, token escrow, immutable betting deadline, resolution and claims. This work deliberately does not redesign or replace that contract system. The futures-specific identity is stored in a separate backend registry keyed by chain ID, factory address and market address.

## Added on the isolated backend keeper branch

- `FuturesMarketRegistry`: immutable market-to-futures binding, including exact provider contract ID, contract month, target exchange trade date, official last-trade date, official daily-settlement method, currency/unit, verified cutoff, on-chain deadline, creator, token, fee, creation transaction hash, contract-master evidence digest, calendar evidence digest, and version identifiers.
- `FuturesMarketEvidence`: append-only evidence record schema with unique registry/type/hash identity.
- `futuresMarketRegistry.js`: strict validation and an injected read-only chain identity gate. It refuses mismatched chain, factory, market, creator, factory/market token, deadline, fee, resolution state, or creation transaction. Duplicate registration compares every frozen field, not a partial subset.
- `futuresMarketRegistryRepository.js`: MongoDB session transaction adapter; registry and initial contract-master/calendar evidence are written in one transaction. It intentionally exposes no update/delete method.
- `futuresMarketChainReader.js`: read-only ethers provider adapter verifies chain ID, deployed code presence, factory market membership, factory/market token identity, market creator/owner, deadline, fee, unresolved state, successful creation receipt, exact MarketCreated event, canonical block hash, and configurable confirmation depth. It accepts a provider only and has no signer/send method.
- Additional unit tests exercise repository transaction boundaries and mocked JSON-RPC chain identity/finality checks.
- Registration is deliberately exposed only through an injected repository contract. `createWithEvidence` MUST commit the registry record and both initial evidence records in one MongoDB transaction. The unique compound registry index is the duplicate-registration boundary. Concurrent identical registrations converge; conflicting mappings are rejected.
- Unit tests cover product/exchange/timezone mapping, exact contract identity, calendar and master evidence provenance, cutoff/deadline equality, invalid dates, mismatch rejection, and immutable mapping conflict.

## Explicit boundaries

This is not an API route and is not wired into market creation, the catalog, frontend, keeper worker, signer, resolver, or production MongoDB. No existing markets are registered or changed. Futures catalog remains unavailable and non-tradable.

The chain reader implementation is now present and unit-tested against a mocked JSON-RPC provider. It requires an injected immutable-aware bytecode verifier and fails closed if that verifier is absent or rejects either contract. The production artifact-aware verifier itself is not yet implemented; before any real endpoint is trusted, verify artifact/compiler/optimizer settings, implement the immutable-aware verifier, and perform a read-only testnet integration test. A browser or client payload must never be trusted as chain evidence.

The registry's evidence hashes are not the evidence files themselves. A controlled evidence store, access controls, retention, digest recomputation, and append-only operational enforcement are still required. The repository adapter is implemented but has only unit-level transaction-boundary tests; it has not yet been exercised against a real disposable MongoDB replica set. The unique compound index must be built and verified through a controlled migration before use. Mongoose schema `immutable` flags are not a security boundary against privileged database operators.

No numerical freshness window or expiry buffer is invented by this change. The trusted provider/calendar adapters must enforce their approved freshness and session policies before registration. Contract-month eligibility, exchange holiday/early-close/break validation, provider licensing, active symbol mapping, official settlement availability/finality/correction policy, resolver governance, outage/refund policy, and post-settlement dispute handling remain activation blockers.

## Preservation

- No Solidity source, ABI, deployment script, deployed contract, frontend, FAO/FPMA commodity flow, FX provenance, BNB/APM quote flow, authentication, wallet, ordinary-market, claims or refund code was changed by this registry work.
- No changes to `main`; no merge, PR merge, deployment, contract deployment, production DB migration, live market creation, pause, resolution or claim action.
- The existing keeper branch remains a separate dormant safety foundation. Keeper CI and Solidity CI do not establish live chain or production database safety.

## Required next gates

1. Implement and review the transaction-backed Mongo repository adapter and verify the unique index on a disposable replica-set integration environment.
2. Implement a separately reviewed read-only chain reader and test it against a controlled local chain fixture and then a read-only testnet endpoint.
3. Add explicit immutable calendar/master evidence storage, digest verification, and source authentication.
4. Close the contract expiry-risk buffer, exact product session cutoff, provider license, active-contract mapping and official settlement finality/correction policy.
5. Close resolver authority and outage/refund/dispute rules.
6. Run complete regression checks and obtain separate approval before any route, UI, provider, worker, signer, contract, migration or deployment activation.

A successful CI run will verify code-level tests/build only. It will not change this status to live or production-ready.
