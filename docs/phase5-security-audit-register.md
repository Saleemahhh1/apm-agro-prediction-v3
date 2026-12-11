# Phase 5 Security Audit Register

Last updated: 2026-12-11  
Repository: `Saleemahhh1/apm-agro-prediction-v3`  
Working branch: `feature/phase5-market-experience-wallet-rewards`  
Protected baseline by project convention: `main` (not modified)

## Operating guardrails

- Audit and repair only on the feature branch.
- Do not merge, deploy production, modify production environment variables, or execute live blockchain transactions without separate explicit approval.
- Preserve existing frontend behavior, wallet integration, contracts, and user data.
- Do not apply `npm audit fix --force` or major dependency upgrades without compatibility review and regression tests.
- Keep findings, evidence, fixes, and verification results in this register.

## Completed in this audit pass

### CI runtime alignment

Commit: `e1e2844501f29df50efd588f3de39ab830f37ada`  
Workflow run: `48886137619`  
Result: **SUCCESS** (all 3 jobs)

- `backend-syntax`: success; dependency install, syntax checks, backend tests and advisory report completed.
- `frontend-build`: success; dependency install, frontend advisory report, Vite production build and frontend utility tests completed.
- `backend-mongo-integration`: success; disposable MongoDB replica-set transaction tests and session-revocation concurrency tests completed.

The CI Node runtime is now aligned to Node 22.22.0. No production deployment was triggered by this branch-only change.

### Branch safety check

At the time of this audit:
- `main` = `a98a801e1889891f0b13e862308691e05d6f11d8`
- Feature branch = `e1e2844501f29df50efd588f3de39ab830f37ada`

The refs remain separate. No merge was performed.

## Open findings

### F-001 — Frontend dependency advisories

Evidence: CI workflow run `48886137619`, frontend job `150340326968`, `npm audit --json`.

Initial reported totals: **15 vulnerabilities (13 high, 2 moderate, 0 critical)**. After the first two targeted repairs and CI re-run `48887406313`, the current result is **11 vulnerabilities (10 high, 1 moderate, 0 critical)**.

Affected dependency families:
- Reown AppKit: `@reown/appkit`, `@reown/appkit-adapter-ethers`, and transitive AppKit packages including controllers, pay, scaffold UI, UI, utils and wallet.
- `ethers` v6 dependency chain (audit associates the finding with vulnerable `ws`).
- `react-router-dom`: upgraded from the 6.x line to `^7.18.7`. The app currently uses declarative `BrowserRouter`, `Routes`, and `Route` APIs only (no data-router loaders/actions), and the Vite build plus all 9 frontend utility tests passed on the upgraded dependency. React Router no longer appears in the subsequent npm audit report.
- `vite` / `esbuild` / `launch-editor`: several advisories; npm proposes Vite 8.4.2 as a major upgrade.
- `zod`: affected versions below 4.6.6, pulled transitively through Reown wallet packages.
- `ws`: frontend root override `^8.23.0` added. The follow-up audit no longer reports `ws` or the associated ethers advisory; ethers remains on v6.

Important compatibility constraints:
- Do not downgrade `ethers` from v6 to v5; APM uses ethers v6 APIs and Reown's ethers adapter.
- Do not jump to React Router 7 or Vite 8 without reviewing route APIs, build plugins/configuration, and regression coverage.
- Reown's audit graph does not provide a reliable non-breaking automated fix for all affected packages. Upgrade the AppKit and adapter as a compatible version pair, then verify wallet connect, chain switching, account changes, disconnect, and signing flows.
- Prefer a tested compatible dependency update over broad overrides that may force incompatible transitive package versions.

Status: **PARTIALLY REMEDIATED — 4 package-level findings removed from the audit report (React Router, ws, and ethers-via-ws); 11 findings remain and require a compatible AppKit/Vite/zod repair.**

### F-002 — Dependency reproducibility

The repository root and backend manifests were inspected, and no committed root/backend `package-lock.json` was present at the inspected feature revision. CI currently runs `npm install`, not `npm ci`.

Risk: dependency resolution can drift between CI and deployment environments.

Next action: generate lockfiles with the supported Node/npm toolchain in a controlled feature-branch environment, review the full lockfile diff, run clean `npm ci` installs and all test/build jobs, then update CI to use deterministic installs. Do not create a lockfile from an unreviewed or partial dependency tree.

