# Phase 4 — Contract-Month Eligibility and Expiry Research

**Research date:** 2026-12-10  
**Application branch:** `feature/apm-commodity-intelligence-v2`  
**Status:** Official expiry-rule research updated; nearest-eligible contract selection is owner-approved. Numerical expiry buffer, trusted production contract-master source, and market-creation activation remain unapproved.

## 1. Purpose and fixed boundary

The owner has approved **Fixed Contract Month — No Automatic Rollover**. Each APM futures market must remain permanently bound to one exact listed contract month. This research examines how the four approved exchange products list contracts and define the end of trading so that a future deterministic eligibility policy can be designed.

This document does **not** choose a contract month, set a minimum days-to-expiry buffer, authorize market creation, enable trading, or permit a provider integration. The existing catalog must continue to show all four markets as unavailable and non-tradable.

Approved instruments remain exactly:
- COMEX Gold Futures — `GC`
- COMEX Silver Futures — `SI`
- ICE Futures Europe Brent Crude Futures — physical `B`, logical `BRN`
- NYMEX WTI Light Sweet Crude Oil Futures — `CL`

## 2. Exchange-published listing and expiry facts

| Product | Official listing information reviewed | Official trading termination / expiry information reviewed | Consequence |
| --- | --- | --- | --- |
| COMEX Gold (`GC`) | CME product specifications list monthly contracts for 26 consecutive months, plus June and December contracts in the nearest 72 months. | Trading terminates at 12:30 p.m. Central Time on the third-last business day of the contract month. | A generic monthly sequence is insufficient for distant months; use the exchange's current listed-contract master and expiration calendar. |
| COMEX Silver (`SI`) | CME product specifications list monthly contracts for 26 consecutive months, plus July and December contracts in the nearest 60 months. | Trading terminates at 12:25 p.m. Central Time on the third-last business day of the contract month. | Silver has a different long-dated listing cycle and a different termination time from Gold. Do not reuse GC month-generation rules. |
| ICE Brent (`B` / `BRN`) | ICE product specifications state up to 156 consecutive contract months, or as otherwise determined by the Exchange. | Trading ceases at the end of the designated settlement period on the last ICE Business Day of the second month preceding the relevant contract month. ICE gives March contract month → last Business Day of January as an example, with special Christmas/New Year preceding-business-day adjustment. | Contract expiry is materially earlier than the delivery month. The rule must use ICE Business Days and official expiry data, not a CME calendar. |
| NYMEX WTI (`CL`) | NYMEX Rulebook Chapter 200, Rule 200102.F states that trading ceases after the third business day prior to the 25th calendar day of the month preceding delivery; if the 25th is a non-business day, use the last business day preceding the 25th as the reference date and count back three business days. | Use the official per-contract CME expiration calendar and verify the rule text against the latest effective NYMEX rulebook revision. Do not rely on an old fact card or shorthand formula. |

## 3. Official sources

### COMEX Gold and Silver
- Gold Futures contract specifications: https://www.cmegroup.com/markets/metals/precious/gold/specs
- Silver Futures contract specifications: https://www.cmegroup.com/markets/metals/precious/silver/specs
- CME Metals Product Guide (current listing/termination summary): https://www.cmegroup.com/markets/metals/metals-product-guide
- CME Expiration Calendar: https://www.cmegroup.com/tools-information/calendars/expiration-calendar.html

The current CME Metals Product Guide was crawled with a last-updated timestamp of 8 December 2026. Product-specific pages state the Gold and Silver listed-month patterns and their distinct termination times. The expiration calendar supports filtering by product/code and event type, including settlement, first/last trade and delivery dates.

### ICE Brent
- ICE Brent Crude Futures product specifications: https://www.ice.com/products/219/Brent-Crude-Oil-Futures
- ICE expiry calendars: available through ICE's official product/market tools; a trusted machine-readable calendar feed and its authenticity method have not yet been established for APM.

ICE's product specification states the contract-month expiry rule and its holiday adjustment. It also identifies the product's ICE Business Day calendar and the physical/logical product codes.

### NYMEX WTI
- CME NYMEX WTI product page: https://www.cmegroup.com/markets/energy/crude-oil/light-sweet-crude.contractSpecs.html
- CME Expiration Calendar: https://www.cmegroup.com/tools-information/calendars/expiration-calendar.html
- CME WTI fact card (historical reference only; dated 2012): https://www.cmegroup.com/trading/files/WTI-Fact-Card.pdf

The current product page identifies the instrument as NYMEX WTI CL and exposes CME's interactive expiration calendar. The historical fact card contains a detailed expiry formula, but its age means the production implementation must reconcile it against current exchange rules, current expiration dates, and any later rule amendments before relying on it.

