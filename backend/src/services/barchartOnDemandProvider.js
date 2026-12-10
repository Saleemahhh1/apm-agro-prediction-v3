const API_URL = "https://ondemand.websol.barchart.com/getQuote.json";
const ALLOWED_INSTRUMENTS = new Set(["gold", "silver", "brent", "wti"]);
const REAL_TIME_MODE = "R";

function unavailable(reason) {
  return { available: false, tradable: false, reason };
}

function parseProviderTimestamp(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return null;
  }
  const epoch = Date.parse(value);
  return Number.isFinite(epoch) && epoch > 0 ? new Date(epoch).toISOString() : null;
}

function validateMapping(instrumentId, mapping) {
  if (!ALLOWED_INSTRUMENTS.has(instrumentId) || !mapping || typeof mapping !== "object") return false;
  return mapping.instrumentId === instrumentId &&
    typeof mapping.symbol === "string" && /^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(mapping.symbol) &&
    typeof mapping.contractId === "string" && mapping.contractId.trim().length > 0 &&
    typeof mapping.currency === "string" && /^[A-Z]{3}$/.test(mapping.currency) &&
    typeof mapping.unit === "string" && mapping.unit.trim().length > 0 &&
    typeof mapping.mappingVersion === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(mapping.mappingVersion) &&
    typeof mapping.expectedMonth === "string" && /^[A-Za-z0-9]{1,12}$/.test(mapping.expectedMonth) &&
    typeof mapping.expectedYear === "string" && /^\\d{4}$/.test(mapping.expectedYear) &&
    typeof mapping.expectedExpirationDate === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(mapping.expectedExpirationDate) &&
    typeof mapping.expectedLastTradingDay === "string" && mapping.expectedLastTradingDay.trim().length > 0 &&
    typeof mapping.providerUnitCode === "string" && mapping.providerUnitCode.trim().length > 0 &&
    typeof mapping.exchange === "string" && mapping.exchange.trim().length > 0 &&
    typeof mapping.exchangeProduct === "string" && mapping.exchangeProduct.trim().length > 0 &&
    (mapping.expectedName === undefined || (typeof mapping.expectedName === "string" && mapping.expectedName.trim().length > 0));
}

/**
 * Server-side, request-on-demand Barchart OnDemand quote adapter.
 *
 * Symbols are explicit, reviewed exact-contract mappings. It deliberately
 * does not infer active contracts from roots or call getFuturesByExchange
 * (whose cached discovery data is not a tradability source).
 * Returned quotes are ephemeral; this adapter does not persist/redistribute
 * data or claim that the subscription permits public display.
 */
export function createBarchartOnDemandProvider({
  apiKey,
  mappings = {},
  fetchImpl = globalThis.fetch,
  timeoutMs = 8_000
} = {}) {
  const configured = typeof apiKey === "string" && apiKey.trim().length > 0;
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");

  return Object.freeze({
    provider: "barchart-ondemand",
    async getQuote(instrumentId, { signal } = {}) {
      if (!configured) return unavailable("provider_not_configured");
      const mapping = mappings[instrumentId];
      if (!validateMapping(instrumentId, mapping)) return unavailable("provider_contract_mapping_unverified");
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30_000) {
        return unavailable("provider_timeout_configuration_invalid");
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      const abortFromCaller = () => controller.abort(signal?.reason);
      if (signal) {
        if (signal.aborted) controller.abort(signal.reason);
        else signal.addEventListener("abort", abortFromCaller, { once: true });
      }

      try {
        const body = new URLSearchParams({
          apikey: apiKey,
          symbols: mapping.symbol,
          fields: "mode,lastPrice,tradeTimestamp,serverTimestamp,tradeDate,unitCode,month,year,expirationDate,lastTradingDay"
        });
        const response = await fetchImpl(API_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: body.toString(),
          signal: controller.signal,
          redirect: "error"
        });
        if (!response?.ok) return unavailable("provider_http_error");
        const payload = await response.json();
        if (!payload || payload.status?.code !== 200 || !Array.isArray(payload.results)) {
          return unavailable("provider_response_invalid");
        }
        const matches = payload.results.filter(item => item?.symbol === mapping.symbol);
        if (matches.length !== 1) return unavailable(matches.length ? "provider_symbol_ambiguous" : "provider_symbol_missing");
        const item = matches[0];
        const mode = String(item.mode || "").trim().toUpperCase();
        if (mode !== REAL_TIME_MODE) return unavailable("quote_not_confirmed_real_time");
        const price = typeof item.lastPrice === "number" ? item.lastPrice :
          (typeof item.lastPrice === "string" && item.lastPrice.trim() ? Number(item.lastPrice) : NaN);
        if (!Number.isFinite(price) || price <= 0) return unavailable("invalid_price");
        const timestamp = parseProviderTimestamp(item.tradeTimestamp);
        if (!timestamp) return unavailable("provider_trade_timestamp_invalid");
        if (mapping.expectedName && item.name !== mapping.expectedName) {
          return unavailable("provider_contract_name_mismatch");
        }
        if (item.month !== mapping.expectedMonth || String(item.year ?? "") !== mapping.expectedYear ||
            item.expirationDate !== mapping.expectedExpirationDate ||
            item.lastTradingDay !== mapping.expectedLastTradingDay ||
            String(item.unitCode ?? "") !== mapping.providerUnitCode) {
          return unavailable("provider_contract_metadata_mismatch");
        }
        if (typeof item.tradeDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.tradeDate)) {
          return unavailable("provider_trade_date_invalid");
        }

        return {
          available: true,
          tradable: false,
          quote: {
            provider: "barchart-ondemand",
            instrumentId,
            symbol: item.symbol,
            contractId: mapping.contractId,
            mappingVersion: mapping.mappingVersion,
            exchange: mapping.exchange,
            exchangeProduct: mapping.exchangeProduct,
            price,
            currency: mapping.currency,
            unit: mapping.unit,
            timestamp,
            tradeDate: item.tradeDate,
            mode,
            source: "Barchart OnDemand getQuote",
            receivedAt: new Date().toISOString()
          },
          note: "Quote is on-demand and real-time-mode only; exchange calendar and APM eligibility gates must independently pass."
        };
      } catch (error) {
        if (error?.name === "AbortError") return unavailable("provider_request_timeout_or_aborted");
        return unavailable("provider_request_failed");
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener?.("abort", abortFromCaller);
      }
    }
  });
}


/**
 * Production configuration loader. Contract mappings are deliberately
 * supplied as reviewed JSON in BARCHART_FUTURES_CONTRACTS_JSON; no root or
 * continuous-contract symbol is guessed by this application.
 */
export function createBarchartOnDemandProviderFromEnv({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 8_000
} = {}) {
  let mappings = {};
  const rawMappings = env.BARCHART_FUTURES_CONTRACTS_JSON;
  if (typeof rawMappings === "string" && rawMappings.trim()) {
    try {
      const parsed = JSON.parse(rawMappings);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return createBarchartOnDemandProvider({ apiKey: null, fetchImpl, timeoutMs });
      }
      mappings = parsed;
    } catch {
      return createBarchartOnDemandProvider({ apiKey: null, fetchImpl, timeoutMs });
    }
  }
  return createBarchartOnDemandProvider({
    apiKey: env.BARCHART_ONDEMAND_API_KEY,
    mappings,
    fetchImpl,
    timeoutMs
  });
}