Status: **OPEN — controlled lockfile work required.**

### F-003 — Mongoose major-version compatibility

The backend manifest uses Mongoose `^9.13.4` and Node `>=20.19.0`; CI is aligned to Node 22.22.0. The MongoDB integration tests passed in CI. This is useful evidence, but it does not prove all production query, schema, middleware, transaction, and deployment paths are compatible with the Mongoose 9 major upgrade.

Next action: inspect all Mongoose APIs/options and run broader backend integration tests before considering this finding closed.

Status: **PARTIALLY VERIFIED — broader compatibility audit required.**

## Subsequent audit queue

1. Map frontend direct and transitive dependency versions and identify compatible patched releases.
2. Repair frontend advisories in small groups; run wallet, routing, frontend utility, and production build regressions after each group.
3. Establish root/backend lockfiles and deterministic CI installs.
4. Complete Mongoose 9 compatibility review.
5. Complete account deletion and public chain-derived data retention policy review; do not delete public ledger history without product approval.
6. Run full Git history secret scan and verify any suspected credential exposure.
7. Re-audit GitHub branch protection, Render deploy-branch/auto-deploy settings, and Vercel Preview/Production separation. Do not change production settings without explicit approval.
8. Continue keeper authorization/lease/retry audit and market lifecycle tests.
9. Complete end-to-end create → stake → deadline → resolve → claim/refund tests, including RPC outage, wallet switching, keeper pause and owner resume.
10. Final regression and production-readiness review.

### Frontend dependency audit — second repair pass (2026-12-11)

- Updated `vite` from `^5.0.0` to `^8.4.2` and `@vitejs/plugin-react` from `^4.2.0` to `^6.3.1`. Vite 8 requires a compatible plugin line; the project CI Node 22.22.0 satisfies the runtime requirement.
- Updated `@reown/appkit` and `@reown/appkit-adapter-ethers` together to `^1.8.24`, preserving the existing Ethers v6 adapter/API generation.
- CI run `48888584154` succeeded: frontend build passed, all 9 frontend utility tests passed, backend syntax and MongoDB integration jobs passed.
- npm audit is now **9 High, 0 Moderate, 0 Critical**. Vite/esbuild and the prior React Router, ws, and ethers-via-ws findings no longer appear.
- Root cause of the remaining 9 package findings is one transitive Zod advisory: `GHSA-mrhx-c7xc-m3w5` / CVE-2023-54404. `@reown/appkit-wallet` pins Zod `3.22.4`; GitHub Advisory says the fix is Zod `4.6.6` or later and no patched Zod 3 release exists. The AppKit 2.0.0 wallet package manifest was also inspected and still pins Zod `3.22.4`. Therefore a blind AppKit major upgrade does not solve this finding.
- Do **not** force Zod 4 over the vendor's Zod 3 dependency without a tested compatibility plan; this is a potentially breaking transitive override and the current CI utility tests do not exercise AppKit wallet schema runtime. Keep this as an explicit vendor-blocked High finding, request upstream fix, and add an AppKit wallet integration test before any override/migration.
- Vite 8 build emits two `node:worker_threads` browser-externalization warnings from Reown's `ox/tempo` paths and the existing large-bundle warning (~3.87 MB main JS). Build passes, but these are tracked for bundle/runtime review, not treated as resolved performance work.
- AppKit 1.8.24 wallet connect, account change, BSC testnet chain switch, signing, and disconnect still require browser/manual integration verification with a configured WalletConnect project ID. CI build success alone does not prove live wallet behavior.
- The Reown findings are package-chain cascade entries for the single Zod issue, not nine independent root causes. Retain the npm audit output and keep the finding open until the vendor dependency is patched or a safe Zod 4 migration is proven.

## Change and verification log

| Date | Change / evidence | Result |
|---|---|---|
| 2026-12-11 | CI Node runtime aligned to 22.22.0 on feature branch | Workflow run 48886137619: all 3 jobs successful |
| 2026-12-11 | Frontend React Router + ws repair | CI run 48887093921 and 48887406313 successful; 9 utility tests passed; audit reduced from 15 to 11 |
| 2026-12-11 | Reown 1.8.24 + Vite 8.4.2 / plugin-react 6.3.1 | CI run 48888584154 successful; frontend build + 9 utility tests + backend/Mongo integration passed; audit now 9 High, all cascading from vendor-pinned Zod 3.22.4 |
| 2026-12-11 | Compared `main` and feature branch refs | Distinct SHAs; no merge or production deployment |