## 4. Initial candidate framework — superseded by owner approval in Section 8

A future server-side contract resolver should be based on the following controls:

1. **Exchange-listed contract master only.** Retrieve exact listed contract identifiers and contract months from a trusted, reviewed exchange/provider source. Never synthesize a contract from a root code alone, accept a browser-supplied provider symbol, or infer listing availability from a generic month pattern.
2. **Official expiry date per contract.** Store the official last-trading/termination date, exchange business-day calendar, source identifier, effective date, retrieval time, and mapping/rule version with the contract record.
3. **Target-date eligibility.** The owner-approved minimum rule rejects a candidate when its official last-trading date is unknown/ambiguous or on/before the target exchange trade date. A numerical expiry buffer remains a separate unresolved risk decision.
4. **Immutable binding.** At market creation, persist the exact contract identifier, month, exchange, product code, expiry date, settlement source, currency, unit, tick precision, and mapping version. Never roll or substitute after creation.
5. **Fail closed.** If the source is missing/stale, the month is not listed, expiry is ambiguous, calendars disagree, or no eligible contract exists, refuse creation and leave the futures catalog unavailable. Do not silently choose the next month.
6. **Human review for exceptional cases.** An authorized operator must review any exception; an automated resolver must not invent an alternative contract.

This framework is an engineering recommendation, not a newly approved APM policy. In particular, it does not imply “always choose the nearest month” or “always choose the front month.” Those shortcuts can select a contract too close to expiry, select a month not listed for a particular product, or conflict with the fixed-contract promise.

## 5. Decisions still required from the owner

Before implementing contract selection or market creation, APM must explicitly decide:

1. **Selection basis:** Should APM choose the nearest listed contract whose official last-trading date is after the intended target trade date, or should the product use a farther-out month?
2. **Minimum expiry buffer:** How many exchange business days must remain between market creation (or target trade date) and the contract's last trading day? Should this differ across GC, SI, Brent and CL?
3. **Creation window:** How far ahead may a market target date be set, and must the contract already be listed and confirmed at creation?
4. **No eligible contract:** Should creation be blocked until a suitable contract month is listed, with no fallback/substitution?
5. **Expiry-source conflict:** If provider contract master and official exchange calendar disagree, should the market remain unavailable pending manual review? Recommended safe default: yes.
6. **Contract invalidation after creation:** If the exchange changes an expiry date or contract listing after a market is created, what owner-approved cancellation/refund path applies? The immutable contract binding still forbids silent replacement.

No numerical buffer is proposed here because it would be an unapproved product-risk decision. APM should not select a value merely for implementation convenience.

## 6. Implementation gates

The following remain mandatory:
- Current authoritative expiry calendar or official machine-readable expiry source for each product.
- Verifiable authenticity and provenance for the source payload; HTTPS hostname checks alone are not authentication.
- Exact provider symbol and contract-month mapping for each listed contract, confirmed against the vendor entitlement.
- Written rights for APM's public display, prediction-market/reference-price use, storage and settlement use.
- The selection algorithm is owner-approved in Section 8. Numerical expiry buffer, creation window, and invalidation/refund behavior remain open.
- Separate implementation approval and tests before any market-creation path is added.

Until these gates are met, do not add provider calls, contract-month resolver code, futures market creation, automated pause/resume, settlement resolution, or smart-contract changes.

## 7. Legacy-project protection

This work is documentation/research only:
- No application source, FAO/FPMA pricing, FX conversion, BNB/APM flow, authentication, wallet behavior, UI, or smart contract was changed.
- No provider account, API key, credential, or live data request was created.
- No merge, production deployment, or main-branch edit was performed.
- The catalog-only, unavailable, non-tradable state remains mandatory.


## 8. Owner decision — deterministic eligible-contract selection (2026-12-10)

The product owner has now approved the following selection policy:

1. APM must obtain the candidate list from a trusted, reviewed **server-side official contract master** for the exact exchange product. A root code or generated month string is never sufficient.
2. For the market's specified **target exchange trade date**, discard any contract that is not currently confirmed as listed, has an unknown/ambiguous official last-trading date, or has a last-trading date that is **on or before** the target trade date.
3. From the remaining eligible contracts, APM selects the **nearest eligible listed contract month** according to the official contract master / exchange expiry ordering. The resolver must not choose a contract merely because it is the generic front month.
4. Persist the exact selected contract identifier, contract month, exchange/product identity, official last-trading date, target trade date, source evidence, retrieval time, and mapping/rule version as immutable market metadata.
5. If the contract master or expiry evidence is missing, stale, conflicting, or ambiguous, or if no contract satisfies the rule, **block market creation**. Do not guess, synthesize, substitute, or silently fall forward to an unverified month.
6. This selection happens only at market creation. It does not authorize automatic rollover after creation; the fixed-contract/no-rollover rule remains absolute.

