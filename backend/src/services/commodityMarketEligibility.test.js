import test from "node:test";
import assert from "node:assert/strict";
import { evaluateCommodityMarketEligibility } from "./commodityMarketEligibility.js";

const now = Date.parse("2026-12-07T15:00:00.000Z"); // Monday in Africa/Lagos.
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
  currency: "USD",
  contract: "provider-confirmed-contract"
};
const evaluate = (overrides = {}) => evaluateCommodityMarketEligibility({
  instrumentId: "gold",
  calendar,
  quote,
  expectedProvider: "verified-provider",
  expectedSymbol: "VERIFIED-GOLD-SYMBOL",
  now,
  ...overrides
});

test("allows eligibility only when both official session and quote validators pass", () => {
  const result = evaluate();
  assert.equal(result.available, true);
  assert.equal(result.tradable, true);
  assert.equal(result.quote.price, 4200.5);
  assert.equal(result.exchange, "COMEX");
});

test("fails closed when calendar is missing, closed, stale, or in a break", () => {
  assert.equal(evaluate({ calendar: null }).reason, "calendar_unavailable");
  assert.equal(evaluate({ calendar: { ...calendar, breaksComplete: false } }).reason, "calendar_breaks_unverified");
  const { breaksComplete, ...incompleteCalendar } = calendar;
  assert.equal(evaluate({ calendar: incompleteCalendar }).reason, "calendar_breaks_unverified");
  assert.equal(evaluate({ calendar: { ...calendar, status: "CLOSED" } }).reason, "exchange_not_open");
  assert.equal(evaluate({ calendar: {
    ...calendar,
    breaks: [{ openAt: new Date(now - 5_000).toISOString(), closeAt: new Date(now + 5_000).toISOString() }]
  } }).reason, "exchange_session_break");
  assert.equal(evaluate({ calendar: { ...calendar, fetchedAt: new Date(now - 10 * 60_000).toISOString() } }).reason,
    "calendar_snapshot_stale_or_future");
});

test("fails closed when quote is missing, delayed, stale, or mismatched", () => {
  assert.equal(evaluate({ quote: null }).reason, "quote_unavailable");
  assert.equal(evaluate({ quote: { ...quote, mode: "D" } }).reason, "quote_not_confirmed_real_time");
  assert.equal(evaluate({ quote: { ...quote, timestamp: new Date(now - 180_000).toISOString() } }).reason, "stale_quote");
  assert.equal(evaluate({ quote: { ...quote, symbol: "UNVERIFIED" } }).reason, "instrument_mismatch");
});

test("does not allow callers to bypass calendar validation with a marketOpen flag", () => {
  const result = evaluate({ calendar: null, marketOpen: true });
  assert.equal(result.available, false);
  assert.equal(result.tradable, false);
  assert.equal(result.reason, "calendar_unavailable");
});