## High-impact Solidity and market-economics audit — 2026-12-11

Scope inspected:
- Solidity feature branch `feature/phase5-market-positions-claims`, head `dabec84c2716905b139975b088eb5fe2c5e4d010`.
- `MarketFactory.sol`, `PredictionMarket.sol`, `MarketFactoryV2.sol`, `PredictionMarketV2.sol`.
- Keeper authorization and trading-pause tests; V2 position/claim tests.
- Frontend V2 ABI provenance, V2 market helpers, V1/V2 routing, and backend reviewed-artifact pin metadata.
- This is a targeted source review, not a formal independent smart-contract security audit.

### C-001 — V2 fixed claim fee is charged per winning position, not per user/market

Evidence: `PredictionMarketV2.sol` declares `CLAIM_FEE = 10 ether`; every successful `claimPosition(positionId)` subtracts and transfers that fee. The frontend creates a distinct on-chain position for each successful stake transaction, and the contract tests explicitly assert one 10 APM fee per winning position.

Impact: a participant who splits one intended position into multiple transactions pays 10 APM repeatedly, while a participant who stakes the same total in one transaction pays once. This can create an unintended economic penalty for transaction splitting and differs from a flat 10 APM per winning user/market interpretation.

Status: **PRODUCT/TOKENOMICS DECISION REQUIRED BEFORE PRODUCTION**. No code changed. Confirm whether the intended rule is 10 APM per winning position, per user per market, or per market claim. Preserve the current contract until the owner explicitly confirms the intended fee granularity; any change needs new accounting tests and a reviewed new contract version.

### C-002 — V2 market creator can resolve their own market

Evidence: `MarketFactoryV2.resolveMarket` authorizes either `marketOwner` or the factory owner. `MarketFactoryV2.createMarket` passes `msg.sender` as `marketOwner`, so the creator receives resolution authority. V1 `MarketFactory.resolveMarket` has the same creator-or-factory-owner authorization pattern.

Impact: if the product policy is that only a trusted APM administrator/owner may decide the outcome, creator resolution authority is broader than that policy. A market creator could resolve their own market after the deadline. This is not an exploit if creator-as-market-owner resolution is explicitly intended, but the policy must be unambiguous before real-money markets.

Status: **HIGH-PRIORITY AUTHORIZATION POLICY CHECK**. No code changed. Confirm whether creator resolution is permitted. If not, future reviewed contract version should restrict resolution to the designated trusted resolver/admin and test unauthorized creator attempts.

### C-003 — V2 reviewed ABI/artifact provenance is behind current Solidity branch

Evidence:
- Frontend `src/contract/V2_ABI_PROVENANCE.md` identifies source commit `2aa7e17aae48c35fb133a55e0253e89b46ea5e8c`.
- Current Solidity feature branch head is `dabec84c2716905b139975b088eb5fe2c5e4d010`, 11 commits ahead of that provenance commit.
- The intervening diff includes changes to `contract/MarketFactoryV2.sol` and `Scripts/deploy_market_factory_v2.js`, including additional deployed-market identity validation.
- The frontend ABI may remain interface-compatible, but the documented reviewed build is not evidence for the latest source bytecode.

Impact: do not use the old reviewed artifact as proof of the exact current V2 source/deployment bytecode. A stale artifact pin can create false confidence during deployment verification.

Status: **DEPLOYMENT BLOCKER UNTIL REBUILT/REVIEWED**. Before any V2 deployment or bytecode attestation, build a fresh reviewed artifact from the exact approved Solidity commit, verify source/build hashes, regenerate ABI provenance and any runtime pins, and rerun contract plus frontend ABI tests. No deployment performed.

### C-004 — Keeper runtime bytecode pins currently cover V1 contract names only

Evidence: application `backend/src/config/reviewedHardhatArtifactPins.js` pins `MarketFactory` and `PredictionMarket` from the V1 keeper-safety artifact. The V2 Solidity contracts are separately named `MarketFactoryV2` and `PredictionMarketV2`. The V2 frontend uses a separate V2 factory and market ABI.

