# Phase 4 Progression Audit — Final Gate Report

**Audit date:** 2026-12-10  
**Application branch:** `feature/apm-commodity-intelligence-v2`  
**Latest audited application commit before this report:** `84a83cbcea60bccb68289a657844f3f973db9898`  
**Smart-contract branch:** `feature/phase4-market-trading-guard`  
**Scope:** Read-only progression/security audit. No provider integration, live quote retrieval, staking activation, deployment, merge, or smart-contract edits.

## Executive result

**The progression audit is complete. Phase 4 is NOT approved for live trading/provider activation yet.**

The safe read-only catalog and fail-closed validation boundary are in place. Existing agriculture/FAO and BNB/APM flows were inspected for separation and regression risk. The provider, exchange-calendar, licensing, exact-contract, and operational activation gates remain outstanding. The correct current behavior is to keep all four futures markets unavailable.

## 1. Application branch and CI

- Application feature branch was compared against `main`: 75 commits ahead, 0 behind at the time of this report.
- `main` was not modified by this audit.
- No merge or deployment was performed.
- The CI run for commit `c5a246990f22cf69445054a7f8430c0083841cb0` completed with backend syntax/tests and frontend build all successful.
- The additional audit documents are documentation-only commits. Their CI status must be checked after GitHub Actions has started/completed; do not infer a pass from the previous run.
- Branch-protection administration could not be independently re-read in this audit due to GitHub integration permission restrictions. No repository protection settings were changed.

## 2. Existing application regression boundary

Inspected the futures route, quote/calendar validators, eligibility composition, and the existing agriculture pricing path and UI files during the progression audit.

Confirmed design boundaries:
- `GET /api/futures/catalog` is read-only and returns `catalog_only`.
- The four futures entries are explicitly `available: false` and `tradable: false`.
- The route exposes no live price and does not call a provider.
- Futures UI is a separate dashboard screen using the existing API utility pattern.
- FAO Global/Regional commodity-price flows remain separate from futures.
- Existing BNB/APM pricing and smart-contract routes are outside the futures adapter boundary.
- The stale-data UI changes are disclosure-only; stale data is not authorized for new predictions.
- No changes were made to the existing FAO source selection, FX provenance, agriculture price calculations, BNB/APM pricing, authentication, or wallet flows in this audit.

**Required final runtime regression before release:** exercise the deployed preview with a test account and verify agriculture global/regional prices, BNB/APM market views, login/session, wallet connection, market creation, positions, claims, and refunds. Source inspection and CI build are not substitutes for this end-to-end user-flow test.

## 3. Quote validation — PASS as a fail-closed validator; adapter gate OPEN

Verified current validator rejects:
- Missing provider mapping.
- Provider and exact-symbol mismatch.
- Non-real-time quote mode.
- Invalid, zero, negative, non-finite prices.
- Invalid/non-UTC or ambiguous numeric timestamps.
- Stale and future-dated quotes.
- A quote without a separately confirmed open session.

Important remaining adapter requirements:
- The validator currently does not itself require a non-empty exact contract identifier, currency, unit, or mapping version.
- It accepts an externally supplied `expectedSymbol`; the future server-side adapter must obtain this from a reviewed, immutable provider-to-contract mapping, never from a browser/client request.
- The future adapter must normalize and verify timestamp units, contract month/expiry, currency, unit, quote mode, and contract identifier before the validator is called.
- The current root labels `GC`, `SI`, `BRN`, and `CL` are product roots, not confirmed Barchart active-contract symbols.

No validator relaxation is authorized to accommodate provider data.

## 4. Calendar validation — PASS as a fail-closed validator; trusted source adapter gate OPEN

Verified current calendar validator checks exchange, product, IANA timezone, authority label, HTTPS hostname family, UTC timestamps, snapshot freshness, session status, complete break declaration, break validity/overlap, current session bounds, and Nigeria weekend prohibition.

Critical security boundary:
- The validator does not fetch or cryptographically authenticate an exchange calendar.
- A caller can construct a calendar object and claim `breaksComplete: true`; checking an official-looking hostname does not prove the response came from the exchange or that the payload is complete.
- Therefore this validator is not, by itself, an official calendar integration. Only a trusted server-side adapter with documented source authenticity, effective-date schedule, product-specific sessions, breaks, holidays and early closes can supply the snapshot.
- No client, route parameter, AI response, or arbitrary caller may be allowed to provide an authoritative calendar object or set market-open state.

Until that trusted adapter exists, all futures markets must remain unavailable.

## 5. Official product/calendar research — PASS for identity research; runtime schedule gate OPEN

