import test from "node:test";
import assert from "node:assert/strict";
import { validateCommodityMarketSession } from "../src/services/commodityMarketCalendar.js";
import { TRADED_COMMODITY_MARKETS } from "../src/services/commodityMarketData.js";

const now = Date.parse("2026-12-10T15:00:00.000Z");
const normalizedLookingCalendar = {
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

test("rejects a caller-supplied normalized calendar even when every claimed field looks valid", () => {
  const result = validateCommodityMarketSession({
    instrumentId: "gold",
    calendar: normalizedLookingCalendar,
    now
  });
  assert.deepEqual(result, {
    available: false,
    marketOpen: false,
    tradable: false,
    reason: "calendar_source_unverified"
  });
});

test("rejects forged authority, official-looking URL and breaksComplete claims", () => {
  for (const calendar of [
    { ...normalizedLookingCalendar, authority: "CME Group" },
    { ...normalizedLookingCalendar, sourceUrl: "https://www.cmegroup.com.attacker.example/calendar" },
    { ...normalizedLookingCalendar, breaksComplete: true, breaks: [] },
    { ...normalizedLookingCalendar, status: "OPEN" }
  ]) {
    const result = validateCommodityMarketSession({ instrumentId: "gold", calendar, now });
    assert.equal(result.tradable, false);
    assert.equal(result.reason, "calendar_source_unverified");
  }
});

test("all four approved futures products remain fail-closed without a reviewed server-side exchange adapter", () => {
  assert.deepEqual(TRADED_COMMODITY_MARKETS.map(item => item.id), [
    "gold", "silver", "brent", "wti"
  ]);
  for (const market of TRADED_COMMODITY_MARKETS) {
    const result = validateCommodityMarketSession({
      instrumentId: market.id,
      calendar: normalizedLookingCalendar,
      now
    });
    assert.equal(result.available, false, market.id);
    assert.equal(result.tradable, false, market.id);
    assert.equal(result.reason, "calendar_source_unverified", market.id);
  }
});

test("rejects missing calendar and unsupported instruments", () => {
  assert.equal(validateCommodityMarketSession({
    instrumentId: "gold", calendar: null, now
  }).reason, "calendar_unavailable");
  assert.equal(validateCommodityMarketSession({
    instrumentId: "copper", calendar: normalizedLookingCalendar, now
  }).reason, "unsupported_instrument");
});
