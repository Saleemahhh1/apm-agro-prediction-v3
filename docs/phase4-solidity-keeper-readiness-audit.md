# Phase 4 Solidity Keeper Readiness Audit

**Status:** Read-only source audit complete; keeper implementation NOT started.
**Date:** 2026-12-10
**Repository:** `Saleemahhh1/Apm-hardhat-contract`
**Audited branch:** `feature/phase4-market-trading-guard`
**Audited head:** `3c168a540531229abbc5eb284cf24a1a1d05019f`
**Compiler:** Solidity 0.8.20; optimizer enabled, 200 runs.
**Scope:** MarketFactory / PredictionMarket pause, resume, resolution, claims/refunds, existing tests and deployment assumptions.

## 1. Executive result

The current contracts already implement a useful factory-mediated pause guard. The requested restricted keeper is **not implemented** yet.

The existing source supports:
- market creator or factory owner can pause through the factory;
- factory owner alone can resume;
- PredictionMarket accepts pause-state changes only from its immutable factory;
- `placeBet` is blocked while paused;
- `claim` has no pause modifier, so valid normal claims and refund-mode claims remain callable after resolution;
- resolution remains restricted to the market creator or factory owner through the factory.

The least disruptive path is to extend the existing factory authorization gate with an explicitly scoped keeper pause permission, while leaving PredictionMarket's factory-only setter and existing creator/owner authority semantics intact. This is a design recommendation, not a code change.

## 2. Source-level findings

### 2.1 MarketFactory.sol

Inspected `contract/MarketFactory.sol` (blob `b470f410b1514a3a144cc7e2bbab73ca4195f1bc`).

- `MarketFactory` inherits OpenZeppelin `Ownable` and `ReentrancyGuard`.
- Constructor sets `Ownable(msg.sender)`; the deployer becomes factory owner initially.
- `isMarket` is the existing market allowlist.
- `setMarketTradingPaused(address,bool)` rejects unknown markets.
- For pause, current authorized callers are `market.owner()` (the creator) or `owner()` (factory owner).
- For resume, current code requires `msg.sender == owner()`.
- The factory calls `market.setTradingPaused(_paused)` and emits `MarketTradingPauseUpdated`.
- `resolveMarket` is separately authorized for market owner or factory owner; keeper has no resolution authority.
- There is no keeper mapping, keeper role grant/revoke function, per-market keeper scope, or keeper-specific event today.

### 2.2 PredictionMarket.sol

Inspected `contract/PredictionMarket.sol` (blob `c214ae41f71169c180903a64c08bbed5e20b0563`).

- The market stores an immutable factory address.
- `setTradingPaused(bool)` is `onlyFactory`; external EOAs cannot directly toggle the market.
- The `tradingOpen` modifier is applied to `placeBet`.
- `claim` is not gated by `tradingOpen` or `tradingPaused`.
- Refund mode is handled inside `claim`, also without a pause gate.
- `setResult` is `onlyFactory` and is not gated by pause; the factory performs the separate creator/factory-owner authorization.
- The market owner is set to the creator passed by the factory at construction.

### 2.3 Existing tests

Inspected `test/MarketTradingPause.test.js` (blob `4693730c9479691e37c8af33a79857105c150c41`).

The existing suite covers:
1. initially unpaused normal trading;
2. creator can pause but cannot resume;
3. factory owner can resume;
4. factory owner can pause;
5. unrelated wallet cannot pause;
6. unknown market and unchanged pause state are rejected;
7. betting is blocked while paused and works after authorized resume;
8. deadline remains enforced after resume;
9. normal reward claims remain available after pause and resolution;
10. refund claims remain available after pause and refund-mode resolution;
11. existing resolution authorization is preserved.

Inspected `test/ContractSize.test.js` (blob `b3f8ab104ac9f70db38f916dfccac1ddd56996d8`): checks MarketFactory and PredictionMarket runtime bytecode against EIP-170's 24,576-byte limit.

The Hardhat CI workflow runs compile and `npm test`. GitHub Actions Run #8 (`48445172416`) for audited head `3c168a5...` completed successfully. This verifies the existing test suite and size checks, not the not-yet-written keeper behavior.

