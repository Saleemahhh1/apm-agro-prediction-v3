import { Router } from "express";
import {
  TRADED_COMMODITY_MARKETS,
  COMMODITY_MARKET_UNAVAILABLE_MESSAGE
} from "../services/commodityMarketData.js";

const router = Router();

/**
 * Read-only Phase 4 catalog.
 *
 * No provider or exchange-calendar adapter is enabled yet, so this endpoint
 * deliberately exposes no prices and never marks a market tradable.
 * It is isolated from the existing FAO and BNB/APM market routes.
 */
router.get("/catalog", (_req, res) => {
  return res.json({
    status: "catalog_only",
    message: COMMODITY_MARKET_UNAVAILABLE_MESSAGE,
    markets: TRADED_COMMODITY_MARKETS.map(market => ({
      id: market.id,
      label: market.label,
      instrument: market.instrument,
      exchange: market.exchange,
      exchangeProduct: market.exchangeProduct,
      exchangeTimeZone: market.exchangeTimeZone,
      available: false,
      tradable: false,
      reason: "live_provider_and_official_calendar_not_configured"
    }))
  });
});

export default router;