Impact: existing keeper bytecode verification cannot be assumed to validate V2 factory/market deployments. Activating the keeper against V2 without dedicated reviewed V2 pins and tests should fail closed; never weaken bytecode checks or reuse V1 hashes.

Status: **OPEN — V2 keeper integration is not production-ready**. Before activation, generate V2 reviewed artifact pins from the exact approved V2 source commit and add tests proving correct V2 verification and rejection of V1/V2 mismatches. Keeper remains dormant; no signer or worker was enabled.

### Verified strengths from this source pass

- Factory restricts keeper authorization to known markets and market-scoped addresses.
- Keeper may request pause only; factory owner alone may resume.
- Keeper authorization tests cover cross-market isolation, revocation, no resolution/treasury/fee administration authority, and inability to resume.
- V2 factory checks deployer linkage, deployed code, registration uniqueness, and market identity fields before registration.
- V2 position claims are owner-bound and one-time; claim state is set before token transfers under `nonReentrant`.
- V2 refund mode returns principal without the fixed claim fee.
- V2 market creation frontend path fails closed when V2 factory configuration is absent and does not silently fall back to V1 creation.

These strengths do not replace full economic, lifecycle, fuzz/invariant, deployment, and independent security testing.

## Repository and deployment guardrail re-check — 2026-12-11

### G-001 — Main branch is not technically protected
Evidence: GitHub branch API reads for the app repository returned `protected: false` and `protection.enabled: false` for both `main` and the active feature branch. The Solidity repository's active Phase 5 branch also reports `protected: false`. The app `main` ref remains at `a98a801e1889891f0b13e862308691e05d6f11d8`; the feature ref is at `cad062a358e11becde13037225de7b732ba29cac`.

Impact: treating `main` as protected by convention is not equivalent to GitHub enforcing pull-request reviews/status checks. An accidental direct push or force push is not prevented by current branch protection settings.

Status: **HIGH-PRIORITY REPOSITORY SAFETY GAP — OPEN**. No repository settings were changed in this pass. Before considering the baseline protected, enable a ruleset/branch protection for `main` that blocks force pushes and deletion, requires pull requests and passing checks, and restricts bypass. Apply equivalent safeguards to the Solidity repository's production baseline. Verify the resulting API state afterward.

### G-002 — Latest feature commit has a Vercel rate-limit status
Evidence: GitHub commit status for app feature commit `cad062a358e11becde13037225de7b732ba29cac` reports Vercel context `failure` with description `Deployment rate limited — retry in 24 hours.`

Impact: this is a deployment/check failure caused by the Vercel build/deployment rate limit, not evidence of a failed application build and not evidence that production was deployed. The separate GitHub Actions application CI and Solidity CI results must be checked independently. Do not repeatedly trigger Vercel deployments while the limit is active.

Status: **OPEN — DEPLOYMENT PIPELINE LIMITATION**. No production deployment was initiated by this audit. Resume preview deployment only after the rate-limit window and confirm the target environment is Preview, not Production.

### Contract policy items remain intentionally unchanged
- C-001 fee granularity (10 APM per winning position) remains a product/tokenomics decision; no contract change made.
- C-002 creator resolution authority remains a product governance decision; both V1 and V2 contain creator-or-factory-owner authorization. No contract change made.
- C-003 V2 artifact provenance remains a deployment blocker until a reviewed artifact is rebuilt from the exact approved Solidity commit.
- C-004 V2 Keeper runtime pins remain open; V1 pins must not be reused for V2.

## V2 market-economics and authorization review — 2026-12-11

### M-001 — Resolution authority differs from the product's previously stated policy
Evidence: `contract/MarketFactoryV2.sol` authorizes `resolveMarket` when caller is either the deployed market's `owner()` (the creator, as verified by the V2 creation identity checks) or the factory owner. `test/PredictionMarketV2.test.js` uses the creator as resolver in its fixture and deadline-resolution helper. V1 also has creator-or-factory-owner resolution in the legacy regression tests.

Impact: if the intended policy is that only the platform/admin owner resolves markets after AI/oracle recommendation, creator resolution is broader than intended. It allows the creator to choose the winning result, creating a conflict of interest. This is a governance/economic policy issue, not a safe automatic code-only fix.

Status: **P0 POLICY CONFIRMATION REQUIRED BEFORE REAL-FUNDS LAUNCH**. No Solidity change made. Keep existing V1 behavior untouched. Any V2 change must be isolated, accompanied by explicit policy approval, adversarial tests, and V1 regression.