Official exchange references reviewed:
- COMEX Gold (GC): https://www.cmegroup.com/markets/metals/precious/gold/specs
- COMEX Silver (SI): https://www.cmegroup.com/markets/metals/precious/silver/specs
- NYMEX WTI (CL): https://www.cmegroup.com/markets/energy/crude-oil/light-sweet-crude.contractSpecs.html
- CME holiday and trading-hours schedules: https://www.cmegroup.com/trading-hours
- ICE Futures Europe Brent (B / logical BRN): https://www.ice.com/products/219/Brent-Crude-Oil-Futures

Findings:
- Gold and Silver product specifications identify their respective roots and daily Globex maintenance break.
- WTI is NYMEX CL, not ICE WTI (ICE WTI is a different product and must not be confused with the approved NYMEX WTI instrument).
- CME's current holiday schedule includes product filtering, early/holiday schedules, and warns that schedules are subject to change and are usually finalized around two weeks before a holiday.
- ICE Brent uses London-local time, has a Sunday evening reopen, and notes that US DST and UK BST differences can cause temporary trading-hour changes.
- APM's independent Saturday/Sunday `Africa/Lagos` restriction overrides any Sunday exchange reopening.
- The current public product pages are reference documentation, not an approved live machine-readable calendar feed.

Do not hard-code a generic exchange timetable. Obtain and verify the official product-specific calendar source for each approved product before activation.

## 6. Settlement/reference-price policy — CORE PRINCIPLE APPROVED; OPERATIONAL RULES BLOCKED

Official ICE Brent specifications describe a daily settlement as a weighted average during a designated two-minute period, and a final-contract cash-settlement option against the ICE Brent Index. These are not interchangeable with a live last-traded quote.

On 2026-12-10, the product owner approved the core reference-price rule: use the official exchange-published daily settlement for a specific named futures contract month and a specified exchange trade date — not last trade, generic live quote, spot price, or delayed quote. The owner also approved **Fixed Contract Month — No Automatic Rollover**: every market is permanently bound to its exact selected listed contract month; no silent roll or substitution is allowed.

The following operational decisions remain open before any APM market can be created or resolved:
- Exact user-facing market wording and the operational creation window. The deterministic eligible-contract-month selection policy is now owner-approved in Sections 10 and 11; the numerical expiry buffer remains unresolved.
- Official source identifier and publication/finalization deadline for each instrument.
- What happens when the official settlement is not published, corrected, disputed, or unavailable.
- The correction/dispute window and whether post-resolution exchange corrections can affect a resolved APM market.
- The exact resolution evidence retained for admin review and on-chain resolution.

AI must not resolve a market. Authorized admin/owner review and transaction submission remain required. The approved reference principle does not authorize a settlement resolver, provider endpoint, automated resolution, or market-creation enablement.

## 7. Smart-contract pause/resume boundary — PASS by source inspection; on-chain operational proof pending

Inspected the separate contract feature branch:
- `placeBet` is protected by the trading-paused modifier.
- The factory is the only caller allowed to change the market pause flag.
- The factory allows a market creator or factory owner to pause.
- Only the factory owner may resume.
- `claim()` has no trading-pause modifier; claim and refund processing remains available after resolution while trading is paused.
- Existing pause/size CI run `48445172416` completed successfully.

This does not implement an off-chain oracle or automatic keeper. No verified calendar/quote service currently submits pause transactions. Automated pause execution, monitoring, retry/idempotency, alerting, key custody, and recovery runbooks remain unimplemented. Do not imply that the contracts automatically detect market closures or provider outages.

No smart-contract code was changed in this audit.

## 8. Data rights and Barchart onboarding — BLOCKED

APM does not yet have a Barchart OnDemand account/API key or confirmed data entitlement. No provider request has been made and no credentials have been created.

Before any live adapter:
- Obtain written real-time entitlements for the four exact instruments.
- Confirm public display and prediction-market/reference-price use rights.
- Confirm retention/history, redistribution, derived-data/AI use, and automated pause/resume or settlement use rights as applicable.
- Confirm exact provider symbols, active-contract selection, rollover rules, timestamps, quote modes, rate limits and service-level behavior.
- Confirm any additional CME/ICE exchange agreements or fees.
- Store credentials only in the backend secret manager. Never commit keys or expose them in browser bundles, logs, chat, or API responses.

A trial key or successful API sample is not proof of data rights.

## 9. Final acceptance matrix

