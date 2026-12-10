import test from "node:test";
import assert from "node:assert/strict";
import { buildApprovedCommodityContext } from "../src/services/aiCommodityContext.js";

test("AI context is derived only from the authenticated profile and trusted adapters", async () => {
  let received;
  const context = await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "NGN" },
    getRegionalPrices: async args => {
      received = args;
      return {
        source: "FAO GIEWS FPMA",
        updatedAt: "2026-11-01",
        commodities: [{
          id: "rice", label: "Rice", status: "available",
          records: [{
            market: "Kano Market", price: 1200, originalPrice: 1200,
            originalCurrency: "NGN", convertedPrice: 1200, displayCurrency: "NGN",
            unit: "kg", date: "2026-11-01", source: "FAO GIEWS FPMA",
            fxRate: 1, fxProvider: "identity"
          }]
        }]
      };
    },
    convertPrices: async data => ({ ...data, fxStatus: "complete" })
  });

  assert.deepEqual(received, { country: "Nigeria", state: "Kano", currencyCode: "NGN" });
  assert.equal(context.status, "available");
  assert.equal(context.scope, "authenticated_user_profile");
  assert.equal(context.commodities[0].records[0].price, 1200);
  assert.equal(context.commodities[0].records[0].source, "FAO GIEWS FPMA");
  assert.equal(context.commodities[0].records[0].observationDate, "2026-11-01");
});

test("AI context does not accept or forward client-supplied prices, source, URLs or profile overrides", async () => {
  let received;
  await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "NGN" },
    getRegionalPrices: async args => {
      received = args;
      return { commodities: [] };
    },
    convertPrices: async data => data
  });

  assert.deepEqual(received, { country: "Nigeria", state: "Kano", currencyCode: "NGN" });
});

test("AI context fails closed for incomplete or invalid authenticated profile", async () => {
  let calls = 0;
  const result = await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "Naira" },
    getRegionalPrices: async () => { calls += 1; return {}; }
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "profile_incomplete");
  assert.equal(calls, 0);
});

test("AI context excludes invalid, non-positive, undated and future observations", async () => {
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const result = await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "NGN" },
    getRegionalPrices: async () => ({
      commodities: [{
        label: "Rice", status: "available",
        records: [
          { price: 0, date: "2026-11-01" },
          { price: 100, date: "" },
          { price: 200, currency: "NGN", date: "2026-11-02", unit: "kg", source: "FAO GIEWS FPMA" },
          { price: 300, date: "2026-11-03", unit: "kg" },
          { price: 400, currency: "NGN", date: futureDate, unit: "kg", source: "FAO GIEWS FPMA" }
        ]
      }]
    }),
    convertPrices: async data => data
  });
  assert.equal(result.status, "available");
  assert.equal(result.commodities[0].records.length, 1);
  assert.equal(result.commodities[0].records[0].price, 200);
});

test("AI context uses the converted price only with its verified display currency", async () => {
  const result = await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "NGN" },
    getRegionalPrices: async () => ({
      commodities: [{
        label: "Rice", records: [{
          price: 2, currency: "USD", originalPrice: 2, originalCurrency: "USD",
          convertedPrice: 3100, displayCurrency: "NGN", date: "2026-11-03",
          source: "FAO GIEWS FPMA", unit: "kg", fxRate: 1550,
          fxDate: "2026-11-03", fxProvider: "ExchangeRate-API"
        }]
      }]
    }),
    convertPrices: async data => data
  });
  const record = result.commodities[0].records[0];
  assert.equal(record.price, 3100);
  assert.equal(record.currency, "NGN");
  assert.equal(record.originalPrice, 2);
  assert.equal(record.originalCurrency, "USD");
  assert.equal(record.fxRate, 1550);
});


test("AI context keeps original currency when converted values lack FX provenance", async () => {
  const result = await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "NGN" },
    getRegionalPrices: async () => ({
      commodities: [{
        label: "Rice", records: [{
          price: 2, currency: "USD", originalPrice: 2, originalCurrency: "USD",
          convertedPrice: 3100, displayCurrency: "NGN", date: "2026-11-03",
          source: "FAO GIEWS FPMA", unit: "kg", fxRate: 1550
        }]
      }]
    }),
    convertPrices: async data => data
  });
  const record = result.commodities[0].records[0];
  assert.equal(record.price, 2);
  assert.equal(record.currency, "USD");
  assert.equal(record.convertedPrice, null);
  assert.equal(record.fxRate, null);
});

test("AI context filters invalid dates before applying the per-commodity record cap", async () => {
  const records = [
    { price: 1, currency: "NGN", date: "not-a-date", source: "FAO" },
    { price: 2, currency: "NGN", date: "2026-02-30", source: "FAO" },
    { price: 3, currency: "NGN", date: "2026-03", source: "FAO" },
    { price: 4, currency: "NGN", date: "2026-11-01", source: "FAO" },
    { price: 5, currency: "NGN", date: "2026-11-02", source: "FAO" },
    { price: 6, currency: "NGN", date: "2026-11-03", source: "FAO" },
    { price: 7, currency: "NGN", date: "2026-11-04", source: "FAO" }
  ];
  const result = await buildApprovedCommodityContext({
    user: { country: "Nigeria", state: "Kano", currencyCode: "NGN" },
    getRegionalPrices: async () => ({ commodities: [{ label: "Rice", records }] }),
    convertPrices: async data => data
  });
  assert.deepEqual(
    result.commodities[0].records.map(record => record.price),
    [4, 5, 6]
  );
});

test("AI context rejects converted values with malformed or future FX timestamps", async () => {
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const result = await buildApprovedCommodityContext({
    user:{country:"Nigeria",state:"Kano",currencyCode:"NGN"},
    getRegionalPrices:async()=>({commodities:[{label:"Rice",records:[{
      price:2,currency:"USD",originalPrice:2,originalCurrency:"USD",
      convertedPrice:3100,displayCurrency:"NGN",date:"2026-11-03",
      source:"FAO GIEWS FPMA",unit:"kg",fxRate:1550,
      fxDate:futureDate,fxProvider:"ExchangeRate-API"
    }]}]}),
    convertPrices:async data=>data
  });
  const record=result.commodities[0].records[0];
  assert.equal(record.price,2);
  assert.equal(record.currency,"USD");
  assert.equal(record.convertedPrice,null);
  assert.equal(record.fxDate,null);
});
