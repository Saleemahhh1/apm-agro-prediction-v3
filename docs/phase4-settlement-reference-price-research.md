# Phase 4 — Settlement / Reference-Price Research and Preview Regression Addendum

**Research date:** 2026-12-10  
**Application branch:** `feature/apm-commodity-intelligence-v2`  
**Base branch head before this addendum:** `0474335e5b531a9bd9364cbc96076a7c8651ab91`  
**Status:** Owner-approved settlement reference principle; remaining market-policy, licensing, calendar, and implementation gates remain open. This document does not enable trading, create a market, connect a provider, or change application/contract behavior.

## 1. Preview regression status

The owner confirmed on 2026-12-10 that the latest Vercel Preview opened successfully and the visible application/dashboard flows appeared correct.

Latest verified preview deployment:
- URL: https://apm-agro-prediction-f2c93desa.vercel.app/
- Branch: `feature/apm-commodity-intelligence-v2`
- Commit: `0474335e5b531a9bd9364cbc96076a7c8651ab91`
- Vercel state: `READY`

This is recorded as **owner-confirmed visual/application smoke test**, not as an independently instrumented end-to-end test. The following individual transaction paths have not been independently verified from test-account evidence in this audit: login/session expiry, wallet signing, market creation, bet placement, claim/refund, and backend persistence. Do not upgrade this status to a full E2E PASS without test evidence.

GitHub Actions CI run `48454021543` for commit `0474335e5b531a9bd9364cbc96076a7c8651ab91` completed successfully:
- `backend-syntax`: SUCCESS (includes `node --check` and `npm test`)
- `frontend-build`: SUCCESS

No production deployment, merge, main-branch edit, provider call, credential creation, or contract edit was performed.

## 2. Official daily settlement research

The APM futures scope remains exactly:
- Gold — COMEX, product root `GC`
- Silver — COMEX, product root `SI`
- Brent Crude Oil — ICE Futures Europe, physical code `B`, logical `BRN`
- WTI Crude Oil — NYMEX, product root `CL`

The official exchange's **daily settlement** is distinct from a live last trade, bid/ask midpoint, delayed quote, generic spot price, and final-expiry settlement/index. The four products do not share one common settlement window or methodology.

| APM instrument | Official daily settlement reference reviewed | Published methodology/time window | Key implementation consequence |
| --- | --- | --- | --- |
| COMEX Gold (GC) | CME Gold Futures Daily Settlement Procedure | Active month uses Globex activity from 13:29:00–13:30:00 Eastern Time; VWAP is the first-tier method, with exchange-defined fallback tiers. | Must resolve a specific contract month and preserve the exchange's final published settlement, not substitute a live quote. |
| COMEX Silver (SI) | CME Silver Futures Daily Settlement Procedure | Active month uses Globex activity from 13:24:00–13:25:00 Eastern Time; VWAP is the first-tier method, with exchange-defined fallback tiers. | Silver has its own window and tick precision; do not reuse Gold timing or rounding. |
| NYMEX WTI (CL) | CME NYMEX Energy Futures Daily Settlement Procedure | Front-month CL uses Globex activity from 14:28:00–14:30:00 Eastern Time on normal days; expiry-day rules differ. | Expiry/rollover days need explicit handling; a generic active-root quote is not sufficient. |
| ICE Brent (B / BRN) | ICE Brent Crude Futures product specification | Daily settlement is the weighted average of trades in the two-minute period beginning 19:28 London time. | Use `Europe/London` with DST-aware conversion and distinguish daily settlement from final ICE Brent Index cash settlement. |