| Area | Audit result | Activation status |
| --- | --- | --- |
| Feature branch isolated from main | PASS | Safe to continue on branch |
| Backend syntax/tests and frontend build (run at c5a2469) | PASS | Re-run after subsequent changes |
| Read-only futures catalog | PASS | Keep catalog-only |
| Quote validation rules | PASS as validator | Provider adapter not configured |
| Calendar validation rules | PASS as validator | Trusted official source adapter absent |
| FAO/BNB source separation | PASS by source inspection | Final deployed preview regression still required |
| Exchange product identity research | PASS | Runtime calendars not approved |
| Exact active contracts and rollover | BLOCKED | No trading |
| Settlement reference + fixed-contract/no-rollover + eligible-month selection policy | APPROVED | Numerical expiry buffer, publication deadline, corrections/disputes, unavailable-reference/refund, evidence/authority, trusted source and resolver remain blocked |
| Smart-contract pause guard | PASS by source inspection and CI | Keeper/automation not implemented |
| Provider legal rights/credentials | BLOCKED | No Barchart integration |
| Full deployed preview end-to-end regression | PENDING | No release approval |
| Production deployment/merge | NOT AUTHORIZED | Do not merge or deploy |

## Final decision

The **progression audit is complete**, but Phase 4 is **not production-ready**. The safe outcome is to preserve the current catalog-only behavior and proceed to the remaining controlled onboarding tasks only after the owner approves them.

The next approved work sequence is:
1. Complete the deployed preview end-to-end regression without touching production.
2. Finalize remaining per-instrument operations: numerical expiry-risk control, settlement publication/finalization SLA, corrections/disputes, unavailable-reference/refund behavior, evidence/authority, and creation/invalidation window. Contract-month selection policy itself is already approved.
3. Obtain the exact official calendar feed/authenticity path and contract rollover evidence.
4. With owner approval, open the APM Barchart account and request written entitlements/licensing.
5. Implement the provider and calendar adapters on a separate feature branch, with tests and CI, while keeping live trading disabled until all gates pass.

**No merge, deployment, live provider call, API credential, or contract change was performed by this audit.**


## 10. Owner decision update — contract-month selection (2026-12-10)

After this audit report, the product owner approved the deterministic eligible-contract selection policy:

- Use a trusted, reviewed server-side official contract master for the exact product.
- For the specified target exchange trade date, reject any candidate with an unknown/ambiguous official last-trading date or a last-trading date on/before the target date.
- Select the nearest remaining eligible listed contract month according to official contract-master / exchange expiry ordering.
- Freeze and persist the exact contract identity/month, official expiry date, target trade date, source evidence, retrieval timestamp, and mapping/rule version as immutable market metadata.
- If authoritative data is missing, stale, conflicting, ambiguous, or no candidate qualifies, block market creation. Never guess, synthesize, or substitute.
- No automatic rollover or post-creation substitution is permitted.

**Expiry buffer remains unresolved:** the owner has not approved a numerical minimum buffer. The date comparison above is a minimum eligibility check, not a safety guarantee for contracts close to expiry. No numerical value may be invented, and live market creation/trading remains blocked until expiry-risk policy and other activation gates are approved.

This documentation update does not change the audit's executive outcome: Phase 4 is not production-ready; the futures catalog remains read-only, unavailable and non-tradable. No source code, provider integration, market-creation path, smart contract, merge, or deployment is authorized or changed by this decision.


## 11. Official expiry-rule research update (2026-12-10)

The subsequent official-source review now confirms:
- Gold (GC) and Silver (SI) have distinct CME listing patterns and distinct termination times, both on the third-last business day of their contract month (Gold 12:30 CT; Silver 12:25 CT).
- ICE Brent (B / BRN) has a product-specific expiry rule and an official per-contract expiry table publishing LTD/FSD.
- NYMEX WTI (CL) is governed by NYMEX Rulebook Chapter 200, Rule 200102.F. Its wording must be implemented from the current effective rule and official per-contract expiry records; a simplified “four days before the 25th” formula is not approved.
- CME's official expiration calendar can be filtered by product/code and event type, including Last Trade Date.

This closes the research-level product rule identification task, but not the production source-adapter gate. The team still lacks a verified authenticated/licensed machine-readable contract-master feed and has not reconciled the WTI rulebook PDF revision against the latest effective rulebook publication. The exact expiry for each candidate contract must be sourced from the official per-contract exchange calendar, not computed from an unverified generic formula.

The approved nearest-eligible-contract selection rule and immutable no-rollover binding remain the policy. Numerical expiry buffer, source authentication, provider data rights, creation window, post-creation invalidation/refund, settlement publication deadline/corrections, and implementation authorization remain open. Keep all futures catalog entries unavailable/non-tradable.


