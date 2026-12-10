import test from "node:test";
import assert from "node:assert/strict";
import { evaluateCommodityMarketEligibility } from "./commodityMarketEligibility.js";

const now = Date.parse("2026-12-07T15:00:00.000Z");
const calendar = {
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
const quote = {
  provider: "verified-provider",
  symbol: "VERIFIED-GOLD-SYMBOL",
  price: 4200.5,
  timestamp: new Date(now - 10_000).toISOString(),
  mode: "R",
  contractId: "COMEX-GC-2026-12",
  currency: "USD",
  unit: "USD per troy ounce",
  mappingVersion: "gold-contract-map-v1"
};
const evaluate = (overrides = {}) => evaluateCommodityMarketEligibility({
  instrumentId: "gold",
  calendar,
  quote,
  expectedProvider: "verified-provider",
  expectedSymbol: "VERIFIED-GOLD-SYMBOL",
  expectedContractId: "COMEX-GC-2026-12",
  expectedCurrency: "USD",
  expectedUnit: "USD per troy ounce",
  expectedMappingVersion: "gold-contract-map-v1",
  now,
  ...overrides
});

test("blocks an otherwise valid-looking quote until an authenticated official calendar adapter exists", () => {
  const result = evaluate();
  assert.equal(result.available, false);
  assert.equal(result.tradable, false);
  assert.equal(result.reason, "calendar_source_unverified");
});

test("rejects missing calendar and every caller-supplied normalized calendar envelope", () => {
  assert.equal(evaluate({ calendar: null }).reason, "calendar_unavailable");
  for (const candidate of [
    calendar,
    { ...calendar, status: "CLOSED" },
    { ...calendar, breaksComplete: false },
    { ...calendar, sourceUrl: "https://cmegroup.com.attacker.example/" },
    { ...calendar, breaks: [{ openAt: "bad", closeAt: "bad" }] }
  ]) {
    const result = evaluate({ calendar: candidate });
    assert.equal(result.available, false);
    assert.equal(result.tradable, false);
    assert.equal(result.reason, "calendar_source_unverified");
  }
});

test("a caller cannot bypass the official-calendar trust boundary with marketOpen or quote fields", () => {
  const result = evaluate({
    calendar: null,
    marketOpen: true,
    quote: { ...quote, mode: "R", price: 999999 }
  });
  assert.equal(result.available, false);
  assert.equal(result.tradable, false);
  assert.equal(result.reason, "calendar_unavailable");
});

test("unsupported instruments remain unavailable", () => {
  const result = evaluate({ instrumentId: "copper" });
  assert.equal(result.available, false);
  assert.equal(result.tradable, false);
  assert.equal(result.reason, "unsupported_instrument");
});