Official sources:
- CME daily settlements overview: https://www.cmegroup.com/market-data/daily-settlements.html
- CME Gold product specifications: https://www.cmegroup.com/markets/metals/precious/gold/specs
- CME Gold daily settlement procedure: https://www.cftc.gov/sites/default/files/filings/orgrules/23/08/rules0815235374.pdf
- CME Silver product specifications: https://www.cmegroup.com/markets/metals/precious/silver/specs
- CME Silver settlement procedure (official CME filing attachment): https://www.cmegroup.com/market-regulation/rule-filings/2017/09/17-358_2.pdf
- CME WTI daily settlement procedure: https://www.cmegroup.com/trading/energy/files/NYMEX_Energy_Futures_Daily_Settlement_Procedure.pdf
- ICE Brent product specifications: https://www.ice.com/products/219/Brent-Crude-Oil-Futures
- ICE Brent Index methodology (final cash settlement reference): https://www.ice.com/publicdocs/futures/ICE_Futures_Europe_Brent_Index.pdf
- CME explanation of settlement reports and publication: https://www.cmegroup.com/trading/about-settlements.html

### Important qualifications

1. CME's settlement methodology has tiered fallback rules when a VWAP cannot be calculated. APM must consume the exchange's officially published settlement result; it must not attempt to recreate exchange settlement from a partial quote feed.
2. The CME WTI document describes special rules on the final two trading days of the front month. APM must not assume the ordinary 14:28–14:30 window applies unchanged on expiry day.
3. ICE Brent's daily settlement and ICE Brent Index final cash settlement are different values serving different purposes. Do not substitute the expiry index for a normal daily settlement, or vice versa.
4. CME's public website states its displayed market data is reference-only and should not be used as validation against or a complement to its real-time MDP feed. A public webpage being readable does not grant API, redistribution, display, or prediction-market rights.
5. The exact active contract month, vendor symbol, rollover schedule, currency, unit, tick precision, final publication status and correction state must be explicit in the provider adapter. Product roots `GC`, `SI`, `BRN`, and `CL` are not sufficient.
6. All exchange windows must be interpreted in their official timezone and date context, with DST and holiday/early-close exceptions. APM's independent Saturday/Sunday `Africa/Lagos` restriction remains in force regardless of exchange reopening.

## 3. Owner-approved settlement reference principle and controlled resolution framework

On 2026-12-10, the product owner explicitly approved the following core rule: **APM futures outcomes will be determined using the official exchange-published daily settlement for a specific named futures contract month and a specified exchange trade date — not a last-traded price, generic live quote, spot price, or delayed quote.**

The following safeguards define how that approved principle should be implemented. They do not activate trading or settle the still-open policy questions:
- Use the **official exchange-published daily settlement** for the exact named futures contract month and specified exchange trade date as the resolution reference.
- **Fixed Contract Month — No Automatic Rollover (owner-approved 2026-12-10):** bind each market permanently to one exact listed futures contract month at creation. Persist and display the exact contract identifier/month, exchange, currency, unit, tick precision, target trade date, and official settlement source identifier. Never silently roll, substitute, or migrate an existing market to a later/nearby contract. If the bound contract becomes invalid, expires unexpectedly, or cannot be verified, fail closed and follow the separately approved unavailable-reference/refund policy.
- The exact contract month must be selected from a reviewed server-side exchange/provider contract master. Do not infer a listed month from product roots (`GC`, `SI`, `BRN`, `CL`) or accept a client-supplied provider symbol. The selection/expiry cut-off rule and eligible listed months still require explicit definition.
- Wait for the exchange's final/official settlement publication. Do not resolve from an intraday quote, last trade, delayed value, preliminary value, or stale cache.
- Retain the raw source record or licensed source evidence, source publication timestamp, trade date, contract identifier, normalized value, currency/unit, methodology/version, retrieval timestamp, and any correction/republication history.
- Require authorized admin/owner review and explicit on-chain resolution. AI may assist with explanation or evidence collation but must never decide or submit resolution.
- If the official settlement is missing, delayed beyond a defined operational deadline, corrected, disputed, or unavailable under the vendor entitlement, keep the market unresolved/paused and escalate for review. Never invent a replacement value or silently fall back to a different source.
- Define a documented correction window and dispute process before launch. If the exchange revises a settlement after APM resolution, the policy must specify whether the result is immutable, challengeable, or refundable; this is a product/legal decision and is not determined here.

