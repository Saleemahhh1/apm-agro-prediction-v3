import test from "node:test";
import assert from "node:assert/strict";
import { createBarchartOnDemandProvider, createBarchartOnDemandProviderFromEnv } from "./barchartOnDemandProvider.js";

const mapping = {
  instrumentId: "gold",
  symbol: "GCZ26",
  contractId: "COMEX-GC-2026-12",
  exchange: "COMEX",
  exchangeProduct: "Gold Futures",
  currency: "USD",
  unit: "USD per troy ounce",
  mappingVersion: "gold-contract-map-v1",
  expectedMonth: "12",
  expectedYear: "2026",
  expectedExpirationDate: "2026-12-29",
  expectedLastTradingDay: "2026-12-29",
  providerUnitCode: "1",
  expectedName: "Gold Dec 26"
};
const goodPayload = {
  status: { code: 200 },
  results: [{
    symbol: "GCZ26",
    name: "Gold Dec 26",
    mode: "R",
    lastPrice: 4200.5,
    tradeTimestamp: "2026-12-10T09:59:58-06:00",
    serverTimestamp: "2026-12-10T10:00:00-06:00",
    tradeDate: "2026-12-10",
    month: "12",
    year: "2026",
    expirationDate: "2026-12-29",
    lastTradingDay: "2026-12-29",
    unitCode: "1"
  }]
};
const response = payload => ({ ok: true, json: async () => payload });

test("fails closed when API key or exact contract mapping is missing", async () => {
  assert.equal((await createBarchartOnDemandProvider({ mappings: { gold: mapping } }).getQuote("gold")).reason,
    "provider_not_configured");
  assert.equal((await createBarchartOnDemandProvider({ apiKey: "secret" }).getQuote("gold")).reason,
    "provider_contract_mapping_unverified");
});

test("requests a single explicitly mapped contract via server-side POST and normalizes trade timestamp", async () => {
  let request;
  const provider = createBarchartOnDemandProvider({
    apiKey: "test-secret",
    mappings: { gold: mapping },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return response(goodPayload);
    }
  });
  const result = await provider.getQuote("gold");
  assert.equal(result.available, true);
  assert.equal(result.tradable, false);
  assert.equal(result.quote.symbol, "GCZ26");
  assert.equal(result.quote.contractId, "COMEX-GC-2026-12");
  assert.equal(result.quote.mappingVersion, "gold-contract-map-v1");
  assert.equal(result.quote.currency, "USD");
  assert.equal(result.quote.unit, "USD per troy ounce");
  assert.equal(result.quote.price, 4200.5);
  assert.match(new URLSearchParams(request.options.body).get("fields"), /month/);
  assert.match(new URLSearchParams(request.options.body).get("fields"), /lastTradingDay/);
  assert.equal(result.quote.timestamp, "2026-12-10T15:59:58.000Z");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.redirect, "error");
  assert.equal(new URLSearchParams(request.options.body).get("symbols"), "GCZ26");
  assert.equal(new URLSearchParams(request.options.body).get("apikey"), "test-secret");
  assert.equal(request.url, "https://ondemand.websol.barchart.com/getQuote.json");
});

test("rejects delayed, end-of-day and unknown quote modes", async () => {
  for (const mode of ["I", "D", "unknown"]) {
    const provider = createBarchartOnDemandProvider({
      apiKey: "secret", mappings: { gold: mapping },
      fetchImpl: async () => response({ ...goodPayload, results: [{ ...goodPayload.results[0], mode }] })
    });
    assert.equal((await provider.getQuote("gold")).reason, "quote_not_confirmed_real_time");
  }
});

test("rejects symbol mismatch, duplicates, contract-name mismatch and malformed timestamp", async () => {
  const cases = [
    [{ ...goodPayload, results: [{ ...goodPayload.results[0], symbol: "GC*0" }] }, "provider_symbol_missing"],
    [{ ...goodPayload, results: [goodPayload.results[0], goodPayload.results[0]] }, "provider_symbol_ambiguous"],
    [{ ...goodPayload, results: [{ ...goodPayload.results[0], name: "Gold Feb 27" }] }, "provider_contract_name_mismatch"],
    [{ ...goodPayload, results: [{ ...goodPayload.results[0], tradeTimestamp: "2026-12-10 09:59:58" }] }, "provider_trade_timestamp_invalid"]
  ];
  for (const [payload, expected] of cases) {
    const provider = createBarchartOnDemandProvider({
      apiKey: "secret", mappings: { gold: mapping }, fetchImpl: async () => response(payload)
    });
    assert.equal((await provider.getQuote("gold")).reason, expected);
  }
});

