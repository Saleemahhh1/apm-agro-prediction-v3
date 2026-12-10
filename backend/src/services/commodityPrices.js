const FPMA_BASE = "https://fpma.fao.org/giews/v4/global/price_module/api/v1";
const FX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const fxRateCache = new Map();

export const COUNTRY_ISO3 = Object.freeze({
  "Nigeria":"NGA","United States":"USA","United Kingdom":"GBR","Ghana":"GHA","Kenya":"KEN","South Africa":"ZAF","India":"IND","Canada":"CAN","Australia":"AUS","New Zealand":"NZL",
  "Germany":"DEU","France":"FRA","Italy":"ITA","Spain":"ESP","Netherlands":"NLD","Ireland":"IRL","Portugal":"PRT","Belgium":"BEL","Austria":"AUT","Switzerland":"CHE",
  "China":"CHN","Japan":"JPN","South Korea":"KOR","Singapore":"SGP","Malaysia":"MYS","Indonesia":"IDN","Philippines":"PHL","Thailand":"THA","Vietnam":"VNM","Pakistan":"PAK","Bangladesh":"BGD","Sri Lanka":"LKA",
  "United Arab Emirates":"ARE","Saudi Arabia":"SAU","Qatar":"QAT","Kuwait":"KWT","Egypt":"EGY","Morocco":"MAR","Algeria":"DZA","Tunisia":"TUN","Ethiopia":"ETH","Uganda":"UGA","Tanzania":"TZA","Rwanda":"RWA",
  "Senegal":"SEN","Côte d’Ivoire":"CIV","Cameroon":"CMR","Benin":"BEN","Togo":"TGO","Burkina Faso":"BFA","Niger":"NER","Mali":"MLI","Guinea":"GIN","Sierra Leone":"SLE","Liberia":"LBR","Gambia":"GMB",
  "Botswana":"BWA","Namibia":"NAM","Zambia":"ZMB","Zimbabwe":"ZWE","Brazil":"BRA","Mexico":"MEX","Argentina":"ARG","Chile":"CHL","Colombia":"COL","Peru":"PER","Turkey":"TUR","Russia":"RUS","Ukraine":"UKR",
  "Poland":"POL","Sweden":"SWE","Norway":"NOR","Denmark":"DNK","Finland":"FIN","Greece":"GRC","Romania":"ROU","Hungary":"HUN","Czechia":"CZE","Czech Republic":"CZE","Israel":"ISR","Iraq":"IRQ","Iran":"IRN","Afghanistan":"AFG","Nepal":"NPL","Myanmar":"MMR","Cambodia":"KHM","Laos":"LAO","Papua New Guinea":"PNG","Madagascar":"MDG","Mozambique":"MOZ","Malawi":"MWI","Hong Kong":"HKG","Taiwan":"TWN","Jamaica":"JAM","Trinidad and Tobago":"TTO","Costa Rica":"CRI","Panama":"PAN","Ecuador":"ECU","Uruguay":"URY","Paraguay":"PRY","Bolivia":"BOL","Iceland":"ISL","Serbia":"SRB","Bulgaria":"BGR","Croatia":"HRV","Luxembourg":"LUX","Cyprus":"CYP","Malta":"MLT"
});

export const COMMODITIES = Object.freeze([
  { id:"rice", label:"Rice", match:/rice/i },
  { id:"maize", label:"Maize", match:/maize|corn/i },
  { id:"beans", label:"Beans", match:/beans?|cowpeas?|pulses/i },
  { id:"potato", label:"Potatoes", match:/potatoes?|potato/i },
  { id:"fertilizer", label:"Fertilizer", match:null, unsupported:true }
]);

const asArray = value => Array.isArray(value) ? value : [];
const asText = value => typeof value === "string" ? value : (value?.code || value?.iso_code || value?.name || value?.label || "");
const normalizeAdministrativeUnit = value => asText(value).toLocaleLowerCase()
  .replace(/\b(state|province|region)\b$/i, "")
  .replace(/[.,]/g, "")
  .replace(/\s+/g, " ")
  .trim();
const choosePeriod = series => {
  const options = asArray(series.periodicity).map(item => typeof item === "string" ? { period:item, end_date:"" } : item).filter(item => item?.period);
  if (!options.length) return "monthly";
  options.sort((a,b) => {
    const byFreshness = String(b.end_date || "").localeCompare(String(a.end_date || ""));
    if (byFreshness) return byFreshness;
    const rank = { daily:0, weekly:1, monthly:2 };
    return (rank[a.period] ?? 9) - (rank[b.period] ?? 9);
  });
  return options[0].period;
};
function isUsableObservationDate(value, currentDate) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    value <= currentDate;
}

