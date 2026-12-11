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
| 2026-12-11 | Frontend React Router + ws repair | CI run 48887093921 and 48887406313 successful; 9 utility tests passed; audit reduced from 15 to 11 |\n| 2026-12-11 | Reown 1.8.24 + Vite 8.4.2 / plugin-react 6.3.1 | CI run 48888584154 successful; frontend build + 9 utility tests + backend/Mongo integration passed; audit now 9 High, all cascading from vendor-pinned Zod 3.22.4 |
| 2026-12-11 | Compared `main` and feature branch refs | Distinct SHAs; no merge or production deployment |