### M-002 — Fixed 10 APM fee is charged per winning position, not per user
Evidence: `PredictionMarketV2.claimPosition` applies `CLAIM_FEE` to every winning position claim; tests explicitly assert two positions from one wallet incur two fees. Refund mode returns principal with no claim fee. Fee is deducted from gross payout (principal plus pro-rata loser pool), not directly from principal.

Impact: users who split one stake into multiple positions pay more total fees than users who place one position of the same total size. This may be intentional, but it affects market fairness and must be explicit in user-facing fee disclosure and economic approval.

Status: **P0 TOKENOMICS CONFIRMATION REQUIRED BEFORE REAL-FUNDS LAUNCH**. No contract change made.

### M-003 — Pro-rata payout and final rounding dust behavior
Evidence: each winning position receives `amount + floor(amount * losersPool / winnersPool) - CLAIM_FEE`; after all winning positions have claimed, any remaining contract balance relative to recorded payouts/fees is transferred to treasury. Dedicated test asserts final one-wei rounding remainder goes to treasury.

Impact: distribution is deterministic and prevents stranded rounding dust, but exact per-position floor rounding and treasury treatment should be represented in the published payout explanation. If no losing pool exists, each winning position receives its principal minus the fixed fee.

Status: **REVIEWED — TEST COVERAGE PRESENT**. No change required pending product fee approval.

### M-004 — Refund mode is only entered when the selected outcome has no winning stake
Evidence: `setResult` sets `refundMode = true` only when `winnersPoolAtResolution == 0`; tests cover this path. In refund mode, each position can claim its principal without the 10 APM fee.

Impact: if the product requires refunds for invalid/unavailable oracle evidence, cancelled markets, or an unresolved settlement timeout, the current contract needs a separately authorized cancellation/refund mechanism; the zero-winner condition alone does not implement those cases.

Status: **P0 PRODUCT/RISK POLICY REVIEW REQUIRED BEFORE REAL-FUNDS LAUNCH**. No contract change made.

### M-005 — V1 regression suite is present
Evidence: `test/V1LegacyRegression.test.js` covers the V1 creation fee, configured profit fee, no-winner refunds, unauthorized/invalid resolution, betting deadline, invalid choices, and fee cap. The existing V1 contract source was not modified in this review.

Status: **REGRESSION COVERAGE OBSERVED**. Continue running the full Hardhat suite after any V2 change.

### Review boundary
This pass was source-and-test inspection only. It did not execute a new local Hardhat run, change Solidity, alter repository settings, merge branches, or deploy contracts. The previously recorded successful Hardhat CI result remains historical evidence, not a new test result for this review.

## Resolution governance policy confirmed and V2 restriction implemented — 2026-12-11

Product owner policy confirmed:
1. AI investigates the market and submits a recommendation with supporting evidence.
2. The admin/factory owner reviews the recommendation.
3. If rejected, the recommendation is not applied; the case returns for further AI research and a new recommendation.
4. Only after admin/factory-owner approval may the market be resolved.
5. The market creator cannot resolve their own market. Keepers remain pause-only; they cannot resolve or resume markets.

Implementation on Solidity feature branch `feature/phase5-market-positions-claims`:
- `MarketFactoryV2.resolveMarket` now requires `msg.sender == owner()`; creator-or-owner resolution has been removed from V2.
- V2 tests' deadline-resolution helper now resolves using the factory owner.
- Added explicit rejection assertions for both creator and outsider; invalid result is still rejected for the owner.
- Existing V1 contract and V1 regression suite remain unchanged.

Commits:
- Contract: `94dbea65fde995fde9532ef37897329e6d3fcad0`
- V2 tests: `33116cd573570b57825f25f4a584910509861d05`

Important boundary:
- This contract gate enforces who may finalize; it does not itself verify that an AI recommendation exists, that admin reviewed its evidence, or that a rejected recommendation triggered another AI research cycle.
- The AI recommendation/review/research-again workflow remains a separate backend + admin UI audit item. It must be fail-closed: no AI-only resolution, no automatic resolution on rejection, and no keeper resolution.
- CI was triggered for the updated branch; do not call this change verified until the new Hardhat CI and artifact build complete successfully.
- No V1 changes, merge, deployment, or live transaction.