## 12. Controlled closure update (2026-12-10)

The owner-approved contract-month selection decision and the official expiry-rule research have now been reconciled across the Phase 4 documents. The remaining text no longer treats the selection algorithm itself as pending. The selection policy is approved; a numerical expiry buffer and a trusted, authenticated/licensed production contract-master source are not.

The latest five commits after the prior expiry-rule correction changed **documentation only**:
- `docs/phase4-contract-month-selection-research.md`
- `docs/phase4-futures-integration-boundary.md`
- `docs/phase4-provider-adapter-contract.md`
- `docs/phase4-settlement-reference-price-research.md`
- `docs/phase4-progression-audit-final.md`

No backend/frontend source, tests, dependencies, configuration, smart contracts, FAO/FPMA, FX, BNB/APM, authentication, or wallet files changed in this documentation reconciliation. The feature branch remains isolated from `main`; latest comparison at this update: 97 commits ahead, 0 behind. No merge or deployment was performed.

CI run `48457780478` passed backend syntax, backend tests, and frontend build for the preceding source-identical commit `8a1a6c029757b8c4a23cd36b8f29b9c33b416e88`. No workflow run was returned for the latest documentation-only commit `2ccfbe26d617cf0a0b62a4cf03fe3ea6cd88c142`; therefore this latest commit is **not** marked CI-passed. Because the five intervening commits are docs-only, the previous code test result remains relevant to the unchanged source, but it is not a CI result for the latest SHA.

The WTI rulebook cross-check confirms that the official NYMEX Rulebook index currently lists Chapter 200 and the Chapter 200 PDF contains Rule 200102.F. The public PDF surfaced by the index carries an old copyright notice, so production implementation must still reconcile the latest effective rulebook revision with the official per-contract CME expiration-calendar record. No expiry formula or synthetic contract calendar has been implemented.

### Remaining hard activation gates

1. Owner decision on a per-product numerical expiry buffer or an explicitly approved alternative risk control.
2. Trusted, authenticated, licensed official contract-master and expiry records, including effective-date/version handling and conflict resolution.
3. Verified Barchart account, API credentials, exact symbols/contracts, written exchange/provider rights for real-time quotes, public display, prediction-market/reference-price use, settlement data, retention and redistribution.
4. Authenticated official product-specific calendar feed for sessions, holidays, early closes, DST and all breaks.
5. Owner approval of settlement final-publication SLA, escalation deadline, corrections/disputes, unavailable-reference/refund path, evidence retention, authorized reviewer roles, creation window and post-creation invalidation.
6. Separate implementation authorization for any market creation/resolution/keeper path, followed by contract review, tests, CI and preview regression.
7. Full deployed-preview regression with test-account evidence for agriculture prices, BNB/APM, authentication/session, wallet, create/bet/position/claim/refund/persistence paths.

These gates cannot be honestly closed by inventing business policy, fabricating a provider entitlement, or treating public webpages as authenticated production feeds. Keep all four futures markets catalog-only, unavailable and non-tradable. This update does not authorize provider integration, market creation, resolver/keeper activation, contract edits, merge, or deployment.



## 13. Settlement source and licensing research update (2026-12-10)

New official-source review found important operational constraints:

- CME daily settlements are calculated using product-specific settlement procedures; CME's public website publication is delayed until midnight CT, while licensed real-time channels and DataMine provide other delivery options. The APM publication deadline must be tied to the chosen licensed feed's SLA, not assumed from public web availability.
- Barchart public API docs expose a distinct settlement field in getQuote and getQuoteEod; getQuoteEod also documents exact contract month/year and exchange fields. By contrast, getHistory OHLC close is not documented as official settlement. These are candidate fields only; no Barchart account, API key, actual product test response, finality/correction guarantee, or APM-specific licence has been obtained.
- CME's Information License Agreement restricts redistribution and use of exchange data in creation/settlement of financial or derivative products unless separately licensed. ICE requires public-display permission and appropriate exchange data-vendor rights. Written authorization must explicitly cover APM's public-facing prediction-market/reference-price and settlement use; an ordinary API subscription must not be assumed sufficient.
- Official CME and ICE expiry calendars provide useful per-contract dates, but the public interactive pages do not prove an authenticated, licensed machine-readable production feed. WTI Chapter 200 PDF revision still needs reconciliation against the latest effective rulebook and official per-contract calendar.

### Latest verification status