const latestPoint = (points, currentDate) => asArray(points)
  .filter(point => Number.isFinite(Number(point.price_value)) && Number(point.price_value) > 0 && isUsableObservationDate(point.date, currentDate))
  .sort((a,b) => String(b.date).localeCompare(String(a.date)))[0] || null;

async function fetchJson(url, fetchImpl) {
  const response = await fetchImpl(url, { headers:{Accept:"application/json"}, signal:AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Upstream provider returned HTTP ${response.status}`);
  return response.json();
}

const FPMA_API_ORIGIN = new URL(FPMA_BASE).origin;
const FPMA_API_PATH = new URL(FPMA_BASE).pathname;
const MAX_FPMA_PAGES = 1000;

// Follow every advertised FPMA page, restricted to the official API origin and path.
async function fetchAllPages(url, fetchImpl) {
  let nextUrl = new URL(url, FPMA_BASE);
  const visited = new Set();
  const results = [];
  let pageCount = 0;
  while (nextUrl) {
    if (nextUrl.origin !== FPMA_API_ORIGIN || !(nextUrl.pathname === FPMA_API_PATH || nextUrl.pathname.startsWith(`${FPMA_API_PATH}/`))) {
      throw new Error("FPMA pagination returned a URL outside the official API.");
    }
    const pageUrl = nextUrl.toString();
    if (visited.has(pageUrl)) throw new Error("FPMA pagination returned a repeated page URL.");
    visited.add(pageUrl);
    pageCount += 1;
    if (pageCount > MAX_FPMA_PAGES) throw new Error("FPMA pagination exceeded the safety limit; results may be incomplete.");
    const payload = await fetchJson(pageUrl, fetchImpl);
    if (Array.isArray(payload)) {
      if (pageCount > 1) throw new Error("FPMA returned an unexpected array after paginated results.");
      results.push(...payload);
      nextUrl = null;
      continue;
    }
    if (!payload || !Array.isArray(payload.results)) throw new Error("FPMA returned an invalid paginated response.");
    results.push(...payload.results);
    nextUrl = payload.next ? new URL(payload.next, pageUrl) : null;
  }
  return results;
}

function mergePriceObservations(pages) {
  const bySeries = new Map();
  for (const item of pages) {
    if (!item?.uuid) continue;
    const observations = bySeries.get(item.uuid) || new Map();
    for (const point of asArray(item.datapoints)) {
      const key = point.id ?? point.date;
      if (key !== undefined && key !== null) observations.set(String(key), point);
    }
    bySeries.set(item.uuid, observations);
  }
  return new Map([...bySeries].map(([uuid, observations]) => [uuid, [...observations.values()]]));
}

export async function getRegionalCommodityPrices({ country, state = "", currencyCode = "", fetchImpl = fetch, now = () => new Date() }) {
  const currentDate = now().toISOString().slice(0, 10);
  const iso3 = COUNTRY_ISO3[country];
  if (!iso3) {
    return { country, currencyCode, source:"FAO GIEWS FPMA", updatedAt:null, commodities:COMMODITIES.map(item => ({ id:item.id,label:item.label,status:"unavailable",records:[],message:"This country is not currently mapped to the FAO market-price catalogue." })) };
  }

  const query = new URLSearchParams({ iso3_country_codes:iso3, newerThan:"2023-01-01", page_size:"250" });
  const allSeries = await fetchAllPages(`${FPMA_BASE}/FpmaSerieDomestic/?${query}`, fetchImpl);
  const countrySeries = allSeries.filter(series => series.iso3_country_code === iso3);
  const commodities = [];

  for (const commodity of COMMODITIES) {
    if (commodity.unsupported) {
      commodities.push({
        id:commodity.id,label:commodity.label,status:"source_unavailable",records:[],countrywideRecords:[],
        countrywideStatus:"source_unavailable",stateStatus:"source_unavailable",
        message:"FAO FPMA domestic food-price series do not provide a verified fertilizer retail-price feed. We will add it only after a reliable source is integrated.",
        countrywideMessage:"No verified countrywide fertilizer feed is connected.",
        stateMessage:"No verified state-level fertilizer feed is connected."
      });
      continue;
    }
    let matches = countrySeries.filter(series => commodity.match.test(asText(series.commodity)));
    const retail = matches.filter(series => /retail/i.test(asText(series.price_type)));
    if (retail.length) matches = retail;

    // Countrywide scope shows real markets catalogued in the country, not a
    // fabricated national average. State scope requires explicit admin metadata.
    // Keep every matching series eligible for countrywide selection. Limiting
    // the catalogue before checking observation dates can hide newer markets.
    const countryMatches = matches.filter(series => series.uuid);
    const normalizedState = normalizeAdministrativeUnit(state);
    // FAO documents administrative unit 1 on price records. Series-level
    // metadata is retained only as a fallback when a provider response includes it.
    const selectedSeries = countryMatches;

    if (!selectedSeries.length) {
      commodities.push({
        id:commodity.id,label:commodity.label,status:"no_data",records:[],countrywideRecords:[],
        countrywideStatus:"no_data",stateStatus:normalizedState ? "no_data" : "not_selected",
        message:"No matching price series is currently published for this country.",
        countrywideMessage:"No matching price series is currently published for this country.",
        stateMessage:normalizedState ? "No series with an explicit matching administrative-unit label is currently published for this state." : "Select a state in your APM profile to view state-level prices."
      });
      continue;
    }

    const byPeriod = new Map();
    for (const series of selectedSeries) {
      const period = choosePeriod(series);
      if (!series.uuid) continue;
      if (!byPeriod.has(period)) byPeriod.set(period, []);
      byPeriod.get(period).push(series);
    }
    const batches = [];
    for (const [period, seriesList] of byPeriod) {
      for (let i=0;i<seriesList.length;i+=8) batches.push({ period, series:seriesList.slice(i,i+8) });
    }
    const priceResults = await Promise.all(batches.map(async batch => {
      const ids = batch.series.map(item => item.uuid);
      const params = new URLSearchParams({ uuid__in:ids.join(","), periodicity:batch.period });
      return fetchAllPages(`${FPMA_BASE}/FpmaSeriePrice/?${params}`, fetchImpl);
    }));

    const datapoints = mergePriceObservations(priceResults.flat());
    const records = selectedSeries.map(series => {
      const point = latestPoint(datapoints.get(series.uuid), currentDate);
      if (!point) return null;
      return {
        seriesUuid:series.uuid,
        market:asText(series.market) || asText(series.market_name) || asText(series.admin_unit1) || "Market not specified",
        administrativeArea:asText(point.admin_unit1) || asText(point.admin_unit) || asText(series.admin_unit1) || asText(series.admin_unit) || "",
        priceType:asText(series.price_type) || "Market price",
        price:Number(point.price_value),
        history:asArray(datapoints.get(series.uuid))
          .filter(item => isUsableObservationDate(item.date, currentDate) && Number.isFinite(Number(item.price_value)) && Number(item.price_value) > 0)
          .sort((a,b) => String(a.date).localeCompare(String(b.date)))
          .slice(-12)
          .map(item => ({ date:item.date, price:Number(item.price_value) })),
        currency:asText(series.currency) || asText(series.currency_code) || null,
        unit:asText(series.measure_unit_label) || asText(series.measure_unit) || "unit not specified",
        date:point.date,
        periodicity:point.periodicity || choosePeriod(series),
        source:asText(series.source_name) || asText(series.source) || "FAO GIEWS FPMA",
        conversionFactor:Number.isFinite(Number(point.conversion_factor)) ? Number(point.conversion_factor) : null
      };
    }).filter(Boolean).sort((a,b)=>String(b.date).localeCompare(String(a.date)));

    const recordByUuid = new Map(records.map(record => [record.seriesUuid,record]));
    const stripInternalId = record => {
      if (!record) return null;
      const { seriesUuid, ...publicRecord } = record;
      return publicRecord;
    };
    // Select the newest observations across the full matching catalogue,
    // rather than the first five catalogue entries. State matching uses the
    // administrative unit on the price datapoint where FPMA provides it.
    const countrywideRecords = records
      .slice(0,5)
      .map(stripInternalId);
    const stateRecords = normalizedState ? records
      .filter(record => normalizeAdministrativeUnit(record.administrativeArea) === normalizedState)
      .slice(0,5)
      .map(stripInternalId) : [];
    const stateSelected = Boolean(normalizedState);
    commodities.push({
      id:commodity.id,label:commodity.label,
      status:stateSelected ? (stateRecords.length ? "available" : "no_data") : (countrywideRecords.length ? "available" : "no_data"),
      records:stateSelected ? stateRecords : countrywideRecords,
      countrywideRecords,
      countrywideStatus:countrywideRecords.length ? "available" : "no_data",
      stateStatus:!stateSelected ? "not_selected" : stateRecords.length ? "available" : "no_data",
      message:stateSelected
        ? (stateRecords.length ? null : "No series with an explicit matching administrative-unit label is currently published for this state.")
        : (countrywideRecords.length ? null : "No valid countrywide market observations are currently available."),
      countrywideMessage:countrywideRecords.length ? null : "No valid countrywide market observations are currently available.",
      stateMessage:!stateSelected ? "Select a state in your APM profile to view state-level prices." : stateRecords.length ? null : "No series with an explicit matching administrative-unit label is currently published for this state."
    });
  }

  const dates = commodities.flatMap(item=>item.countrywideRecords.map(record=>record.date)).sort();
  return {
    country,state,countryCode:iso3,currencyCode,source:"FAO GIEWS FPMA",
    sourceUrl:"https://www.fao.org/giews/food-prices/price-tool/en/",
    updatedAt:dates.at(-1) || null,
    commodities
  };
}


export async function convertRegionalPricesToCurrency(data, targetCurrency, { fetchImpl = fetch } = {}) {
  const target = String(targetCurrency || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(target)) return { ...data, displayCurrency:null, fxStatus:"target_currency_unavailable" };
  const records = (data.commodities || []).flatMap(item => [...(item.records || []),...(item.countrywideRecords || [])]);
  const sourceCurrencies = [...new Set(records.map(record => String(record.currency || "").toUpperCase()).filter(code => /^[A-Z]{3}$/.test(code)))];
  const rates = new Map();
  const rateDates = new Set();
  for (const source of sourceCurrencies) {
    if (source === target) {
      rates.set(source, { rate:1, date:null, provider:"identity" });
      continue;
    }
    const cacheKey = `${source}:${target}`;
    const cachedRate = fxRateCache.get(cacheKey);
    if (cachedRate && cachedRate.expiresAt > Date.now()) {
      rates.set(source,cachedRate.value);
      if (cachedRate.value.date) rateDates.add(cachedRate.value.date);
      continue;
    }
    try {
      const payload = await fetchJson(`https://open.er-api.com/v6/latest/${source}`,fetchImpl);
      const rate = Number(payload.rates?.[target]);
      const date = payload.time_last_update_utc;
      const parsedUpdate = typeof date === "string" ? Date.parse(date) : NaN;
      const updateIsValid = Number.isFinite(parsedUpdate) && parsedUpdate <= Date.now();
      if (payload.result === "success" && Number.isFinite(rate) && rate > 0 && updateIsValid) {
        const value = {rate,date,provider:"ExchangeRate-API Open Access (daily reference rates)"};
        fxRateCache.set(cacheKey,{value,expiresAt:Date.now()+FX_CACHE_TTL_MS});
        rates.set(source,value);
        rateDates.add(date);
      }
    } catch {
      // Keep the original source price visible when an FX quote is unavailable.
    }
  }
  const convertRecord = record => {
    const sourceCurrency = String(record.currency || "").toUpperCase();
    const fx = rates.get(sourceCurrency);
    if (!fx) return { ...record, originalPrice:record.price, originalCurrency:record.currency || null, convertedPrice:null, displayCurrency:null, fxDate:null };
    return {
      ...record,
      originalPrice:record.price,
      originalCurrency:sourceCurrency,
      convertedPrice:sourceCurrency === target ? record.price : Number((record.price * fx.rate).toFixed(6)),
      displayCurrency:target,
      fxRate:fx.rate,
      fxDate:fx.date,
      fxProvider:fx.provider
    };
  };
  const commodities = (data.commodities || []).map(item => ({
    ...item,
    records:(item.records || []).map(convertRecord),
    countrywideRecords:(item.countrywideRecords || []).map(convertRecord)
  }));
  const fxStatus = sourceCurrencies.length === 0 ? "not_applicable" : rates.size === sourceCurrencies.length ? "complete" : rates.size > 0 ? "partial" : "unavailable";
  return { ...data, commodities, displayCurrency:target, fxStatus, fxProvider:"ExchangeRate-API Open Access (daily reference rates)", fxDates:[...rateDates] };
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function getGlobalUsdPrice(point, currency) {
  const dollarPrice = positiveNumber(point.price_value_dollar);
  const sourcePrice = currency.toUpperCase() === "USD" ? positiveNumber(point.price_value) : null;
  const basePrice = dollarPrice ?? sourcePrice;
  if (basePrice === null) return null;

  // FAO defines conversion_factor as the multiplier to convert the series'
  // measure unit to kilograms. Without a valid factor, retain the source unit.
  const factor = positiveNumber(point.conversion_factor);
  return {
    priceUSD:factor ? Number((basePrice * factor).toFixed(8)) : basePrice,
    unitBasis:factor ? "kg" : "source"
  };
}

export async function getGlobalCommodityPrices({ fetchImpl = fetch, now = () => new Date() } = {}) {
  const currentDate = now().toISOString().slice(0, 10);
  const allSeries = await fetchAllPages(`${FPMA_BASE}/FpmaSerieInternational/?page_size=500`, fetchImpl);
  const commodities = [];

  for (const commodity of COMMODITIES) {
    if (commodity.unsupported) {
      commodities.push({ id:commodity.id,label:commodity.label,status:"source_unavailable",records:[],message:"Fertilizer benchmarks require a separate verified global fertilizer dataset; no price is estimated here." });
      continue;
    }

    // The international endpoint is the FAO export-price catalogue. Consider
    // every matching UUID; never select an arbitrary prefix of catalogue order.
    const matches = allSeries.filter(series =>
      series.uuid && commodity.match.test(asText(series.commodity))
    );
    if (!matches.length) {
      commodities.push({ id:commodity.id,label:commodity.label,status:"no_data",records:[],message:"No international export-price series is currently published for this commodity." });
      continue;
    }

    const byPeriod = new Map();
    for (const series of matches) {
      const period = choosePeriod(series);
      if (!byPeriod.has(period)) byPeriod.set(period,[]);
      byPeriod.get(period).push(series);
    }
    const batches = [];
    for (const [period,seriesList] of byPeriod) {
      for (let i=0;i<seriesList.length;i+=8) batches.push({period,series:seriesList.slice(i,i+8)});
    }
    const priceResults = await Promise.all(batches.map(async batch => {
      const params = new URLSearchParams({uuid__in:batch.series.map(item=>item.uuid).join(","),periodicity:batch.period});
      return fetchAllPages(`${FPMA_BASE}/FpmaSeriePrice/?${params}`, fetchImpl);
    }));
    const datapoints = mergePriceObservations(priceResults.flat());

    const records = matches.map(series => {
      const points = asArray(datapoints.get(series.uuid))
        .filter(point => isUsableObservationDate(point.date, currentDate))
        .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
      const currency = asText(series.currency) || asText(series.currency_code);
      const latest = points.find(point => getGlobalUsdPrice(point,currency));
      if (!latest) return null;

      const latestUsd = getGlobalUsdPrice(latest,currency);
      const sourceUnit = asText(series.measure_unit_label) || asText(series.measure_unit) || "unit not specified";
      const unit = latestUsd.unitBasis === "kg" ? "kg" : sourceUnit;
      const history = points
        .map(point => ({point,usd:getGlobalUsdPrice(point,currency)}))
        .filter(item => isUsableObservationDate(item.point.date, currentDate) && item.usd && item.usd.unitBasis === latestUsd.unitBasis)
        .sort((a,b)=>String(a.point.date).localeCompare(String(b.point.date)))
        .slice(-12)
        .map(item => ({date:item.point.date,priceUSD:item.usd.priceUSD}));

      return {
        country:asText(series.country_name) || asText(series.country) || asText(series.iso3_country_code) || "Country not specified",
        countryCode:asText(series.iso3_country_code) || null,
        market:asText(series.market) || asText(series.market_name) || "International export market",
        priceUSD:latestUsd.priceUSD,
        history,
        currency:"USD",
        originalCurrency:currency || "Not specified",
        unit,
        unitNormalized:latestUsd.unitBasis === "kg",
        date:latest.date,
        periodicity:latest.periodicity || choosePeriod(series),
        source:asText(series.source) || asText(series.source_name) || "FAO GIEWS FPMA"
      };
    }).filter(Boolean)
      .sort((a,b)=>String(b.date).localeCompare(String(a.date)) || a.country.localeCompare(b.country) || a.market.localeCompare(b.market))
      .slice(0,5);

    commodities.push({
      id:commodity.id,
      label:commodity.label,
      status:records.length?"available":"no_data",
      records,
      message:records.length?null:"No USD-convertible international export-price observation is currently available."
    });
  }

  const dates = commodities.flatMap(item=>item.records.map(record=>record.date)).sort();
  return {
    currency:"USD",
    source:"FAO GIEWS FPMA International Prices",
    sourceUrl:"https://www.fao.org/giews/food-prices/price-tool/en/",
    updatedAt:dates.at(-1)||null,
    commodities
  };
}