## 3. Recommended minimal keeper extension

Subject to a separate implementation review and authorization:

1. Add factory-managed keeper authorization scoped per market, not a global unrestricted pause key. Conceptually, authorization is keyed by both market and keeper address.
2. Only the factory owner may grant or revoke a keeper for a known market.
3. In the existing `setMarketTradingPaused(_market, true)` branch, allow the market creator, factory owner, or a keeper explicitly authorized for that exact market.
4. Keep the `false` branch strictly factory-owner-only. Do not create any keeper resume path.
5. Keep `PredictionMarket.setTradingPaused` factory-only; no keeper address is added to PredictionMarket and no direct keeper call is introduced.
6. Emit explicit grant/revoke events and preserve the existing pause event.
7. Keep unknown-market rejection and unchanged-state rejection. The backend orchestrator must read current on-chain state before submitting, making duplicate requests idempotent off-chain.
8. Keep keeper permission independent from resolution, treasury, fees, ownership, withdrawals, claims and refunds.
9. Preserve existing creator pause permission for legacy compatibility unless a separate product decision explicitly changes it.
10. Revoke a compromised keeper at the factory. A keeper's maximum authority is to pause only the markets for which it was explicitly authorized.

A market-scoped mapping is preferred over a factory-wide keeper role because a compromised key should not be able to pause every legacy or unrelated market.

## 4. Owner and deployment security

The factory constructor assigns ownership to the deployer. The inspected deployment script uses the first configured signer as deployer. For production, the factory owner should be a properly controlled multisig or equivalent governance wallet before any production deployment. This audit does not establish the owner of any currently deployed factory.

The repository README lists historical deployment addresses, but this audit did not verify their chain, runtime bytecode, owner, or whether they correspond to the currently audited source. Do not assume the new source changes an already deployed factory. Existing non-upgradeable deployments cannot gain a new keeper mapping without a separately reviewed new deployment/migration strategy.

## 5. Compatibility risks and safeguards

- Adding a mapping and owner-only grant/revoke functions to a non-proxy factory changes its bytecode and ABI, but does not change the constructor or existing function selectors if implemented additively.
- Existing deployed factory instances will not gain this capability.
- Existing markets created by an older factory remain governed by that factory's code and authorization.
- Do not edit PredictionMarket unless later analysis proves it is necessary; the current factory-only setter already provides a clean enforcement boundary.
- Do not change `createMarket`, constructor parameters, `placeBet`, `claim`, `setResult`, fee logic, treasury behavior, or existing event signatures for this feature.
- Before implementation, confirm all deployment addresses, factory/market ABIs, chain IDs, and frontend/backend call sites.
- Any new deployment or migration requires a separate explicit owner approval; no redeployment is authorized by this audit.

## 6. Required new keeper tests before implementation is considered complete

- unregistered keeper cannot pause;
- keeper authorized for Market A can pause Market A;
- same keeper cannot pause Market B unless separately authorized;
- keeper cannot resume any market;
- keeper cannot resolve a market or change fees/treasury/ownership;
- factory owner can grant and revoke a keeper;
- revoked keeper immediately loses pause authority;
- non-owner cannot grant/revoke;
- grant/revoke rejects unknown markets and zero keeper address;
- creator pause behavior remains compatible;
- factory owner pause/resume behavior remains compatible;
- paused market still rejects bets;
- normal claims and refunds remain available;
- legacy market creation, resolution and fee behavior pass regression;
- EIP-170 size checks still pass.

## 7. Decision and boundary

**Readiness:** The existing factory pause gate is a suitable extension point. A market-scoped keeper authorization in MarketFactory is the smallest apparent change. No evidence supports modifying PredictionMarket for keeper authorization.

**Not complete:** keeper contract code, keeper tests, backend orchestration, multisig ownership verification, deployment/migration compatibility, authenticated exchange data, contract master, expiry-risk policy, settlement finality and provider licensing remain open.

No Solidity files, tests, deployment scripts, ABIs, frontend files, backend runtime files, deployed contracts, or `main` branches were changed in this audit. This document is read-only audit output and does not authorize implementation or deployment.
