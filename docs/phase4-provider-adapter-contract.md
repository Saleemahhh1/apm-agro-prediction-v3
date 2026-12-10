# Phase 4 — Provider Adapter Contract

## Status and scope

This is a provider-neutral interface specification for the APM futures integration. It does not select a vendor, assert data rights, contain credentials, fetch live data, or enable trading. The existing quote and calendar validators remain the final fail-closed gates.

The approved instruments remain Gold (COMEX), Silver (COMEX), Brent Crude Oil (ICE Futures Europe), and WTI Crude Oil (NYMEX). Existing FAO agriculture pricing and the BNB/APM market-price route are outside this adapter boundary.

## Architecture boundary

Use separate, replaceable adapters:

1. **Quote adapter** — obtains a quote from a specifically approved provider and maps its exact provider instrument/contract to one approved APM instrument.
2. **Calendar adapter** — obtains the official product-specific exchange schedule, including holidays, early closes, daylight-saving transitions, daily sessions, and all intraday breaks.
3. **Eligibility service** — remains the only composition point. It validates the calendar first, then the quote against the verified open session.
4. **Futures route** — calls the eligibility service and returns a safe unavailable response on any missing, invalid, stale, delayed, or unverified dependency.

Do not let route handlers, frontend code, AI features, or arbitrary callers set `marketOpen: true`, select an unverified provider symbol, or bypass the eligibility service.

## Canonical quote envelope

A quote adapter may return only a normalized object with these fields:

| Field | Requirement |
| --- | --- |
| `provider` | Exact configured provider identifier; never supplied by the client |
| `symbol` | Exact provider symbol returned for the mapped instrument |
| `instrumentId` | One of `gold`, `silver`, `brent`, `wti` |
| `contract` | Exact contract identifier where applicable; never inferred from a root code |
| `price` | Positive finite numeric value |
| `currency` | Explicit ISO currency code where supplied |
| `unit` | Explicit provider/exchange unit, such as troy ounce or barrel; do not infer |
| `timestamp` | Normalized ISO-8601 UTC timestamp derived only after provider timestamp units are confirmed |
| `mode` | Provider's documented quote mode, normalized without converting delayed/indicative values to real-time |
| `receivedAt` | Adapter receipt time in ISO-8601 UTC |
| `mappingVersion` | Version/identifier of the reviewed provider-to-exchange mapping |

The adapter must reject an unknown timestamp unit, missing quote mode, ambiguous contract, unexpected currency/unit, symbol mismatch, non-finite or non-positive price, and provider response that cannot be mapped unambiguously. Never guess whether a numeric timestamp is seconds or milliseconds.

The existing domain validator remains authoritative for provider identity, exact symbol, real-time mode, timestamp freshness, positive price, and verified open-session state. Do not loosen its allowlists to accommodate a provider response.

## Contract and rollover mapping

A root code (for example `GC`, `SI`, `BRN`, or `CL`) is not sufficient evidence of an active contract. Before enabling a mapping, record and independently verify:

- Exchange and exact exchange product name.
- Provider's exact symbol format and returned contract identifier.
- Exact contract month/expiry and last-trade rules, frozen on the market record.
- The reviewed eligible-month selection rule and expiry cut-off (still to be approved).
- Explicit confirmation that no automatic rollover or silent contract substitution is permitted for an existing market.
- Treatment of expiry, holidays, missing volume/open interest, and provider symbol changes.
- Currency, quote unit, tick size, and any price scaling.
- Mapping owner, review date, source documentation, and mapping version.

**Owner-approved market binding rule (2026-12-10): Fixed Contract Month — No Automatic Rollover.** At market creation, bind the market to one exact listed contract month and persist that immutable contract identity with the market. Never silently roll, substitute, or migrate an existing market to a nearby/later month. The exact month must come from a reviewed server-side contract master; never infer it from a root code or accept a client-supplied provider symbol.

The eligible-month selection policy is owner-approved (2026-12-10): use only a trusted, reviewed server-side official contract master; for the target exchange trade date exclude candidates with unknown/ambiguous last-trading dates or dates on/before the target date; then select the nearest remaining listed contract month by official exchange ordering. Persist the exact contract identity/month, exchange/product, official last-trading date, target trade date, source evidence, retrieval time, and rule/mapping version as immutable metadata. If the master is missing, stale, conflicting, ambiguous, or yields no candidate, block creation. No automatic rollover or substitution is permitted. No numerical expiry buffer is approved, so this minimum date test does not authorize creation or trading. If the bound contract is missing, ambiguous, expired contrary to policy, or cannot be verified, mark the market unavailable and fail closed. Do not substitute another contract. The separately approved unavailable-reference/refund policy must govern the eventual user outcome.

## Canonical calendar envelope

A calendar adapter must provide a product-specific snapshot containing:

- Exchange and exact product identity.
- Official authority and documented source reference.
- Exchange IANA timezone.
- Retrieval timestamp and effective trading date.
- Explicit session status and session open/close timestamps with timezone.
- Every intraday break, including a positive declaration that the break list is complete.
- Holiday/early-close treatment for the effective date.
- Source version or schedule identifier when the authority provides one.

A successful HTTP response, HTTPS hostname, generic exchange hours page, or an incomplete schedule is not sufficient. The adapter must establish the official source and product-specific schedule. If a complete break list cannot be verified, return unavailable. Preserve the existing Nigeria weekend restriction using `Africa/Lagos`, independently of the exchange session.

