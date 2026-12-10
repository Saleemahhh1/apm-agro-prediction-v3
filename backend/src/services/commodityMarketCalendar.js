import { TRADED_COMMODITY_MARKETS } from "./commodityMarketData.js";

const MARKET_BY_ID = new Map(TRADED_COMMODITY_MARKETS.map(item => [item.id, item]));

// Opaque, process-local trust marker. JSON/client/cache objects cannot acquire
// this identity merely by copying fields such as authority, sourceUrl or
// breaksComplete. It is intentionally not exported. A future reviewed
// exchange adapter must register a snapshot here only after fetching and
// validating the official source payload and its complete product schedule.
const VERIFIED_CALENDAR_SNAPSHOTS = new WeakSet();

function unavailable(reason) {
  return { available: false, marketOpen: false, tradable: false, reason };
}

function timestamp(value) {
  if (typeof value !== "string" ||
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,3})?Z$/.test(value)) {
    return null;
  }
  const parsed = Date.parse(value);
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
 * Fail-closed exchange-session gate.
 *
 * A normalized object is not proof of an official exchange calendar. Until a
 * reviewed server-side CME/ICE adapter fetches, parses, retains and verifies
 * the original official payload, no snapshot is registered in the private
 * WeakSet and this function cannot return tradable=true.
 *
 * Do not export a generic "mark trusted" helper. The eventual adapter must be
 * implemented inside this trust boundary and must validate redirect/final
 * host, source schema, exact product, timezone, sessions, holidays, early
 * closes, all intraday breaks, publication/retrieval times and evidence hash.
 */
export function validateCommodityMarketSession({
  instrumentId,
  calendar,
  now = Date.now(),
  maxCalendarAgeMs = 5 * 60 * 1000
} = {}) {
  if (!MARKET_BY_ID.has(instrumentId)) return unavailable("unsupported_instrument");
  if (!calendar || typeof calendar !== "object") return unavailable("calendar_unavailable");

  // Critical trust boundary: caller-supplied normalized envelopes always fail.
  if (!VERIFIED_CALENDAR_SNAPSHOTS.has(calendar)) {
    return unavailable("calendar_source_unverified");
  }

  // The following checks remain mandatory for any future internally
  // registered snapshot. They are deliberately not a substitute for source
  // authenticity or completeness verification.
  const market = MARKET_BY_ID.get(instrumentId);
  if (calendar.exchange !== market.exchange) return unavailable("exchange_mismatch");
  if (calendar.product !== market.exchangeProduct) return unavailable("product_mismatch");
  if (calendar.timeZone !== market.exchangeTimeZone) return unavailable("exchange_timezone_mismatch");

  const fetchedAt = timestamp(calendar.fetchedAt);
  const sessionOpenAt = timestamp(calendar.sessionOpenAt);
  const sessionCloseAt = timestamp(calendar.sessionCloseAt);
  if (!fetchedAt || !sessionOpenAt || !sessionCloseAt) return unavailable("calendar_timestamp_invalid");
  if (calendar.breaksComplete !== true || !Array.isArray(calendar.breaks)) {
    return unavailable("calendar_breaks_unverified");
  }
  const breaks = calendar.breaks.map(item => ({
    openAt: timestamp(item?.openAt),
    closeAt: timestamp(item?.closeAt)
  }));
  if (breaks.some(item => !item.openAt || !item.closeAt || item.closeAt <= item.openAt ||
      item.openAt < sessionOpenAt || item.closeAt > sessionCloseAt)) {
    return unavailable("calendar_break_invalid");
  }
  breaks.sort((a, b) => a.openAt - b.openAt);
  for (let index = 1; index < breaks.length; index += 1) {
    if (breaks[index].openAt < breaks[index - 1].closeAt) {
      return unavailable("calendar_break_overlap");
    }
  }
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
  if (breaks.some(item => now >= item.openAt && now < item.closeAt)) return unavailable("exchange_session_break");
  if (isNigeriaWeekend(now)) return unavailable("nigeria_weekend_restriction");

  return unavailable("calendar_adapter_not_configured");
}
