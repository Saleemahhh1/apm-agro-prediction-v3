import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import marketRoutes from "../src/routes/market.js";

async function withMarketServer(run) {
  const app = express();
  app.use("/api/market", marketRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/api/market/quotes";
  try {
    await run(url);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test("market quotes use CoinGecko and return BNB while APM is not listed", async () => {
  const previousId = process.env.COINGECKO_APM_ID;
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  delete process.env.COINGECKO_APM_ID;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("http://127.0.0.1:")) return originalFetch(url, options);
    upstreamCalls += 1;
    assert.match(String(url), /api\.coingecko\.com\/api\/v3\/coins\/markets/);
    assert.match(String(url), /ids=binancecoin/);
    assert.equal(options.headers.Accept, "application/json");
    return {
      ok: true,
      json: async () => [{ id: "binancecoin", current_price: 612.34, price_change_percentage_24h: 1.25 }]
    };
  };
  try {
    await withMarketServer(async url => {
      const first = await originalFetch(url);
      assert.equal(first.status, 200);
      const body = await first.json();
      assert.equal(body.source, "CoinGecko");
      assert.equal(body.data.BNB.price, 612.34);
      assert.equal(body.data.BNB.change24h, 1.25);
      assert.equal(body.data.APM, null);
      assert.equal(body.cached, false);

      const second = await originalFetch(url);
      assert.equal(second.status, 200);
      assert.equal((await second.json()).cached, true);
      assert.equal(upstreamCalls, 1);
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (previousId === undefined) delete process.env.COINGECKO_APM_ID;
    else process.env.COINGECKO_APM_ID = previousId;
  }
});

test("market quotes include APM only when the configured CoinGecko ID has a valid quote", async () => {
  const previousId = process.env.COINGECKO_APM_ID;
  const originalFetch = globalThis.fetch;
  process.env.COINGECKO_APM_ID = "apm-agro-token";
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("http://127.0.0.1:")) return originalFetch(url, options);
    assert.match(String(url), /ids=binancecoin%2Capm-agro-token/);
    return {
      ok: true,
      json: async () => [
        { id: "binancecoin", current_price: 600, price_change_percentage_24h: 0.5 },
        { id: "apm-agro-token", current_price: 0.025, price_change_percentage_24h: -2.1 }
      ]
    };
  };
  try {
    await withMarketServer(async url => {
      const response = await originalFetch(url);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.data.APM.price, 0.025);
      assert.equal(body.data.APM.change24h, -2.1);
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (previousId === undefined) delete process.env.COINGECKO_APM_ID;
    else process.env.COINGECKO_APM_ID = previousId;
  }
});

test("market quotes return a safe 502 response when CoinGecko fails", async () => {
  const previousId = process.env.COINGECKO_APM_ID;
  process.env.COINGECKO_APM_ID = "coingecko-provider-failure-test";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("http://127.0.0.1:")) return originalFetch(url, options);
    return { ok: false, status: 503 };
  };
  try {
    await withMarketServer(async url => {
      const response = await originalFetch(url);
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), {
        message: "Market price provider is temporarily unavailable."
      });
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (previousId === undefined) delete process.env.COINGECKO_APM_ID;
    else process.env.COINGECKO_APM_ID = previousId;
  }
});

test("market quotes reject missing or invalid BNB prices", async () => {
  const previousId = process.env.COINGECKO_APM_ID;
  process.env.COINGECKO_APM_ID = "coingecko-invalid-bnb-test";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("http://127.0.0.1:")) return originalFetch(url, options);
    return { ok: true, json: async () => [{ id: "binancecoin", current_price: 0 }] };
  };
  try {
    await withMarketServer(async url => {
      const response = await originalFetch(url);
      assert.equal(response.status, 502);
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (previousId === undefined) delete process.env.COINGECKO_APM_ID;
    else process.env.COINGECKO_APM_ID = previousId;
  }
});
