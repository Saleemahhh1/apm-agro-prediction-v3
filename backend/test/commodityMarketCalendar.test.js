import test from "node:test";
import assert from "node:assert/strict";
import { validateCommodityMarketSession } from "../src/services/commodityMarketCalendar.js";
import { TRADED_COMMODITY_MARKETS } from "../src/services/commodityMarketData.js";

const now = Date.parse("2026-12-10T15:00:00.000Z"); // Thursday in Nigeria
const base = {
  exchange: "COMEX",
  product: "Gold Futures",
  timeZone: "America/Chicago",
  authority: "CME Group",
  sourceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
  status: "OPEN",
  fetchedAt: new Date(now - 30_000).toISOString(),
  sessionOpenAt: new Date(now - 60 * 60_000).toISOString(),
  sessionCloseAt: new Date(now + 60 * 60_000).toISOString(),
  breaksComplete: true,
  breaks: []
};
const validate = (calendar = base, overrides = {}) => validateCommodityMarketSession({
  instrumentId: "gold", calendar, now, ...overrides
});

test("accepts a fresh official product-specific exchange session", () => {
  const result = validate();
  assert.equal(result.available, true);
  assert.equal(result.marketOpen, true);
  assert.equal(result.tradable, true);
});

test("fails closed when calendar snapshot is missing", () => {
  assert.equal(validate(null).reason, "calendar_unavailable");
});

test("rejects a different exchange or product mapping", () => {
  assert.equal(validate({ ...base, exchange: "NYMEX" }).reason, "exchange_mismatch");
  assert.equal(validate({ ...base, product: "Silver Futures" }).reason, "product_mismatch");
});

test("rejects a mismatched exchange timezone or authority", () => {
  assert.equal(validate({ ...base, timeZone: "UTC" }).reason, "exchange_timezone_mismatch");
  assert.equal(validate({ ...base, authority: "Unknown" }).reason, "calendar_authority_mismatch");
});

test("rejects non-HTTPS, non-official, and lookalike calendar hosts", () => {
  assert.equal(validate({ ...base, sourceUrl: "http://www.cmegroup.com/calendar" }).reason, "calendar_source_not_official");
  assert.equal(validate({ ...base, sourceUrl: "https://example.com/calendar" }).reason, "calendar_source_not_official");
  assert.equal(validate({ ...base, sourceUrl: "https://cmegroup.com.attacker.example/calendar" }).reason, "calendar_source_not_official");
  assert.equal(validate({ ...base, sourceUrl: "https://user@www.cmegroup.com/calendar" }).reason, "calendar_source_not_official");
  assert.equal(validate({ ...base, sourceUrl: "https://www.cmegroup.com:8443/calendar" }).reason, "calendar_source_not_official");
});

test("rejects ambiguous numeric calendar timestamps", () => {
  assert.equal(validate({ ...base, fetchedAt: now - 30_000 }).reason, "calendar_timestamp_invalid");
  assert.equal(validate({ ...base, sessionOpenAt: now - 60 * 60_000 }).reason, "calendar_timestamp_invalid");
  assert.equal(validate({ ...base, sessionCloseAt: now + 60 * 60_000 }).reason, "calendar_timestamp_invalid");
});

test("rejects stale or future calendar snapshots", () => {
  assert.equal(validate({ ...base, fetchedAt: new Date(now - 300_001).toISOString() }).reason, "calendar_snapshot_stale_or_future");
  assert.equal(validate({ ...base, fetchedAt: new Date(now + 5_001).toISOString() }).reason, "calendar_snapshot_stale_or_future");
});

test("rejects invalid or inverted session boundaries", () => {
  assert.equal(validate({ ...base, sessionOpenAt: "bad-date" }).reason, "calendar_timestamp_invalid");
  assert.equal(validate({ ...base, sessionCloseAt: base.sessionOpenAt }).reason, "calendar_session_invalid");
});