The **reference-price principle, fixed-contract binding rule, and deterministic eligible-month selection policy are approved**. The remaining operational details below remain pending owner decisions and must not be guessed by implementation. No settlement resolver, automated resolution, or market-creation enablement may be activated until the remaining decisions and separate implementation approval are complete.

## 4. Remaining owner decisions required before resolver implementation

Before a settlement resolver or user-facing market-creation path can be implemented, APM must settle the following remaining decisions:

1. **Market wording and contract binding (partially approved):** The outcome basis is approved as the official daily settlement for a specific named contract month and specified exchange trade date. The owner has also approved **Fixed Contract Month — No Automatic Rollover**: the selected contract is immutable for that market. The exact user-facing question template and the deterministic rule for selecting an eligible listed month / preventing creation too close to expiry still need approval. Avoid vague wording such as “tomorrow's gold price”.
2. **Contract selection:** RESOLVED at policy level (owner-approved 2026-12-10). Use a trusted reviewed official contract master; reject candidates with unknown/ambiguous last-trading dates or LTD on/before the target exchange trade date; select the nearest remaining listed contract month by official exchange ordering; freeze the exact contract and evidence immutably; block creation if data is missing, stale, conflicting, ambiguous, or no candidate qualifies. No automatic rollover. The numerical expiry buffer and production-grade authenticated source remain unresolved.
3. **Settlement publication deadline:** How long after the exchange trade date does APM wait for the final official settlement before keeping the market unresolved and escalating?
4. **Corrections/disputes:** What happens if the exchange republishes/corrects a settlement after APM has recorded or resolved it?
5. **Unavailable reference:** Does an unresolved market remain paused pending official publication, or enter a refund path after a defined deadline? The existing contract's refund/claim behavior must be checked against the approved product rule before implementation.
6. **Evidence and authority:** Which authorized admin role reviews the source evidence, and what evidence must be retained before the owner wallet submits the resolution transaction?

Until the remaining choices are approved, no settlement resolver, provider settlement endpoint, automated resolution, or market-creation enablement should be implemented. The approved reference-price and fixed-contract principles alone are not sufficient to safely activate any of those paths.

## 5. Provider, licensing and calendar gates remain closed

APM still has no Barchart OnDemand account/API key or confirmed entitlement. The official exchange methodology research does not supply data redistribution or prediction-market rights.

Before a Barchart adapter can be built or enabled, obtain written confirmation covering:
- Real-time and official settlement data entitlements for all four exact contracts.
- Public display and prediction-market/reference-price use rights.
- Exact contract identifiers, active-month mapping and rollover behavior.
- Timestamp and publication/finalization semantics, correction history, currency, units and tick sizes.
- Historical retention, redistribution, derived-data/AI use and settlement/reference use.
- Rate limits, outages, maintenance and service-level expectations.
- Any additional CME/ICE exchange licensing or reporting requirements.

A successful API sample or trial key is not legal permission. Credentials must remain in backend secrets and must never be committed or exposed to the frontend.

The trusted official calendar adapter is also still absent. A normalized calendar object supplied by a caller, or a hostname check alone, is not proof of authenticity or completeness. Continue to fail closed and keep all four markets `available: false` and `tradable: false`.

## 6. Safety and legacy-project boundary

This work is documentation/research only:
- No source code, existing agriculture/FAO flow, BNB/APM flow, authentication, wallet flow, or dashboard behavior was changed.
- No smart contract was changed.
- No provider credentials or external requests were used.
- No merge or production deployment was performed.
- The current catalog-only / unavailable state remains mandatory.

**Next gate:** resolve the remaining owner decisions in Section 4 and separately approve the exact implementation scope. Provider integration remains blocked until written data rights, exact contract mappings and trusted calendar-source evidence are obtained. The existing catalog must continue to return all four futures markets as unavailable and non-tradable.