## Runtime and failure behavior

- Apply bounded request timeouts and bounded retries; do not let a provider outage hang the API.
- Validate provider response shape and size before normalization.
- Do not log API keys, authorization headers, signed URLs, or full secret-bearing provider responses.
- Keep credentials server-side in the approved secret store; never expose them to the browser.
- Do not use a cached quote to authorize new predictions. A historical quote may be stored only with its original source, contract, mode, timestamp, and provenance, and must not be labelled live.
- On timeout, rate limit, authentication failure, malformed payload, missing field, provider mismatch, delayed/indicative mode, stale quote, unverified calendar, closed session, break, or Nigeria weekend: return unavailable and do not permit new staking.
- A provider failure must not affect FAO agriculture pricing, BNB/APM pricing, claims, refunds, or other existing flows.
- Any future pause automation must use the existing authorized on-chain pause controls. Only the authorized factory owner may resume; a market creator's pause permission must not be widened.

## Data rights and activation gate

No production adapter may be enabled until APM has all of the following in writing:

1. Valid provider credentials and explicit real-time entitlement for each required instrument.
2. Rights for public display to APM users and use as a prediction-market/reference price.
3. Rights for retention/history, redistribution, derived calculations, and any AI use, as applicable.
4. Explicit permission and documented terms for automated pause/resume and any settlement/reference-price use.
5. Confirmed exact symbols, contract selection, rollover, timestamp units, quote-mode semantics, currency, and units.
6. Verified official calendar sources and product-specific session/break rules.

A vendor listing, trial API key, successful sample response, or public website data does not establish these rights. Record the approval evidence and scope before enabling any live adapter.

## Acceptance tests required before activation

- Correct provider and exact symbol accepted; mismatches rejected.
- Every approved instrument maps only to its reviewed exchange product and timezone.
- Unknown/ambiguous active contract and rollover state rejected.
- Seconds-versus-milliseconds timestamp ambiguity rejected until explicitly configured and tested.
- Delayed, indicative, stale, future-dated, malformed, zero, negative, and non-finite quotes rejected.
- Missing calendar, wrong authority/product/timezone, incomplete breaks, holiday, early close, intraday break, and closed session rejected.
- Nigeria Saturday/Sunday restriction enforced.
- Provider timeout, 429, 5xx, authentication failure, and malformed response fail closed without affecting existing FAO/BNB routes.
- No provider secrets or raw credential-bearing payloads appear in API responses or logs.
- New staking is blocked when unavailable; claims/refunds remain available.
- Integration tests confirm existing agriculture and BNB/APM flows remain unchanged.

## Current status

The current Phase 4 quote/calendar modules are validators only. The read-only `GET /api/futures/catalog` endpoint lists the approved instruments as unavailable and exposes no price. This document defines the adapter contract; it does not implement a provider or calendar adapter. Live integration remains blocked pending documented entitlement, legal rights, exact contract mapping, and official calendar verification.


## Owner-approved eligible-contract selection policy (2026-12-10)

The product owner approved a deterministic server-side selection rule:

- Resolve candidates only from a trusted, reviewed official contract master for the exact exchange product.
- For the market's target exchange trade date, reject candidates whose official last-trading date is unknown, ambiguous, or **on/before** that target date.
- Select the nearest remaining eligible listed contract month according to the official contract master / exchange expiry ordering.
- Persist the exact contract ID/month, exchange/product, official last-trading date, target trade date, source evidence, retrieval timestamp, and mapping/rule version as immutable market metadata.
- If the official contract master or expiry data is missing, stale, conflicting, ambiguous, or yields no eligible contract, block market creation. Never synthesize a month, guess an expiry, or substitute a different contract.
- Selection is performed once at creation. The approved Fixed Contract Month — No Automatic Rollover rule prohibits subsequent silent roll or substitution.

**No numerical expiry buffer has been approved.** The target-date-before-last-trading-date test is only the minimum date eligibility gate; it does not establish adequate operational distance from expiry. Do not invent a buffer. A separately reviewed and owner-approved expiry-buffer decision remains a hard activation gate for live market creation/trading.

This policy does not create or enable a market-creation route, contract resolver, provider adapter, or live trading. Existing catalog-only and fail-closed behavior remains unchanged.



## Settlement-field contract clarification (2026-12-10)

The approved APM reference is the official exchange daily settlement for the exact immutable contract month and target exchange trade date. Provider integration must therefore map a specifically identified settlement field, not merely a last trade, quote, close, nearby contract, or continuous series.

Barchart public API documentation indicates that getQuote includes both last-trade fields and a separate settlement field, while getQuoteEod exposes a separate settlement field described as exchange-determined. getHistory OHLC close is not documented as settlement. These are candidate capabilities only; no production endpoint is selected until Barchart confirms exact contract-month lookup, final/corrected settlement semantics, availability for each product, and written APM rights for public display and prediction-market/on-chain reference use.

The adapter's normalized settlement object must eventually include: exact provider instrument ID and contract month; exchange/product; target trade date; settlement value; currency/unit; explicit final/preliminary/corrected status; exchange publication timestamp; provider retrieval timestamp; source/response version; and mapping/rule version. Missing finality semantics, ambiguous contract mapping, unsupported product, delayed/unknown status, or absent licensing must fail closed. Do not infer finality from a non-null price or a successful HTTP response.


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
