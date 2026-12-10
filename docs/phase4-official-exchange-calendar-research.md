# Phase 4 — Official Exchange Calendar Research (Pre-Integration)

**Research checked:** 2026-12-10  
**Branch:** `feature/apm-commodity-intelligence-v2`  
**Status:** Research only. No provider adapter, credentials, live prices, trading enablement, contract change, or deployment is introduced by this document.

## Approved APM policy

APM's approved Phase 4 scope remains:
- Gold — COMEX
- Silver — COMEX
- Brent Crude Oil — ICE Futures Europe
- WTI Crude Oil — NYMEX

APM's independent policy remains stricter than the exchanges' electronic trading windows: **new predictions/staking are blocked for all of Saturday and Sunday in Nigeria (`Africa/Lagos`)**, even when an exchange's electronic session is open. Exchange session status is an additional gate, not a replacement for this APM policy.

## Official product references reviewed

| APM instrument | Exchange/product | Official reference | What it confirms |
| --- | --- | --- | --- |
| Gold | COMEX Gold Futures (GC) | https://www.cmegroup.com/markets/metals/precious/gold/specs | Product code GC; Globex session and daily maintenance break; contract unit and termination rule. |
| Silver | COMEX Silver Futures (SI) | https://www.cmegroup.com/markets/metals/precious/silver/specs | Product code SI; Globex session and daily maintenance break; contract unit and termination rule. |
| Brent | ICE Futures Europe Brent Crude Futures (B / logical BRN) | https://www.ice.com/products/219/Brent-Crude-Oil-Futures | Physical/logical product codes, trading hours, Sunday opening, settlement description and last-trading rule. |
| WTI | NYMEX Light Sweet Crude Oil Futures (CL) | https://www.cmegroup.com/markets/energy/crude-oil/light-sweet-crude.contractSpecs.html | Benchmark product identity and product overview; use current product-specific specs and holiday schedule for runtime sessions. |
| All CME products | CME Globex hours and holiday schedules | https://www.cmegroup.com/trading-hours | Exchange holiday schedules, product filters, early closes and schedule caveat. |

## Findings that affect implementation

1. **Root symbols are not active contract symbols.** GC, SI, BRN/B and CL identify product families. They do not prove the provider's exact active contract, month, expiry, or rollover selection. No provider mapping should be enabled until the vendor returns a verifiable contract identifier and APM has reviewed the rollover rule.
2. **Daily maintenance breaks are product-specific.** CME Gold and Silver official specifications show a daily maintenance interval. WTI must use the current CL product schedule, not a generic CME schedule or a schedule copied from Gold/Silver.
3. **ICE Brent has its own session and DST handling.** ICE publishes London-local hours and notes that US DST and UK BST do not always change on the same date; it also references temporary trading-hour circulars. A fixed UTC offset is unsafe. Use `Europe/London` and the current official product schedule.
4. **Holiday schedules can change.** CME states holiday schedules are subject to change and are usually finalized approximately two weeks before the holiday. Runtime eligibility must use a current, effective-date, product-specific official schedule, including early closes.
5. **APM weekend rule overrides exchange availability.** CME and ICE sessions can reopen on Sunday. That does not permit APM predictions on Saturday/Sunday Nigeria time.
6. **A public official webpage is not automatically a machine-readable calendar feed.** The current calendar module validates a normalized snapshot; it does not fetch, authenticate, or prove the integrity of an official exchange payload. HTTPS hostname checking alone is not source authenticity. Do not connect a generic HTML page or a user-supplied calendar object and treat it as trusted.
7. **Settlement and daily quote are different concepts.** ICE Brent's product page describes a daily settlement period and final-contract settlement mechanics. The eventual APM market rules must explicitly choose the permitted reference value and its timestamp; do not silently substitute a delayed quote, last trade, settlement, or index value.

## Required calendar-adapter acceptance before activation

- Document the exact official source/feed or licensed calendar product for each of GC, SI, BRN and CL.
- Verify source authenticity (not just hostname), product identity, effective date, timezone, session status, every intraday break, holiday and early-close exceptions.
- Preserve IANA timezones: `America/Chicago` for COMEX/NYMEX and `Europe/London` for ICE Brent; convert for display only.
- Handle US/UK DST transitions independently.
- Reject missing, stale, incomplete, contradictory, or unauthenticated schedules.
- Keep the independent `Africa/Lagos` Saturday/Sunday restriction.
- Test normal sessions, daily maintenance, Sunday reopen (still blocked by APM policy), public holidays, early closes, DST mismatch weeks, and provider/calendar outages.
- Keep all markets unavailable until this evidence and tests exist.

## Barchart onboarding gate — not started

APM does not yet have a Barchart OnDemand account/API key or confirmed entitlement. Once the calendar and progression audits are complete, onboarding should be a separate controlled step:

1. Create an APM-owned Barchart OnDemand account using an APM-controlled business email/contact.
2. Request a written quote and trial/demo access for the four exact futures products.
3. Obtain the API key securely; store it only in the backend secret manager (never Git, frontend variables, chat, logs, or source code).
4. Ask Barchart to confirm in writing: real-time entitlement per symbol; exact active-contract symbol syntax and contract identifiers; timestamp units and quote-mode semantics; rollover behavior; rate limits; historical access; and outage/maintenance behavior.
5. Obtain written rights for public display to APM users, prediction-market/reference-price use, historical storage, redistribution, derived calculations/AI use where applicable, and any settlement or automated pause/resume use.
6. Independently confirm CME/ICE data rights and any exchange fees/agreements that Barchart's contract does not cover.
7. Test in a non-production environment with read-only requests and synthetic fixtures. Keep the APM catalog unavailable and staking disabled until every legal, data, calendar, and technical gate is approved.

**No account has been created and no vendor has been contacted by this research.** Do not enable live data or trading based solely on a trial key, sample response, public product page, or successful API call.



## 10. Official expiry/calendar and data-rights findings (2026-12-10)

- CME's official expiration calendar supports filtering by product name/code and event type, including Last Trade Date. Its product-calendar description says it covers active products and provides first/last trade and settlement dates. This is the correct official reference for per-contract CME dates, but the public interactive page is not, by itself, an authenticated APM machine feed.
- ICE's official expiry calendar lists product-level events and exposes a Brent expiry details page with contract month, first trade date, last trade date, and final settlement date for individual months. The official Brent product specification confirms symbol B / logical BRN and its product-specific last-trading rule. Again, public webpage availability does not establish a licensed/authenticated machine feed for automated APM use.
- CME's current public settlement FAQ distinguishes public website publication (midnight CT delay) from licensed real-time market-data channels and DataMine end-of-market files. Any settlement deadline must be derived from the selected licensed channel's service terms.
- CME's Information License Agreement restricts redistribution and use of CME information in creation/settlement/maintenance of financial or derivative products unless expressly licensed. ICE says public display of delayed prices requires a Public Display Agreement and redistribution of ICE futures data requires an authorized vendor agreement. A Barchart API subscription alone must not be assumed to satisfy every exchange-side use right.
- The current public NYMEX Chapter 200 PDF contains Rule 200102.F but bears a 2009 copyright notice. Use it as a research lead only; before production use, reconcile against the latest effective rulebook revision and CME's official per-contract CL expiration-calendar entry. If either is unavailable or conflicting, fail closed.

### Operational implication

No source adapter can be called trusted solely because it uses HTTPS or returns data from an official-looking domain. Production requires documented source authorization, authentication/integrity controls, effective-date/version tracking, contract-specific records, and a written rights matrix covering APM's public display and prediction-market settlement use. Until then, retain the catalog-only state.