- Feature branch remains feature/apm-commodity-intelligence-v2; comparison with main: 98 commits ahead, 0 behind.
- Latest commit at this review: f7c586e779c66a32f2610ab9df24a095d5886cbd.
- GitHub Actions run 48503165158 completed SUCCESS: backend syntax + backend tests, and frontend build. This is the latest CI verification for the above commit.
- No source code, tests, configuration, dependencies, smart contracts, or production environment were changed in this research update. No provider request or credential was used. No merge/deployment occurred.

### Decision

The data-source research is more precise, but it does not remove the licensing, finality, source-authentication, calendar, expiry-risk, product-policy, or preview-E2E gates. Keep futures catalog-only and all four markets unavailable/non-tradable. Phase 4 remains not production-ready.


## Owner-approved staking cutoff and final-settlement lifecycle (2026-12-10)

The product owner explicitly approved this lifecycle rule for every futures prediction bound to a named contract month and target exchange trade date:

1. **Close new staking before the official settlement period begins** for that exact exchange product, contract month, and trade date. The cutoff must be calculated from the verified product-specific exchange schedule and its applicable holiday/early-close rules. It must not use one universal time for GC, SI, CL, and BRN.
2. The staking cutoff must be enforced server-side and, where applicable, by the existing on-chain trading-pause mechanism. If the exact settlement window or its schedule cannot be authoritatively verified, do not open or continue accepting staking for that market.
3. **Do not resolve at the start or end of the settlement window.** Wait until the exchange/provider makes the official daily settlement for the frozen contract and target trade date available and explicitly identifies it as final under documented source semantics.
4. A missing, preliminary, stale, delayed, ambiguous, corrected-with-unclear-finality, or otherwise unverifiable settlement must leave the market unresolved and new staking blocked. Never substitute last trade, spot, generic close, delayed quote, another contract month, or an estimated value.
5. Preserve the exact contract/month, exchange/product, target trade date, verified settlement-window schedule/version, staking cutoff timestamp, official settlement value/currency/unit, finality/correction status, publication and retrieval timestamps, source evidence/version, and mapping/rule version in the audit trail.
6. This approval defines the lifecycle sequence, not a numerical post-session publication deadline or refund rule. The chosen licensed source's documented publication/finality SLA and owner-approved escalation policy are still required. Corrections/disputes, unavailable-reference/refund behavior, reviewer authority, and evidence-retention period remain separate open decisions.
7. No live implementation is authorized by this policy update alone. Keep the futures catalog read-only, unavailable, and non-tradable until the provider/data rights, authenticated product-specific calendar, expiry-risk control, remaining operational policies, and separate implementation approval are satisfied.

This rule is product-specific and exchange-timezone-aware. It must account for DST, holidays, early closes, and exchange schedule revisions. APM's independent Nigeria weekend restriction remains in force.



## 14. Expiry-risk buffer research update (2026-12-10)

Official CME/ICE product specifications and expiry references were rechecked for the four approved products. GC and SI have different product-specific termination times but both specify the third-last business day of the contract/delivery month; ICE Brent expires on the last ICE Business Day of the second month preceding its contract month, subject to special holiday adjustments; WTI CL has a distinct NYMEX rule and must be checked against the effective rulebook and official per-contract expiry calendar. The official sources do not prescribe an APM minimum expiry buffer. CME's interactive expiry calendar supports product/code and event-type filtering, but is not proof of an authenticated licensed runtime feed.

Risk conclusion: the approved rule "official LTD > target exchange trade date" is necessary but insufficient as a complete expiry-risk control. No numerical buffer or alternative has been approved. Candidate controls (all pending owner approval) are: per-product minimum exchange-business-session distance; exclusion of the nearest/expiring listed month (ordinal proxy only); or a combined time-to-expiry and verified liquidity/open-interest threshold. A no-live-activation gate remains the safest current control.

No code, tests, schemas, contract logic, API routes, provider integration, dependencies, or deployment settings were changed in this research update. Futures remain read-only catalog-only, unavailable and non-tradable. The existing APM agriculture, FX, BNB/APM, authentication, wallet, and contract flows were not touched. Main remains unchanged; no merge or deployment occurred.

Sources:
- CME Gold specs: https://www.cmegroup.com/markets/metals/precious/gold/specs
- CME Silver specs: https://www.cmegroup.com/markets/metals/precious/silver/specs
- CME WTI product page: https://www.cmegroup.com/markets/energy/wti-crude-oil-futures.contractSpecs.html
- CME expiry calendar: https://www.cmegroup.com/tools-information/calendars/expiration-calendar.html
- ICE Brent specs: https://www.ice.com/products/219/Brent-Crude-Oil-Futures
- ICE Brent expiry records: https://www.ice.com/products/219/brent-crude-futures/expiry