### Expiry-buffer decision remains open

The owner has **not** approved a numerical minimum expiry buffer. The strict date check above is the approved minimum eligibility rule, not a claim that a contract close to expiry is operationally safe. APM must not invent a 5/10/15-day value or treat the absence of a numerical buffer as approval to launch. The minimum buffer, if any, remains a separate product-risk decision and must be reviewed before live market creation/trading is enabled.

This approval supersedes the earlier “Selection basis” and “No eligible contract” items in Section 5. Other open decisions (creation window, source conflict handling beyond fail-closed, and post-creation invalidation/refund behavior) remain open. No resolver or market-creation code is authorized by this documentation decision.


## 9. Official-source verification addendum — expiry rules (2026-12-10)

A further review of current official exchange pages and rulebook material confirms the following, with one important production-source qualification:

| Product | Verified official rule / listing evidence | Engineering treatment |
| --- | --- | --- |
| COMEX Gold (GC) | CME Gold specifications list monthly contracts for 26 consecutive months plus June/December contracts in the nearest 72 months. Trading terminates at 12:30 p.m. Central Time on the third-last business day of the contract month. CME's Gold contract calendar exposes exact contract codes and per-month last-trade dates (for example, GCZ26 and GCF27). | Never generate all months from a simple monthly pattern. Read exact listed contracts and last-trade dates from the official product calendar/contract master. |
| COMEX Silver (SI) | CME Silver specifications list monthly contracts for 26 consecutive months plus July/December contracts in the nearest 60 months. Trading terminates at 12:25 p.m. Central Time on the third-last business day of the contract month. | Use SI-specific official listing and expiry records; do not reuse Gold listing or time rules. |
| ICE Brent (B / logical BRN) | ICE product specifications state that trading ceases at the end of the designated settlement period on the last ICE Business Day of the second month preceding the contract month, with the stated Christmas/New Year adjustment. ICE's official expiry page publishes contract-month rows with exact Last Trade Date (LTD), First Notice Date and Final Settlement Date. | Prefer the official per-contract expiry table over locally calculated dates. Treat ICE Business Days and the official LTD as authoritative. |
| NYMEX WTI (CL) | NYMEX Rulebook Chapter 200, Rule 200102.F states that trading ceases after the third business day prior to the 25th calendar day of the month preceding delivery. If the 25th is a non-business day, the reference shifts to the last business day preceding the 25th, then the rule counts back three business days. | The previously written shorthand “four business days before the 25th” is not a safe general formula. Use the official per-contract CME expiration calendar / verified current rule text; never implement from a secondary fact card or shorthand alone. |

### Official references reviewed

- CME Metals Product Guide (last-updated stamp shown as 8 Dec 2026): https://www.cmegroup.com/markets/metals/metals-product-guide
- CME Gold contract specifications: https://www.cmegroup.com/markets/metals/precious/gold/specs
- CME Silver contract specifications: https://www.cmegroup.com/markets/metals/precious/silver/specs
- CME Gold contract calendar: https://www.cmegroup.com/markets/metals/precious/gold/calendar
- CME expiration calendar: https://www.cmegroup.com/tools-information/calendars/expiration-calendar.html
- NYMEX Rulebook Chapter 200, Rule 200102.F: https://www.cmegroup.com/content/dam/cmegroup/rulebook/NYMEX/2/200.pdf
- CME NYMEX WTI product page: https://www.cmegroup.com/markets/energy/crude-oil/wti-crude-oil-futures.contractSpecs.html
- ICE Brent specifications: https://www.ice.com/products/219/Brent-Crude-FuturesProduct
- ICE Brent official expiry details: https://www.ice.com/products/219/brent-crude-futures/expiry

### Remaining verification condition

These official references establish product identity, listing patterns, published termination rules, and that exchange-published per-contract expiry dates exist. They do not by themselves provide APM with an authenticated, licensed, production-ready contract-master feed. Before code consumes these records, APM must establish a trusted retrieval/authentication method, update/version detection, effective-date handling, and permission to use/store the data. The WTI rulebook PDF must also be checked against the latest effective NYMEX rulebook revision and the official per-contract calendar before production logic is implemented. If any source cannot be verified or sources disagree, fail closed and block market creation.

No numerical expiry buffer is approved. No source code, provider integration, market-creation route, smart contract, FAO/FPMA, FX, BNB/APM, auth, wallet, merge, or deployment is changed by this research addendum.


