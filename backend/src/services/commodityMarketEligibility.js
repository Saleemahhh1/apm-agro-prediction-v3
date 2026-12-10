import { validateCommodityMarketQuote } from "./commodityMarketData.js";
import { validateCommodityMarketSession } from "./commodityMarketCalendar.js";

/**
 * The only supported composition point for Phase 4 market eligibility.
 * Calendar validation runs first; its validated marketOpen value is the
 * only value passed to quote validation. Callers cannot assert marketOpen.
 */
export function evaluateCommodityMarketEligibility({
  instrumentId,
  calendar,
  quote,
  expectedProvider,
  expectedSymbol,
  expectedContractId,
  expectedCurrency,
  expectedUnit,
  expectedMappingVersion,
  now = Date.now(),
  maxQuoteAgeMs = 120_000,
  maxCalendarAgeMs = 5 * 60 * 1000
} = {}) {
  const session = validateCommodityMarketSession({
    instrumentId,
    calendar,
    now,
    maxCalendarAgeMs
  });

  if (!session.available || session.marketOpen !== true) {
    return {
      available: false,
      tradable: false,
      reason: session.reason || "exchange_not_confirmed_open"
    };
  }

  const marketData = validateCommodityMarketQuote({
    instrumentId,
    quote,
    expectedProvider,
    expectedSymbol,
    expectedContractId,
    expectedCurrency,
    expectedUnit,
    expectedMappingVersion,
    marketOpen: session.marketOpen,
    now,
    maxAgeMs: maxQuoteAgeMs
  });

  if (!marketData.available || marketData.tradable !== true) {
    return {
      available: false,
      tradable: false,
      reason: marketData.reason || "quote_unavailable"
    };
  }

  return {
    available: true,
    tradable: true,
    instrument: marketData.instrument,
    exchange: session.exchange,
    session: {
      timeZone: session.timeZone,
      sessionOpenAt: session.sessionOpenAt,
      sessionCloseAt: session.sessionCloseAt,
      calendarFetchedAt: session.calendarFetchedAt
    },
    quote: marketData.quote,
    quoteAgeMs: marketData.ageMs
  };
}
