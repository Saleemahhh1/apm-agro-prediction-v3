import test from "node:test";
import assert from "node:assert/strict";
import {
  TRADED_COMMODITY_MARKETS,
  validateCommodityMarketQuote,
  COMMODITY_MARKET_UNAVAILABLE_MESSAGE
} from "../src/services/commodityMarketData.js";

const now = Date.parse("2026-12-10T12:00:00.000Z");
const valid = (overrides = {}) => ({
  provider: "Barchart",
  symbol: "TEST-GOLD-CONTRACT-SYMBOL",
  price: 4200.5,
  timestamp: new Date(now - 15_000).toISOString(),
  mode: "R",
  contractId: "COMEX-GC-2026-12",
  currency: "USD",
  unit: "USD per troy ounce",
  mappingVersion: "gold-contract-map-v1",
  ...overrides
});
const validate = (quote = valid(), overrides = {}) => validateCommodityMarketQuote({
  instrumentId: "gold",
  quote,
  expectedProvider: "Barchart",
  expectedSymbol: "TEST-GOLD-CONTRACT-SYMBOL",
  expectedContractId: "COMEX-GC-2026-12",
  expectedCurrency: "USD",
  expectedUnit: "USD per troy ounce",
  expectedMappingVersion: "gold-contract-map-v1",
  marketOpen: true,
  now,
  ...overrides
});

test("only the four explicitly scoped traded commodity markets are registered", () => {
  assert.deepEqual(TRADED_COMMODITY_MARKETS.map(item => item.id), ["gold", "silver", "brent", "wti"]);
  assert.equal(TRADED_COMMODITY_MARKETS.find(item => item.id === "brent").exchangeTimeZone, "Europe/London");
});

test("a correctly identified fresh real-time quote is accepted only when exchange is confirmed open", () => {
  const result = validate();
  assert.equal(result.available, true);
  assert.equal(result.tradable, true);
  assert.equal(result.quote.price, 4200.5);
  assert.equal(result.quote.timestamp, new Date(now - 15_000).toISOString());
  assert.equal(result.quote.contractId, "COMEX-GC-2026-12");
  assert.equal(result.quote.currency, "USD");
  assert.equal(result.quote.unit, "USD per troy ounce");
  assert.equal(result.quote.mappingVersion, "gold-contract-map-v1");
});

test("missing provider or contract mapping fails closed", () => {
  assert.equal(validateCommodityMarketQuote({ instrumentId: "gold", quote: valid(), marketOpen: true, now }).reason, "provider_mapping_unverified");
});

test("wrong provider, symbol, exact contract, currency, unit or mapping version is rejected", () => {
  assert.equal(validate(valid({ provider: "OtherFeed" })).reason, "provider_mismatch");
  assert.equal(validate(valid({ symbol: "UNVERIFIED-TEST-SYMBOL" })).reason, "instrument_mismatch");
  assert.equal(validate(valid({ contractId: "COMEX-GC-2027-02" })).reason, "contract_identity_mismatch");
  assert.equal(validate(valid({ currency: "EUR" })).reason, "currency_mismatch");
  assert.equal(validate(valid({ unit: "USD per kilogram" })).reason, "unit_mismatch");
  assert.equal(validate(valid({ mappingVersion: "unreviewed-v2" })).reason, "mapping_version_mismatch");
});

test("missing exact contract metadata or mapping version fails closed", () => {
  for (const field of ["contractId", "currency", "unit", "mappingVersion"]) {
    const quote = valid();
    delete quote[field];
    const result = validate(quote);
    assert.equal(result.available, false);
    assert.equal(result.tradable, false);
    assert.equal(result.reason, field === "contractId" ? "contract_identity_mismatch" :
      field === "currency" ? "currency_mismatch" : field === "unit" ? "unit_mismatch" : "mapping_version_mismatch");
  }
  assert.equal(validate(valid(), { expectedMappingVersion: undefined }).reason, "provider_mapping_unverified");
});

test("delayed and end-of-day quotes are never tradable", () => {
  assert.equal(validate(valid({ mode: "I" })).reason, "quote_not_confirmed_real_time");
  assert.equal(validate(valid({ mode: "D" })).reason, "quote_not_confirmed_real_time");
});

test("zero, negative, malformed and non-finite prices are rejected", () => {
  for (const price of [0, -1, "not-a-price", Infinity, NaN, true, false, null, {}, ""]) {
    assert.equal(validate(valid({ price })).reason, "invalid_price");
  }
});

test("missing, malformed, stale and materially future timestamps are rejected", () => {
  assert.equal(validate(valid({ timestamp: null })).reason, "invalid_timestamp");
  assert.equal(validate(valid({ timestamp: "not-a-date" })).reason, "invalid_timestamp");
  assert.equal(validate(valid({ timestamp: now - 15_000 })).reason, "invalid_timestamp");
  assert.equal(validate(valid({ timestamp: Math.floor((now - 15_000) / 1000) })).reason, "invalid_timestamp");
  assert.equal(validate(valid({ timestamp: "2026-12-10T11:59:45-05:00" })).reason, "invalid_timestamp");
  assert.equal(validate(valid({ timestamp: new Date(now - 120_001).toISOString() })).reason, "stale_quote");
  assert.equal(validate(valid({ timestamp: new Date(now + 5_001).toISOString() })).reason, "timestamp_in_future");
});

test("invalid future-skew configuration fails closed", () => {
  assert.equal(validate(valid(), { maxFutureSkewMs: NaN }).reason, "invalid_validation_clock");
  assert.equal(validate(valid(), { maxFutureSkewMs: -1 }).reason, "invalid_validation_clock");
});

test("market closure or unknown calendar status fails closed", () => {
  assert.equal(validate(valid(), { marketOpen: false }).reason, "exchange_not_confirmed_open");
  assert.equal(validate(valid(), { marketOpen: undefined }).reason, "exchange_not_confirmed_open");
});

test("unknown instruments are rejected", () => {
  assert.equal(validateCommodityMarketQuote({
    instrumentId: "copper", quote: valid(), expectedProvider: "Barchart",
    expectedSymbol: "UNVERIFIED-TEST-SYMBOL", marketOpen: true, now
  }).reason, "unsupported_instrument");
});

test("unavailable UI copy explicitly disables predictions without suggesting fallback prices", () => {
  assert.equal(COMMODITY_MARKET_UNAVAILABLE_MESSAGE.title, "Predictions Temporarily Unavailable");
  assert.match(COMMODITY_MARKET_UNAVAILABLE_MESSAGE.message, /temporarily disabled/);
});