## 9. Official-source rulebook cross-check and implementation boundary

The current official NYMEX Rulebook index lists Chapter 200 (Light Sweet Crude Oil Futures). Rule 200102.F in the linked Chapter 200 PDF states the CL termination rule, including the non-business-day adjustment. The rule text is useful for understanding the product rule, but the PDF surfaced by the public index carries an old copyright notice; therefore APM must not treat that PDF alone as proof of the latest effective revision. Before production logic is built, compare the rule against the latest effective Chapter 200 publication and the official per-contract CME expiration-calendar record. If the rulebook revision and per-contract calendar cannot be reconciled, fail closed.

Official current navigation: https://www.cmegroup.com/rulebook/NYMEX/ . Official per-contract calendar: https://www.cmegroup.com/tools-information/calendars/expiration-calendar.html . The calendar supports product/code and Last Trade Date filtering. Neither public page alone establishes an authenticated, licensed machine-readable contract-master feed for APM.

No formula-based expiry calculator should be implemented for any of the four instruments in this phase. The approved selection service must consume verified per-contract official expiry records; it must not synthesize listings or dates from generic monthly patterns.


## Expiry-risk buffer research and current decision (2026-12-10)

### What official exchange rules establish

The official product specifications establish listing conventions and the last-trading/termination date for each exact product; they do not prescribe an APM-style minimum distance between a prediction's target trade date and the contract's last-trading date.

- COMEX Gold (GC): CME's current product specification states termination at 12:30 p.m. CT on the third-last business day of the delivery month. Source: https://www.cmegroup.com/markets/metals/precious/gold/specs
- COMEX Silver (SI): CME's current product specification states termination at 12:25 p.m. CT on the third-last business day of the contract month, with its own listed-month pattern. Source: https://www.cmegroup.com/markets/metals/precious/silver/specs
- ICE Brent (B / logical BRN): ICE states trading ceases at the end of the designated settlement period on the last ICE Business Day of the second month preceding the contract month, with special Christmas/New Year adjustments. The official expiry detail table supplies per-contract LTD/FSD records. Sources: https://www.ice.com/products/219/Brent-Crude-Oil-Futures and https://www.ice.com/products/219/brent-crude-futures/expiry
- NYMEX WTI (CL): The official product page identifies CL as the benchmark WTI contract and links to CME's interactive expiration calendar. NYMEX Rule 200102.F has historically specified the third business day before the 25th calendar day of the month preceding delivery, with a special adjustment when the 25th is not a business day. The public rule text previously reviewed is an older rulebook PDF; the exact effective rule text and per-contract CME expiry record must be reconciled before any production calculation. Sources: https://www.cmegroup.com/markets/energy/wti-crude-oil-futures.contractSpecs.html and https://www.cmegroup.com/tools-information/calendars/expiration-calendar.html

CME's expiration calendar can filter by product/code and event type, including Last Trade Date and Settlement Date. It is a useful official reference, but the interactive public page is not itself proof of an authenticated, licensed, machine-readable production feed.

### Risk conclusion

No official exchange rule establishes a universal 5-, 10-, or 15-day APM buffer. The exchanges define contract expiry; APM must independently decide its risk tolerance. A calendar-day count is especially unsuitable as a universal rule because the four products have different listing cycles, expiry conventions, business-day calendars, and settlement windows.

The existing strict gate (official LTD must be later than the target exchange trade date) is necessary but not sufficient to demonstrate adequate liquidity, settlement availability, or operational recovery time. It must not be described as a completed expiry-risk control.

### Safe alternatives for owner review (not approved or implemented)

1. Per-product minimum exchange-business-session buffer: require the target trade date to be earlier than LTD by a separately approved number of official product business sessions. This is measurable and calendar-aware, but each product's threshold still needs evidence and owner approval.
2. Contract-month exclusion rule: exclude the nearest/expiring listed contract and select a later eligible listed month. This is easier to explain but is only an ordinal proxy; it does not prove liquidity or a sufficient time gap and may select a thinly traded month.
3. Evidence-based liquidity + time-to-expiry gate: require both a minimum remaining business-session distance and verified liquidity/volume/open-interest evidence for the exact contract. This is more robust but needs licensed data, documented thresholds, and reliable historical evidence.
4. No live activation until evidence exists: keep contract selection informational/catalog-only and block creation/trading until a product-specific buffer or equivalent risk control is approved and tested. This is the current safe state.

No alternative above is owner-approved. Do not invent thresholds, silently change the existing selection policy, or enable market creation. Continue to block live activation until the owner approves a measurable per-product control and its source/evidence requirements.
