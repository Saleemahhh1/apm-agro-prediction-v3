# Phase 4 — Futures Market Integration Boundary

## Purpose

Add the four approved non-agricultural futures markets without changing APM's original agriculture prediction-market foundation or weakening existing BNB Testnet market behavior.

This document is an implementation boundary and acceptance checklist. It does not claim that a live market-data provider, official exchange calendar, or futures trading UI is already integrated.

## Preserve the existing system

- Keep FAO GIEWS / FPMA agriculture-price services and their existing routes, cache behavior, country/state scope, and UI independent.
- Keep the existing `/api/market` BNB/APM token-price behavior independent; do not repurpose it for futures.
- Keep existing authentication, dashboard, wallet, MarketFactory, PredictionMarket, claims, and refunds behavior unchanged except for separately reviewed, explicitly scoped changes.
- Do not introduce a generic crypto-market catalog or use CoinGecko for agricultural commodity prices.
- Work on this feature branch only. Do not merge, deploy, or modify `main` as part of this integration task.

## Approved futures catalog

| ID | Market | Exchange | Exchange timezone |
| --- | --- | --- | --- |
| `gold` | Gold futures | COMEX | `America/Chicago` |
| `silver` | Silver futures | COMEX | `America/Chicago` |
| `brent` | Brent crude oil futures | ICE Futures Europe | `Europe/London` |
| `wti` | WTI crude oil futures | NYMEX | `America/Chicago` |

Exchange product/root codes are not provider-specific active-contract symbols. Do not infer a live provider symbol or rollover rule from a root code.

**Owner-approved contract binding rule (2026-12-10): Fixed Contract Month — No Automatic Rollover.** Each created market must be bound to one exact listed contract month, persisted and displayed as immutable market metadata. An existing market must never silently roll or substitute a nearby/later contract. The owner-approved selection rule (2026-12-10) uses a trusted, reviewed server-side official contract master, rejects candidates with unknown/ambiguous last-trading dates or dates on/before the target exchange trade date, and selects the nearest remaining listed contract month by official exchange ordering. Persist the exact contract identity, expiry, target date, source evidence, retrieval time, and rule version immutably. Missing, stale, conflicting, or ambiguous master data blocks creation. No numerical expiry buffer is approved; the minimum date check is not launch authorization. If the bound contract cannot be verified, keep the market unavailable; never choose a replacement automatically.

## Required backend boundary

The current Phase 4 domain services are validators, not live adapters:

1. A provider adapter must obtain a quote and map the provider's exact symbol/contract to the approved instrument.
2. An official exchange-calendar adapter must obtain the product-specific session, holidays, early closes, daylight-saving changes, and every intraday break.
3. The eligibility service must be the sole composition point: validate the calendar first, then validate the quote against that verified session.
4. A dedicated futures route/module must be isolated from `/api/commodities` (FAO agriculture) and `/api/market` (existing BNB/APM behavior).
5. Missing configuration, provider failure, unverified mapping, stale/delayed quote, invalid price, unverified calendar, closed session, intraday break, or Nigeria weekend must fail closed.

Do not add stale-cache fallback as a tradability source. Historical observations may be retained with their original source and timestamps, but they must never be represented as a current executable quote.

## Trading eligibility and user communication

- Prediction/staking is permitted only when the official product session is verified open and a valid real-time quote is verified.
- Apply the Saturday/Sunday restriction using `Africa/Lagos`, independently of the exchange's local session.
- Display exchange-local session information with Nigeria-local time conversion; never hardcode one universal trading-hours table.
- When eligibility cannot be verified, return the approved user-facing message:
  - Title: **Predictions Temporarily Unavailable**
  - Body: **We cannot verify a reliable market price at this time. Predictions for this market are temporarily disabled. Please check again later.**
- Preserve source, provider, instrument, contract, quote mode, quote timestamp, calendar authority, calendar retrieval timestamp, and relevant validation outcome for audit.

## Provider and data-rights gate

Do not implement or enable a production provider adapter until all of the following are verified:

- APM has valid credentials and the subscribed package explicitly includes the required real-time quote entitlement.
- Written rights cover public display, prediction-market/reference-price use, storage/history, redistribution, and any automated pause/resume or settlement-related use.
- Exact provider symbols, eligible listed contract months, the approved expiry cut-off, no-rollover enforcement, quote timestamp units, quote mode semantics, and currency/units are confirmed from provider documentation or support.
- The official CME Group / ICE calendar source and product-specific session/break mapping are verified.
- The provider's data and calendar provenance can be independently audited.

A provider's presence on an exchange vendor list, an HTTPS hostname, or a successful API response alone does not establish APM's data rights or prove the payload is authoritative.

## On-chain safety boundary

- Off-chain services cannot make Solidity independently know whether an exchange is open or a quote is fresh.
- The existing trading-pause guard must remain fail-safe: pause blocks new bets, while valid claims/refunds remain available.
- Only the authorized factory owner may resume trading; market creators may pause only within the existing contract rules.
- AI may summarize evidence, but it must not resolve a market or autonomously submit settlement.
- Resolution remains an explicit, permission-checked action by the authorized resolver using a verified reference.

## Phase 4 acceptance gates

1. CI passes for both the V3 application branch and the contract guard branch.
2. Unit tests cover quote identity/mode/price/timestamp, calendar authority/product/timezone/session/breaks/holidays, Nigeria weekend behavior, and fail-closed composition.
3. A dedicated futures API is tested without modifying existing FAO or BNB routes.
4. Provider entitlement, legal rights, exact symbols/rollover, and calendar source are documented before any live adapter is enabled.
5. Frontend displays the four markets and explicit unavailable states without invented prices.
6. End-to-end tests prove that unavailable/closed/stale conditions block new staking while claims/refunds and existing agriculture/BNB flows continue to work.
7. Deployment and any merge remain separate approval steps.

## Current verified status

- Provider-neutral quote validation, official-calendar snapshot validation, and composed eligibility validation exist in the Phase 4 feature branch.
- These modules fail closed and deliberately do not fetch external data.
- A read-only `GET /api/futures/catalog` route is now mounted with its own rate limit. It lists the four approved instruments but explicitly returns `available: false` and `tradable: false` for every market, with no price field, until provider and official-calendar adapters are verified.
- The route has an integration test asserting all four markets remain unavailable and no price is exposed.
- A real Barchart/CME/ICE quote/calendar adapter, futures UI, and production provider entitlement are not yet verified or enabled.
- Contract trading-pause protection and contract-size tests are implemented on the separate contract feature branch.