test("requires a verified intraday-break schedule and rejects malformed or overlapping breaks", () => {
  const { breaks, ...withoutBreaks } = base;
  assert.equal(validate(withoutBreaks).reason, "calendar_breaks_unverified");
  assert.equal(validate({ ...base, breaksComplete: false }).reason, "calendar_breaks_unverified");
  assert.equal(validate({ ...base, breaks: [{ openAt: "bad", closeAt: base.sessionCloseAt }] }).reason, "calendar_break_invalid");
  assert.equal(validate({ ...base, breaks: [
    { openAt: new Date(now - 10_000).toISOString(), closeAt: new Date(now + 10_000).toISOString() },
    { openAt: new Date(now).toISOString(), closeAt: new Date(now + 20_000).toISOString() }
  ] }).reason, "calendar_break_overlap");
});

test("rejects trading during an official intraday maintenance break", () => {
  const calendar = {
    ...base,
    breaks: [{
      openAt: new Date(now - 10_000).toISOString(),
      closeAt: new Date(now + 10_000).toISOString()
    }]
  };
  assert.equal(validate(calendar).reason, "exchange_session_break");
});

test("rejects closed, holiday, or unknown exchange status", () => {
  assert.equal(validate({ ...base, status: "CLOSED" }).reason, "exchange_not_open");
  assert.equal(validate({ ...base, status: "HOLIDAY" }).reason, "exchange_not_open");
});

test("rejects times outside the official session", () => {
  assert.equal(validate({
    ...base,
    sessionOpenAt: new Date(now + 1_000).toISOString(),
    sessionCloseAt: new Date(now + 60_000).toISOString()
  }).reason, "outside_exchange_session");
  assert.equal(validate({
    ...base,
    sessionCloseAt: new Date(now).toISOString()
  }).reason, "outside_exchange_session");
});

test("rejects unsupported instruments", () => {
  assert.equal(validateCommodityMarketSession({ instrumentId: "copper", calendar: base, now }).reason, "unsupported_instrument");
});

test("rejects Saturday and Sunday Nigeria-local prediction windows", () => {
  for (const weekendDate of [
    "2026-12-12T12:00:00.000Z", // Saturday
    "2026-12-13T12:00:00.000Z"  // Sunday
  ]) {
    const weekend = Date.parse(weekendDate);
    const weekendCalendar = {
      ...base,
      fetchedAt: new Date(weekend - 30_000).toISOString(),
      sessionOpenAt: new Date(weekend - 60_000).toISOString(),
      sessionCloseAt: new Date(weekend + 60_000).toISOString(),
      breaks: []
    };
    assert.equal(validateCommodityMarketSession({
      instrumentId: "gold", calendar: weekendCalendar, now: weekend
    }).reason, "nigeria_weekend_restriction", weekendDate);
  }
});


test("all four approved markets require their exact exchange, product, timezone, and authority mapping", () => {
  const expected = {
    gold: { exchange: "COMEX", product: "Gold Futures", timeZone: "America/Chicago", authority: "CME Group", sourceUrl: "https://www.cmegroup.com/" },
    silver: { exchange: "COMEX", product: "Silver Futures", timeZone: "America/Chicago", authority: "CME Group", sourceUrl: "https://www.cmegroup.com/" },
    brent: { exchange: "ICE Futures Europe", product: "Brent Crude Futures", timeZone: "Europe/London", authority: "ICE", sourceUrl: "https://www.ice.com/" },
    wti: { exchange: "NYMEX", product: "WTI Crude Oil Futures", timeZone: "America/Chicago", authority: "CME Group", sourceUrl: "https://www.cmegroup.com/" }
  };

  assert.deepEqual(TRADED_COMMODITY_MARKETS.map(item => item.id), Object.keys(expected));
  for (const [instrumentId, mapping] of Object.entries(expected)) {
    const calendar = {
      ...mapping,
      status: "OPEN",
      fetchedAt: new Date(now - 30_000).toISOString(),
      sessionOpenAt: new Date(now - 60 * 60_000).toISOString(),
      sessionCloseAt: new Date(now + 60 * 60_000).toISOString(),
      breaksComplete: true,
      breaks: []
    };
    const result = validateCommodityMarketSession({ instrumentId, calendar, now });
    assert.equal(result.available, true, instrumentId);
    assert.equal(result.exchange, mapping.exchange, instrumentId);
    assert.equal(result.timeZone, mapping.timeZone, instrumentId);
  }
});
