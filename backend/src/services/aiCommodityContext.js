import { getRegionalCommodityPrices, convertRegionalPricesToCurrency } from "./commodityPrices.js";

const MAX_RECORDS_PER_COMMODITY = 3;

function safeText(value, max = 120) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Builds a bounded AI context from the signed-in user's own APM profile.
 * No client-supplied prices, sources, URLs, FX values or profile selectors are used.
 */
export async function buildApprovedCommodityContext({
  user,
  getRegionalPrices = getRegionalCommodityPrices,
  convertPrices = convertRegionalPricesToCurrency
}) {
  const country = safeText(user?.country, 80);
  const state = safeText(user?.state, 100);
  const currencyCode = safeText(user?.currencyCode, 3).toUpperCase();

  if (!country || !/^[A-Z]{3}$/.test(currencyCode)) {
    return {
      status: "unavailable",
      reason: "profile_incomplete",
      message: "A country and valid three-letter profile currency are required."
    };
  }

  const raw = await getRegionalPrices({ country, state, currencyCode });
  const converted = await convertPrices(raw, currencyCode);
  const commodities = (Array.isArray(converted?.commodities) ? converted.commodities : []).map(item => {
    const records = (Array.isArray(item.records) ? item.records : [])
      .slice(0, MAX_RECORDS_PER_COMMODITY)
      .map(record => ({
        market: safeText(record.market) || "Market not specified",
        administrativeArea: safeText(record.administrativeArea) || null,
        price: Number.isFinite(Number(record.price)) ? Number(record.price) : null,
        originalPrice: Number.isFinite(Number(record.originalPrice)) ? Number(record.originalPrice) : null,
        originalCurrency: safeText(record.originalCurrency, 3).toUpperCase() || safeText(record.currency, 3).toUpperCase() || null,
        convertedPrice: Number.isFinite(Number(record.convertedPrice)) ? Number(record.convertedPrice) : null,
        displayCurrency: safeText(record.displayCurrency, 3).toUpperCase() || null,
        unit: safeText(record.unit, 60) || "unit not specified",
        observationDate: safeText(record.date, 40) || null,
        periodicity: safeText(record.periodicity, 30) || null,
        source: safeText(record.source, 100) || "FAO GIEWS FPMA",
        fxRate: Number.isFinite(Number(record.fxRate)) ? Number(record.fxRate) : null,
        fxDate: safeText(record.fxDate, 80) || null,
        fxProvider: safeText(record.fxProvider, 100) || null
      }))
      .filter(record => record.price !== null && record.price > 0 && record.observationDate);

    return {
      commodity: safeText(item.label, 60) || safeText(item.id, 40),
      status: safeText(item.status, 30) || "unavailable",
      records
    };
  });

  const hasObservations = commodities.some(item => item.records.length > 0);
  return {
    status: hasObservations ? "available" : "no_verified_observations",
    scope: "authenticated_user_profile",
    country,
    state: state || null,
    profileCurrency: currencyCode,
    source: safeText(converted?.source, 100) || "FAO GIEWS FPMA",
    sourceUpdatedAt: safeText(converted?.updatedAt, 40) || null,
    retrievedAt: new Date().toISOString(),
    fxStatus: safeText(converted?.fxStatus, 40) || "not_available",
    commodities
  };
}
