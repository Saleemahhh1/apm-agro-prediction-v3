import { Router } from "express";

const router = Router();
let cached = { key: null, value: null, expiresAt: 0 };

const COINGECKO_BASE_URL = "https://api.coingecko.com/api/v3";
const CACHE_TTL_MS = 60_000;

function validQuote(value) {
  return Number.isFinite(value) && value > 0;
}

router.get("/quotes", async (_req, res) => {
  const apmCoinGeckoId = String(process.env.COINGECKO_APM_ID || "").trim();
  const cacheKey = apmCoinGeckoId;
  if (cached.key === cacheKey && cached.value && cached.expiresAt > Date.now()) {
    return res.json({ ...cached.value, cached: true });
  }

  // CoinGecko IDs are used instead of ticker symbols to avoid ambiguous asset matches.
  // APM remains unavailable until its verified CoinGecko listing ID is configured.
  const ids = ["binancecoin", ...(apmCoinGeckoId ? [apmCoinGeckoId] : [])];

  try {
    const query = new URLSearchParams({
      vs_currency: "usd",
      ids: [...new Set(ids)].join(","),
      price_change_percentage: "24h"
    });
    const response = await fetch(`${COINGECKO_BASE_URL}/coins/markets?${query}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`CoinGecko returned HTTP ${response.status}`);

    const payload = await response.json();
    if (!Array.isArray(payload)) throw new Error("CoinGecko response was not a market list.");

    const bnb = payload.find(coin => coin.id === "binancecoin");
    if (!bnb || !validQuote(bnb.current_price)) {
      throw new Error("CoinGecko did not return a valid positive BNB/USD quote.");
    }

    const apm = apmCoinGeckoId
      ? payload.find(coin => coin.id === apmCoinGeckoId)
      : null;

    const result = {
      currency: "USD",
      source: "CoinGecko",
      updatedAt: new Date().toISOString(),
      data: {
        BNB: {
          price: bnb.current_price,
          change24h: Number.isFinite(bnb.price_change_percentage_24h)
            ? bnb.price_change_percentage_24h
            : null
        },
        APM: apm && validQuote(apm.current_price)
          ? {
              price: apm.current_price,
              change24h: Number.isFinite(apm.price_change_percentage_24h)
                ? apm.price_change_percentage_24h
                : null
            }
          : null
      }
    };

    cached = { key: cacheKey, value: result, expiresAt: Date.now() + CACHE_TTL_MS };
    return res.json({ ...result, cached: false });
  } catch (error) {
    console.error("CoinGecko market quote provider error:", { name: error?.name || "Error", code: typeof error?.code === "string" || typeof error?.code === "number" ? error.code : null });
    if (cached.key === cacheKey && cached.value) return res.json({ ...cached.value, cached: true, stale: true });
    return res.status(502).json({ message: "Market price provider is temporarily unavailable." });
  }
});

export default router;
