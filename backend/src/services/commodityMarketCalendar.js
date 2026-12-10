import { TRADED_COMMODITY_MARKETS } from "./commodityMarketData.js";

const MARKET_BY_ID = new Map(TRADED_COMMODITY_MARKETS.map(item => [item.id, item]));
const AUTHORITY_BY_EXCHANGE = Object.freeze({
  COMEX: { name: "CME Group", host: "cmegroup.com" },
  NYMEX: { name: "CME Group", host: "cmegroup.com" },
  "ICE Futures Europe": { name: "ICE", host: "ice.com" }
});

function unavailable(reason) {
  return { available: false, marketOpen: false, tradable: false, reason };
}

function timestamp(value) {
  const parsed = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function isNigeriaWeekend(epochMs) {
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Lagos",
    weekday: "short"
  }).format(new Date(epochMs));
  return weekday === "Sat" || weekday === "Sun";
}

/**
 * Validate an official, product-specific exchange calendar snapshot.
 * This is intentionally an adapter boundary, not a fabricated trading-hours
 * table. A future CME/ICE adapter must obtain the schedule from the official
 * exchange and map its product-specific sessions into this envelope.
 */
export function validateCommodityMarketSession({
  instrumentId,
  calendar,
  now = Date.now(),
  maxCalendarAgeMs = 5 * 60 * 1000
} = {}) {
  const market = MARKET_BY_ID.get(instrumentId);
  if (!market) return unavailable("unsupported_instrument");
  if (!calendar || typeof calendar !== "object") return unavailable("calendar_unavailable");

  const authority = AUTHORITY_BY_EXCHANGE[market.exchange];
  if (!authority) return unavailable("exchange_authority_unconfigured");
  if (calendar.exchange !== market.exchange) return unavailable("exchange_mismatch");
  if (calendar.product !== market.exchangeProduct) return unavailable("product_mismatch");
  if (calendar.timeZone !== market.exchangeTimeZone) return unavailable("exchange_timezone_mismatch");
  if (calendar.authority !== authority.name) return unavailable("calendar_authority_mismatch");

  let source;
  try { source = new URL(calendar.sourceUrl); } catch { return unavailable("calendar_source_invalid"); }
  const host = source.hostname.toLowerCase();
  if (source.protocol !== "https:" || !(host === authority.host || host.endsWith("." + authority.host))) {
    return unavailable("calendar_source_not_official");
  }

  const fetchedAt = timestamp(calendar.fetchedAt);
  const sessionOpenAt = timestamp(calendar.sessionOpenAt);
  const sessionCloseAt = timestamp(calendar.sessionCloseAt);
  if (!fetchedAt || !sessionOpenAt || !sessionCloseAt) return unavailable("calendar_timestamp_invalid");
  if (!Number.isFinite(now) || !Number.isFinite(maxCalendarAgeMs) || maxCalendarAgeMs <= 0) {
    return unavailable("invalid_validation_clock");
  }
  const calendarAgeMs = now - fetchedAt;
  if (calendarAgeMs < -5_000 || calendarAgeMs > maxCalendarAgeMs) {
    return unavailable("calendar_snapshot_stale_or_future");
  }
  if (sessionCloseAt <= sessionOpenAt) return unavailable("calendar_session_invalid");
  if (calendar.status !== "OPEN") return unavailable("exchange_not_open");
  if (now < sessionOpenAt || now >= sessionCloseAt) return unavailable("outside_exchange_session");
  if (isNigeriaWeekend(now)) return unavailable("nigeria_weekend_restriction");

  return {
    available: true,
    marketOpen: true,
    tradable: true,
    exchange: market.exchange,
    product: market.exchangeProduct,
    timeZone: market.exchangeTimeZone,
    sessionOpenAt: new Date(sessionOpenAt).toISOString(),
    sessionCloseAt: new Date(sessionCloseAt).toISOString(),
    calendarFetchedAt: new Date(fetchedAt).toISOString(),
    calendarAgeMs
  };
}