## 7. Owner decision — eligible contract selection (2026-12-10)

The product owner has approved the following deterministic rule for choosing the immutable contract month when a future APM market is created:

1. Use only a trusted, reviewed server-side official contract master for the exact approved exchange product.
2. For the specified target exchange trade date, exclude any candidate whose official last-trading date is unknown/ambiguous or is **on or before** that target date.
3. Select the nearest remaining eligible listed contract month in the official contract-master / exchange expiry ordering.
4. Persist the exact contract identifier/month, exchange/product, official last-trading date, target trade date, source evidence, retrieval timestamp, and mapping/rule version with the market as immutable metadata.
5. If authoritative contract/expiry data is missing, stale, conflicting, ambiguous, or no candidate remains, refuse market creation. Never infer from the product root, synthesize a contract month, or substitute another contract.
6. This is a one-time creation decision. It does not weaken the approved Fixed Contract Month — No Automatic Rollover rule.

**No numerical expiry buffer is approved.** The target-date-before-last-trading-date check is a minimum eligibility condition only; it is not evidence that a near-expiry contract is sufficiently safe. Do not invent a buffer or treat this decision as permission to enable live creation/trading. A separately reviewed expiry-risk decision remains an activation gate.

This approval resolves the earlier open selection-basis and no-eligible-contract questions. Publication deadlines, correction/dispute policy, unavailable-reference/refund behavior, evidence/authority, creation window, trusted data sources, numerical expiry buffer, and separate implementation authorization remain open.


## 8. Controlled settlement operations — proposed safe defaults, not yet approved

The following defaults are recommended for owner review. They are deliberately **not** treated as approved product policy and must not be implemented as live resolution behavior until the owner confirms them and the relevant contract path is tested.

1. **Publication timing:** accept only the exchange's official daily settlement for the frozen contract and exchange trade date. Wait for the provider/exchange to mark the value final under its documented publication semantics. If no final value is available, leave the market unresolved and paused; do not substitute a last trade, spot price, delayed quote, or another contract. A numeric deadline must come from a verified source SLA and an owner-approved escalation rule, not an invented timer.
2. **Corrections before resolution:** retain every observed version as append-only evidence. Use only the latest official value explicitly marked final at the time of authorized resolution; preserve the earlier value, publication/correction timestamps, source identifiers, and reason for change.
3. **Corrections after on-chain resolution:** never silently overwrite the evidence or automatically reverse/re-resolve an on-chain result. Escalate for documented admin/legal review under an owner-approved dispute policy. Any challenge/refund mechanism requires separate contract review and tests.
4. **Unavailable reference:** keep the market unresolved and block new staking. Do not automatically refund or switch to a fallback source until the owner approves the exact timeout/refund rule and the existing contract's refund mode is proven compatible. Claims/refunds for already valid outcomes must remain available.
5. **Evidence package:** retain the immutable market contract ID/month, exchange/product, target trade date, official source/product identifier, settlement value/currency/unit, final/corrected status, publication timestamp, retrieval timestamp, provider response/version reference, mapping/rule version, and a tamper-evident evidence digest. Do not store API secrets or expose raw credential-bearing responses.
6. **Authority:** an authorized reviewer verifies the official evidence; only the existing authorized owner/resolver wallet submits the on-chain resolution. AI may organize or summarize evidence but must not decide or submit resolution.
7. **Expiry risk:** no numeric buffer is approved. Until a per-product buffer or an explicitly approved alternative risk control is selected, contract creation remains blocked even when the candidate passes the strict LTD-after-target-date check.

### Owner decisions still required

- Exact market wording and target trade-date definition.
- Per-product expiry buffer or an explicitly approved alternative risk control.
- Official settlement source/identifier and final-publication SLA for each product.
- Escalation deadline if the final settlement is unavailable.
- Pre- and post-resolution correction/dispute treatment.
- Whether/when an unavailable market enters a refund path, and confirmation that the existing contract supports it safely.
- Authorized reviewer roles and evidence retention period.
- Market creation window and post-creation invalidation/cancellation procedure.