test("rejects invalid price, missing trade date, HTTP and provider response errors", async () => {
  const variants = [
    [{ ...goodPayload, results: [{ ...goodPayload.results[0], lastPrice: 0 }] }, "invalid_price"],
    [{ ...goodPayload, results: [{ ...goodPayload.results[0], tradeDate: null }] }, "provider_trade_date_invalid"],
    [{ status: { code: 401 }, results: [] }, "provider_response_invalid"]
  ];
  for (const [payload, expected] of variants) {
    const provider = createBarchartOnDemandProvider({
      apiKey: "secret", mappings: { gold: mapping }, fetchImpl: async () => response(payload)
    });
    assert.equal((await provider.getQuote("gold")).reason, expected);
  }
  const httpProvider = createBarchartOnDemandProvider({
    apiKey: "secret", mappings: { gold: mapping }, fetchImpl: async () => ({ ok: false })
  });
  assert.equal((await httpProvider.getQuote("gold")).reason, "provider_http_error");
});

test("rejects provider futures metadata that does not match the reviewed contract month, expiry, LTD or unit code", async () => {
  const mutations = [
    { month: "02" },
    { year: "2027" },
    { expirationDate: "2027-02-26" },
    { lastTradingDay: "2026-12-28" },
    { unitCode: "2" }
  ];
  for (const mutation of mutations) {
    const provider = createBarchartOnDemandProvider({
      apiKey: "secret", mappings: { gold: mapping },
      fetchImpl: async () => response({ ...goodPayload, results: [{ ...goodPayload.results[0], ...mutation }] })
    });
    assert.equal((await provider.getQuote("gold")).reason, "provider_contract_metadata_mismatch");
  }
});

test("requires an explicit reviewed mapping version", async () => {
  const { mappingVersion, ...unversionedMapping } = mapping;
  const provider = createBarchartOnDemandProvider({
    apiKey: "secret", mappings: { gold: unversionedMapping },
    fetchImpl: async () => { throw new Error("must not make request"); }
  });
  assert.equal((await provider.getQuote("gold")).reason, "provider_contract_mapping_unverified");
});

test("does not infer active symbols and rejects malformed contract mapping", async () => {
  const provider = createBarchartOnDemandProvider({
    apiKey: "secret",
    mappings: { gold: { ...mapping, symbol: "GC*0" } },
    fetchImpl: async () => { throw new Error("must not make request"); }
  });
  assert.equal((await provider.getQuote("gold")).reason, "provider_contract_mapping_unverified");
});

test("does not expose provider exceptions or credentials in returned errors", async () => {
  const provider = createBarchartOnDemandProvider({
    apiKey: "top-secret",
    mappings: { gold: mapping },
    fetchImpl: async () => { throw new Error("request failed for top-secret"); }
  });
  const result = await provider.getQuote("gold");
  assert.deepEqual(result, { available: false, tradable: false, reason: "provider_request_failed" });
  assert.equal(JSON.stringify(result).includes("top-secret"), false);
});


test("loads server-only environment credentials and exact mappings; malformed JSON fails closed", async () => {
  let calls = 0;
  const malformed = createBarchartOnDemandProviderFromEnv({
    env: {
      BARCHART_ONDEMAND_API_KEY: "secret",
      BARCHART_FUTURES_CONTRACTS_JSON: "{broken"
    },
    fetchImpl: async () => { calls += 1; return response(goodPayload); }
  });
  assert.equal((await malformed.getQuote("gold")).reason, "provider_not_configured");
  assert.equal(calls, 0);

  const configured = createBarchartOnDemandProviderFromEnv({
    env: {
      BARCHART_ONDEMAND_API_KEY: "secret",
      BARCHART_FUTURES_CONTRACTS_JSON: JSON.stringify({ gold: mapping })
    },
    fetchImpl: async () => { calls += 1; return response(goodPayload); }
  });
  const result = await configured.getQuote("gold");
  assert.equal(result.available, true);
  assert.equal(result.tradable, false);
  assert.equal(calls, 1);
});
