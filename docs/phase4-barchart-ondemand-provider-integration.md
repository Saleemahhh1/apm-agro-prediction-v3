# Phase 4 — Barchart OnDemand provider integration boundary

Status: **CODE-LEVEL ADAPTER IMPLEMENTED; LIVE PROVIDER NOT CONFIGURED OR VERIFIED**

This change adds a server-side, request-on-demand Barchart OnDemand quote adapter. It does not activate futures, enable the catalog, create markets, or change the ordinary APM product.

## Official API facts reviewed

- Barchart `getQuote` supports futures symbols and returns `mode` values for real-time (`R`), delayed (`I`) and end-of-day (`D`). It documents `lastPrice`, `tradeTimestamp`, `tradeDate`, `unitCode`, `month`, `year`, `expirationDate` and `lastTradingDay`. The adapter requests and checks the exact configured contract month/year, expiration date, last trading day and provider unit code in addition to the exact symbol, price, timestamp and trade date; it rejects any mode other than `R`.
- Barchart `getQuoteEod` documents a `settlement` field, described as the price determined by the exchange. That is a distinct endpoint and must be separately tested against the exact contract, exchange trade date, finality and the account's permissions before it can be used for APM resolution.
- Barchart's FAQ says `getFuturesByExchange` intraday data may be delayed up to 20 minutes due to caching. It is discovery only, not an execution/tradability source.
- Barchart's Master Terms state that the license is limited to the Order Form and restrict redistribution/raw data resale absent express written consent. The exact APM public-display, prediction/event-market, automated eligibility, storage and settlement rights must be confirmed in the executed Order Form and, where needed, in writing with Barchart and relevant exchanges/data providers.

Official references:
- https://www.barchart.com/ondemand/api/getQuote
- https://www.barchart.com/ondemand/api/getQuoteEod
- https://www.barchart.com/ondemand/api/getFuturesByExchange
- https://www.barchart.com/ondemand/faq
- https://www.barchart.com/legal/media/pdfs/Barchart-Master-Terms-of-Service.pdf

## Adapter behavior

Implementation:
- `backend/src/services/barchartOnDemandProvider.js`
- `backend/src/services/barchartOnDemandProvider.test.js`

Controls:
1. API key is read only from server environment variable `BARCHART_ONDEMAND_API_KEY`; it is never sent to the browser.
2. Exact per-instrument contract mappings are read from `BARCHART_FUTURES_CONTRACTS_JSON`. Each mapping must specify instrument ID, exact provider symbol, immutable APM contract ID, mapping version, exchange/product, currency/unit, exact provider contract month/year, expiration date, last trading day and provider `unitCode`. Optional exact provider instrument name can be pinned.
3. No root-symbol, active-contract (`*0`), nearby (`*1`) or continuous-contract inference is performed.
4. Requests are POSTed to the fixed HTTPS Barchart endpoint, with redirects rejected so credentials are not forwarded.
5. A single exact-symbol result is required. Duplicates, missing symbols, mismatched names or contract month/year/expiration/LTD/unit code, malformed dates/timestamps, non-positive prices, HTTP/API errors and timeouts fail closed.
6. Only provider mode `R` is returned as a quote. Delayed/EOD data never becomes a real-time quote.
7. The adapter returns `tradable: false`. A successful provider response alone cannot bypass the independent official-calendar and quote eligibility checks.
8. No quote is persisted by this adapter. Data retention, display and derived-use rights are not assumed.

## Required Render configuration — not yet supplied

Do not invent these values. Configure only after the Barchart subscription and rights are confirmed.

- `BARCHART_ONDEMAND_API_KEY`: private secret.
- `BARCHART_FUTURES_CONTRACTS_JSON`: reviewed exact-contract mapping JSON for each supported instrument. No example active symbols are provided here because the exact contract symbols and current month mappings have not been confirmed against the user's account and official exchange contract master.

Do not place the API key in Vercel frontend variables, source code, commits, logs, client responses or screenshots.

## Outstanding live-integration gates

- User has not supplied a Barchart API key/account entitlement or executed Order Form.
- Public display and use in an agriculture/futures prediction market are not yet confirmed as licensed.
- Exact provider symbols for COMEX Gold/Silver, ICE Brent and NYMEX WTI are not verified for the selected frozen contract months.
- Provider contract master and official exchange expiry/LTD evidence must be reconciled; Barchart discovery data alone is not authoritative for APM's binding policy.
- The official calendar adapter is intentionally not configured; all calendar envelopes supplied by callers fail closed.
- Settlement endpoint, exact exchange trade-date matching, publication finality/correction behavior and evidence retention are not integrated.
- No provider route, futures market creation, worker, signer, resolver or production deployment is activated.

## Activation rule

The adapter is a tested code foundation only. Keep all futures predictions and staking unavailable until licensing, API entitlement, exact contract mappings, official calendar authenticity/completeness, settlement/finality, immutable registry and operational controls are independently verified. Never substitute a delayed quote, last trade, spot price, generic close, another contract month or an estimate for official settlement.