Until these decisions, trusted source authentication, data rights, and implementation approval are complete, the futures catalog remains read-only, unavailable, and non-tradable.


## 9. Official settlement publication and Barchart API capability review (2026-12-10)

### CME/COMEX/NYMEX settlement publication

CME defines daily settlement prices as fair market values determined during the product's settlement period; these are not synonymous with the last trade or generic daily close. CME's settlement access FAQ states that website settlement publication is delayed until midnight Central Time, while licensed real-time channels (MDP 3.0 / Google Pub/Sub) deliver settlement values at or near initial dissemination. CME also identifies DataMine end-of-market files as another delivery path. Therefore an APM operational deadline must be based on the actual licensed delivery channel and its documented SLA, not on the public website's display time or an assumed fixed time.

The official Gold daily settlement procedure uses a defined product settlement window and active-month methodology. APM must request the settlement for the exact immutable contract month bound to the market, not infer the contract from the active/nearby root at retrieval time. For GC, the published procedure describes 13:29–13:30 ET for the active month; this is an example of product-specific methodology, not a universal settlement time for SI or CL.

### Barchart API field-level findings

Public Barchart OnDemand documentation now confirms:
- getQuote supports futures root notation for active/nearby contracts and exposes mode (real-time/delayed/end-of-day), lastPrice, tradeTimestamp, tradeDate, and a settlement field. The last-trade fields must not be mistaken for the settlement field.
- getQuoteEod exposes an explicit settlement field described as the settlement price determined by the exchange, plus date, month, year, exchange, and datasource fields. This appears to be a potential API candidate for the APM's daily settlement reference, subject to actual per-product field availability and the exact fixed-contract symbol.
- getHistory daily bars expose OHLC/close; the public schema does not label close as the exchange settlement. Its FAQ says interval-based intraday queries may omit the settlement/close at the end of the session. Do not use generic close as a substitute for settlement.
- Barchart's getFuturesByExchange FAQ says intraday results may be delayed by up to 20 minutes due to caching; it is not sufficient proof of real-time eligibility.

Critical limitation: public API documentation is not an entitlement, a contract-specific sample, a finality guarantee, or permission to display/use the data in APM. Barchart's Master Terms say the executed Order Form controls the licensed service and restrict redistribution unless expressly authorized. CME's Information License Agreement restricts third-party redistribution and use of exchange information in the creation/settlement/maintenance of financial or derivative products unless the appropriate separate written license is obtained. ICE likewise requires a Public Display Agreement for public display and an Exchange Vendor Agreement for data redistribution. APM's intended prediction-market/reference-price use must be explicitly described to Barchart and the exchanges and expressly permitted in writing.

### Required vendor confirmation before selecting an API

Obtain written, APM-specific answers for each of GC, SI, CL and BRN:
1. Does the APM subscription include the exact product and exact named contract month, and what is the immutable provider symbol / exchange instrument ID?
2. Does getQuoteEod.settlement or getQuote.settlement provide the official exchange-published settlement for that exact contract and exchange trade date, including the corrected/final value? What is the field's publication/update/correction behavior?
3. Is a preliminary/provisional flag exposed? If not, what authoritative signal identifies final settlement and subsequent corrections?
4. Are the fields licensed for public display, storage, use as a reference price in a prediction market, and on-chain resolution? Are redistribution, historical retention, derived use, automated pause/resume and settlement use covered?
5. Which exchange fees, subscriber/device counts, public display fees, non-display fees, derived-data permissions, and additional agreements apply?
6. What are the rate limits, outage SLA, timestamp semantics, and exact contract mapping/rollover behavior?

Until the written answers and actual licensed test responses are reviewed, neither Barchart getQuote nor getQuoteEod is approved for production. In particular, do not call a generic live quote to resolve a market. The catalog remains unavailable and non-tradable.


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
