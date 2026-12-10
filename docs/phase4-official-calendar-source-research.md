# Phase 4 — Official exchange calendar source research

Status: **SOURCE DISCOVERY VERIFIED; NO LIVE CALENDAR PARSER OR TRADING AUTHORIZATION**

Research performed 2026-12-10 for the four scoped futures products.

## Product/source mapping

| APM instrument | Exchange product | Primary official schedule source | Time zone |
|---|---|---|---|
| Gold | COMEX Gold Futures (GC) | CME product specs + CME Globex holiday/trading-hours schedule | America/Chicago |
| Silver | COMEX Silver Futures (SI) | CME product specs + CME Globex holiday/trading-hours schedule | America/Chicago |
| Brent | ICE Futures Europe Brent Crude Futures (physical B / logical BRN) | ICE Brent product specs + IFEU Oil/Utilities/Agricultural trading schedule and notices | Europe/London |
| WTI | NYMEX Light Sweet Crude Oil Futures (CL) | CME/NYMEX product specs + CME Globex holiday/trading-hours schedule | America/Chicago |

## Confirmed official-source behavior

### CME Group — Gold, Silver and NYMEX WTI

The CME Holiday and Trading Hours page is a dynamic schedule covering CME Globex and other platforms. It includes 2026 and 2027 holiday calendars, product group identifiers and holiday notes. The exchange states that schedules are subject to change and holiday trading hours are usually finalized approximately two weeks before the holiday. It explicitly states times are Central Time unless otherwise noted.

The CME product specification pages give product-specific regular trading hours, daily breaks, contract units, currency/price quotation and termination rules:
- Gold: CME Globex Sunday–Friday 6:00 p.m.–5:00 p.m. CT, with a 60-minute break beginning 4:00 p.m. CT; product-specific TAS cutoff differs.
- Silver: CME Globex Sunday–Friday 6:00 p.m.–5:00 p.m. CT, with a 60-minute break beginning 4:00 p.m. CT; TAS cutoff differs.
- NYMEX WTI: CME WTI product documentation confirms Sunday–Friday Globex trading and a daily 45-minute break. Use the current NYMEX CL specification and current CME product schedule, not old generic WTI summaries.

Sources:
- https://www.cmegroup.com/trading-hours
- https://www.cmegroup.com/markets/metals/precious/gold/specs
- https://www.cmegroup.com/markets/metals/precious/silver/specs
- https://www.cmegroup.com/markets/energy/crude-oil/light-sweet-crude.contractSpecs.html

### ICE Futures Europe — Brent

ICE's Holiday Hours page directs users to ICE Futures Europe schedules, temporary DST schedules and notices/circulars. The product schedule is a published PDF that changes over time and includes a year schedule, product holiday status, schedule keys, product-specific settlement periods, and Christmas/New Year appendices. It distinguishes trading day, regular hours, early close, designated settlement period and closed products.

The ICE Brent product page identifies Brent Futures as ICE Futures Europe, physical symbol B and logical symbol BRN; it publishes trading hours and contract specifications. The current official product schedule and notices must be reconciled before each session is accepted.

Important: ICE schedule documents may also contain an **ICE WTI** product. That is not the APM NYMEX WTI/CL instrument. Never use ICE WTI calendar rows for NYMEX CL.

Sources:
- https://www.ice.com/holiday-hours
- https://www.ice.com/products/219/Brent-Crude-Futures
- https://www.ice.com/publicdocs/Trading_Schedule.pdf
- https://www.ice.com/publicdocs/contractregs/20_SECTION_M.pdf

## Why a live calendar adapter is not yet implemented

The public pages/PDFs are authoritative references, but the reviewed materials do not establish one stable, documented machine-readable endpoint and schema for all four products that can safely be parsed without ambiguity. CME's 2026/2027 holiday schedule is dynamically updated by date/product selection; ICE publishes changing product-specific schedule PDFs and notices. The schedule pages themselves warn that schedules can change, and some holiday-specific announcements are published close to the holiday.

A scraper that guesses the dynamic CME response structure or extracts a PDF table without robust layout/version checks could silently omit early closes, product-specific exclusions, DST transitions, designated settlement periods or daily breaks. That would recreate the trust-boundary risk we just closed.

Therefore:
1. Keep the private calendar trust marker inaccessible to callers.
2. Do not register snapshots from a generic normalized object.
3. Do not hard-code a universal session schedule or use the ICE WTI row for NYMEX CL.
4. Implement source-specific parsers only after the exact live page/API/PDF schema and its change behavior are captured in fixtures and adversarial tests.
5. Preserve raw source evidence and recomputable digest only where the relevant exchange/provider license permits it.
6. If a source fetch, parser version, exact product mapping, holiday row, break, or freshness check is uncertain, return unavailable.

## Next implementation gate

The next calendar work item is to identify and capture the exact CME dynamic schedule response(s) for COMEX Gold/Silver and NYMEX CL, and the current ICE Brent PDF/notice version. Build parsers against retained fixtures, with schema fingerprints and tests for missing products, early close, holiday, DST, break, source drift, untrusted redirect and stale publication. Only then can a private server adapter be added to register verified snapshots.

No calendar adapter is live, no snapshot is currently trusted, and no futures market is enabled by this research.
