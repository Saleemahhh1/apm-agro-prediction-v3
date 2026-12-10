// Separate, fail-closed domain layer for tradable non-agricultural commodity markets.
// This module deliberately does not call providers or alter the FAO price services.
// Exchange calendars and provider-specific symbol mappings must be supplied by
// separately verified adapters before a market can become tradable.

export const TRADED_COMMODITY_MARKETS = Object.freeze([
  Object.freeze({
    id: "gold",
    label: "Gold",
    instrument: "GC (COMEX Gold Futures root; active contract unverified)",
    exchangeProduct: "Gold Futures",
    exchange: "COMEX",
    exchangeTimeZone: "America/Chicago"
  }),
  Object.freeze({
    id: "silver",
    label: "Silver",
    instrument: "SI (COMEX Silver Futures root; active contract unverified)",
    exchangeProduct: "Silver Futures",
    exchange: "COMEX",
    exchangeTimeZone: "America/Chicago"
  }),
  Object.freeze({
    id: "brent",
    label: "Brent Crude Oil",
    instrument: "BRN (ICE Brent Futures logical root; active contract unverified)",
    exchangeProduct: "Brent Crude Futures",
    exchange: "ICE Futures Europe",
    exchangeTimeZone: "Europe/London"
  }),
  Object.freeze({
    id: "wti",
    label: "WTI Crude Oil",
    instrument: "CL (NYMEX WTI Futures root; active contract unverified)",
    exchangeProduct: "WTI Crude Oil Futures",
    exchange: "NYMEX",
    exchangeTimeZone: "America/Chicago"
  })
]);

const MARKET_BY_ID = new Map(TRADED_COMMODITY_MARKETS.map(item => [item.id, item]));
const REAL_TIME_MODES = new Set(["R", "REAL_TIME", "REAL-TIME"]);

function unavailable(reason) {
  return { available: false, tradable: false, reason };
}

/**
 * Validate a provider-neutral quote envelope.
 *
 * Required quote fields:
 * provider, symbol, price, timestamp, mode
 *
 * expectedSymbol must come from a provider mapping verified against the
 * exchange's exact contract specification. marketOpen must come from a
 * separately validated exchange-calendar adapter. Missing either fails closed.
 */
export function validateCommodityMarketQuote({
  instrumentId,
  quote,
  expectedProvider,
  expectedSymbol,
  expectedContractId,
  expectedCurrency,
  expectedUnit,
  expectedMappingVersion,
  marketOpen,
  now = Date.now(),
  maxAgeMs = 120_000,
  maxFutureSkewMs = 5_000
} = {}) {
  if (!MARKET_BY_ID.has(instrumentId)) return unavailable("unsupported_instrument");
  if (!quote || typeof quote !== "object") return unavailable("quote_unavailable");
  if (!expectedProvider || !expectedSymbol || !expectedContractId ||
      typeof expectedCurrency !== "string" || !/^[A-Z]{3}$/.test(expectedCurrency) ||
      typeof expectedUnit !== "string" || !expectedUnit.trim() ||
      typeof expectedMappingVersion !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(expectedMappingVersion)) {
    return unavailable("provider_mapping_unverified");
  }
  if (quote.provider !== expectedProvider) return unavailable("provider_mismatch");
  if (typeof quote.symbol !== "string" || quote.symbol !== expectedSymbol) {
    return unavailable("instrument_mismatch");
  }
  if (quote.contractId !== expectedContractId) return unavailable("contract_identity_mismatch");
  if (quote.currency !== expectedCurrency) return unavailable("currency_mismatch");
  if (quote.unit !== expectedUnit) return unavailable("unit_mismatch");
  if (quote.mappingVersion !== expectedMappingVersion) return unavailable("mapping_version_mismatch");
  if (!REAL_TIME_MODES.has(String(quote.mode || "").trim().toUpperCase())) {
    return unavailable("quote_not_confirmed_real_time");
  }

  if (typeof quote.price !== "number" && typeof quote.price !== "string") {
    return unavailable("invalid_price");
  }
  if (typeof quote.price === "string" && !quote.price.trim()) return unavailable("invalid_price");
  const price = Number(quote.price);
  if (!Number.isFinite(price) || price <= 0) return unavailable("invalid_price");

  // Adapters must normalize provider timestamps to ISO-8601 UTC only
  // after the provider's source timestamp and timezone semantics are verified.
  const isUtcIsoTimestamp = typeof quote.timestamp === "string" &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,3})?Z$/.test(quote.timestamp);
  const timestamp = isUtcIsoTimestamp ? Date.parse(quote.timestamp) : NaN;
  if (!Number.isFinite(timestamp) || timestamp <= 0) return unavailable("invalid_timestamp");
  if (!Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0 ||
      !Number.isFinite(maxFutureSkewMs) || maxFutureSkewMs < 0) {
    return unavailable("invalid_validation_clock");
  }
  const ageMs = now - timestamp;
  if (ageMs < -maxFutureSkewMs) return unavailable("timestamp_in_future");
  if (ageMs > maxAgeMs) return unavailable("stale_quote");

  if (marketOpen !== true) return unavailable("exchange_not_confirmed_open");

  return {
    available: true,
    tradable: true,
    instrument: MARKET_BY_ID.get(instrumentId),
    quote: {
      provider: quote.provider,
      symbol: quote.symbol,
      price,
      contractId: quote.contractId,
      currency: quote.currency,
      unit: quote.unit,
      mappingVersion: quote.mappingVersion,
      timestamp: new Date(timestamp).toISOString(),
      mode: String(quote.mode).trim().toUpperCase()
    },
    ageMs
  };
}

/** Public-safe unavailable copy; never imply a cached/stale quote is tradable. */
export const COMMODITY_MARKET_UNAVAILABLE_MESSAGE = Object.freeze({
  title: "Predictions Temporarily Unavailable",
  message: "We cannot verify a reliable market price at this time. Predictions for this market are temporarily disabled. Please check again later."
});
