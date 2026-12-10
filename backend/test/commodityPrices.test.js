import test from "node:test";
import assert from "node:assert/strict";
import { getRegionalCommodityPrices, getGlobalCommodityPrices, convertRegionalPricesToCurrency, COUNTRY_ISO3 } from "../src/services/commodityPrices.js";

test("regional commodity adapter returns latest local-currency observations and never invents fertilizer data", async () => {
  const series = [
    { uuid:"rice-1", iso3_country_code:"NGA", commodity:"Rice (local)", price_type:"RETAIL", market:"Kano", admin_unit1:"Kano", currency:"NGN", measure_unit_label:"kg", periodicity:[{period:"weekly"}] },
    { uuid:"maize-1", iso3_country_code:"NGA", commodity:"Maize", price_type:"RETAIL", market:"Kaduna", admin_unit1:"Kaduna", currency:"NGN", measure_unit_label:"kg", periodicity:[{period:"monthly"}] },
    { uuid:"beans-1", iso3_country_code:"NGA", commodity:"Beans", price_type:"RETAIL", market:"Kano", admin_unit1:"Kano", currency:"NGN", measure_unit_label:"kg", periodicity:[{period:"weekly"}] },
    { uuid:"potato-1", iso3_country_code:"NGA", commodity:"Potatoes", price_type:"RETAIL", market:"Jos", admin_unit1:"Plateau", currency:"NGN", measure_unit_label:"kg", periodicity:[{period:"monthly"}] }
  ];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      return { ok:true, json:async()=>({results:series}) };
    }
    if (parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      const uuids = parsed.searchParams.get("uuid__in").split(",");
      return { ok:true, json:async()=>({results:uuids.map(uuid=>({uuid,datapoints:[{date:"2026-09-01",price_value:1200,periodicity:parsed.searchParams.get("periodicity"),conversion_factor:1},{date:"2026-10-01",price_value:1234,periodicity:parsed.searchParams.get("periodicity"),conversion_factor:1}]}))}) };
    }
    throw new Error("Unexpected FPMA endpoint");
  };

  const result = await getRegionalCommodityPrices({country:"Nigeria",state:"Kano",currencyCode:"NGN",fetchImpl});
  assert.equal(result.countryCode,"NGA");
  assert.equal(result.source,"FAO GIEWS FPMA");
  assert.equal(result.commodities.find(item=>item.id==="rice").records[0].price,1234);
  assert.deepEqual(result.commodities.find(item=>item.id==="rice").records[0].history,[{date:"2026-09-01",price:1200},{date:"2026-10-01",price:1234}]);
  assert.equal(result.commodities.find(item=>item.id==="rice").records[0].currency,"NGN");
  assert.equal(result.commodities.find(item=>item.id==="rice").records[0].market,"Kano");
  assert.equal(result.commodities.find(item=>item.id==="maize").status,"no_data");
  assert.equal(result.commodities.find(item=>item.id==="maize").records.length,0);
  assert.equal(result.commodities.find(item=>item.id==="fertilizer").status,"source_unavailable");
});

test("regional adapter keeps countrywide markets separate from explicit state matches", async () => {
  const series = [
    {uuid:"rice-gombe",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Gombe Main Market",admin_unit1:"Gombe",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"monthly"}]},
    {uuid:"rice-kano",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Kano Central Market",admin_unit1:"Kano",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"monthly"}]},
    {uuid:"rice-name-only",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Gombe Rice Market",admin_unit1:"Kaduna",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"monthly"}]}
  ];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      return {ok:true,json:async()=>({results:series})};
    }
    if (parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      const uuids = parsed.searchParams.get("uuid__in").split(",");
      return {ok:true,json:async()=>({results:uuids.map((uuid,index)=>({
        uuid,datapoints:[{date:"2026-11-01",price_value:1000+index,periodicity:"monthly"}]
      }))})};
    }
    throw new Error("Unexpected FPMA endpoint");
  };

  const result = await getRegionalCommodityPrices({country:"Nigeria",state:"Gombe State",currencyCode:"NGN",fetchImpl});
  const rice = result.commodities.find(item=>item.id==="rice");
  assert.equal(rice.countrywideRecords.length,3);
  assert.deepEqual(rice.records.map(item=>item.market),["Gombe Main Market"]);
  assert.equal(rice.countrywideRecords.some(item=>item.market==="Kano Central Market"),true);
  assert.equal(rice.records.some(item=>item.market==="Gombe Rice Market"),false);
  assert.equal("seriesUuid" in rice.records[0],false);
});

test("regional commodity adapter does not fabricate prices for countries without a mapped code", async () => {
  const result = await getRegionalCommodityPrices({country:"Unknown Country",currencyCode:"XXX",fetchImpl:async()=>{throw new Error("Should not fetch");}});
  assert.equal(result.countryCode,undefined);
  assert.equal(result.commodities.every(item=>item.records.length===0),true);
  assert.equal(COUNTRY_ISO3.Nigeria,"NGA");
});

test("regional commodity adapter does not substitute profile currency when source currency is missing", async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      return { ok:true, json:async()=>({results:[
        {uuid:"rice-no-currency",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Kano",admin_unit1:"Kano",measure_unit_label:"kg",periodicity:[{period:"weekly"}]}
      ]}) };
    }
    if (parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      return { ok:true, json:async()=>({results:[
        {uuid:"rice-no-currency",datapoints:[{date:"2026-10-01",price_value:1000,periodicity:"weekly"}]}
      ]}) };
    }
    throw new Error("Unexpected FPMA endpoint");
  };
  const result = await getRegionalCommodityPrices({country:"Nigeria",state:"Kano",currencyCode:"NGN",fetchImpl});
  assert.equal(result.commodities.find(item=>item.id==="rice").records[0].currency,null);
});

test("regional commodity adapter reports upstream errors rather than fabricated values", async () => {
  await assert.rejects(
    getRegionalCommodityPrices({country:"Nigeria",fetchImpl:async()=>({ok:false,status:503})}),
    /Upstream provider returned HTTP 503/
  );
});

test("global benchmark returns the five newest verified international markets with FAO USD/kg conversion", async () => {
  const riceSeries = Array.from({length:6},(_,index)=>({
    uuid:`global-rice-${index+1}`,
    commodity:"Rice",
    currency:"USD",
    country_name:`Country ${index+1}`,
    iso3_country_code:`C0${index+1}`,
    market:`Rice Export Market ${index+1}`,
    measure_unit_label:"tonne",
    periodicity:[{period:"monthly"}]
  }));
  const series = [
    riceSeries[0],
    {uuid:"global-maize",commodity:"Maize",currency:"EUR",country_name:"Argentina",iso3_country_code:"ARG",market:"Maize Export Market",measure_unit_label:"tonne",periodicity:[{period:"monthly"}]},
    {uuid:"global-potato",commodity:"Potatoes",currency:"EUR",country_name:"Country P",market:"Potato Export Market",measure_unit_label:"tonne",periodicity:[{period:"monthly"}]},
    ...riceSeries.slice(1)
  ];
  const dates = ["2026-01-01","2026-11-02","2026-11-03","2026-11-04","2026-11-05","2026-11-06"];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if(parsed.pathname.endsWith("/FpmaSerieInternational/")) return {ok:true,json:async()=>({results:series})};
    if(parsed.pathname.endsWith("/FpmaSeriePrice/")){
      const uuids=parsed.searchParams.get("uuid__in").split(",");
      return {ok:true,json:async()=>({results:uuids.map(uuid=>{
        const index=Number(uuid.split("-").at(-1))-1;
        const isRice=uuid.startsWith("global-rice-");
        return {uuid,datapoints:[{
          date:isRice?dates[index]:"2026-11-01",
          price_value:uuid==="global-maize"?210:850,
          price_value_dollar:uuid==="global-potato"?null:(uuid==="global-maize"?210:850),
          conversion_factor:uuid==="global-potato"?null:0.001,
          periodicity:"monthly"
        }]};
      })})};
    }
    throw new Error("Unexpected FPMA endpoint");
  };
  const result=await getGlobalCommodityPrices({fetchImpl});
  const rice=result.commodities.find(item=>item.id==="rice");
  const maize=result.commodities.find(item=>item.id==="maize");
  const potato=result.commodities.find(item=>item.id==="potato");
  assert.equal(result.currency,"USD");
  assert.equal(rice.records.length,5);
  assert.deepEqual(rice.records.map(item=>item.date),[
    "2026-11-06","2026-11-05","2026-11-04","2026-11-03","2026-11-02"
  ]);
  assert.equal(rice.records[0].priceUSD,0.85);
  assert.equal(rice.records[0].unit,"kg");
  assert.equal(rice.records[0].unitNormalized,true);
  assert.equal(rice.records[0].country,"Country 6");
  assert.equal(rice.records[0].market,"Rice Export Market 6");
  assert.deepEqual(rice.records[0].history,[{date:"2026-11-06",priceUSD:0.85}]);
  assert.equal(maize.records[0].priceUSD,0.21);
  assert.equal(maize.records[0].unit,"kg");
  assert.equal(potato.status,"no_data");
  assert.equal(result.commodities.find(item=>item.id==="fertilizer").status,"source_unavailable");
});

test("global benchmark preserves the source unit when FAO has no usable conversion factor", async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if(parsed.pathname.endsWith("/FpmaSerieInternational/")) return {ok:true,json:async()=>({results:[
      {uuid:"rice-no-factor",commodity:"Rice",currency:"USD",country_name:"Thailand",market:"Thai export market",measure_unit_label:"bag",periodicity:[{period:"monthly"}]}
    ]})};
    if(parsed.pathname.endsWith("/FpmaSeriePrice/")) return {ok:true,json:async()=>({results:[
      {uuid:"rice-no-factor",datapoints:[{date:"2026-11-01",price_value:25,price_value_dollar:25,conversion_factor:null,periodicity:"monthly"}]}
    ]})};
    throw new Error("Unexpected FPMA endpoint");
  };
  const result=await getGlobalCommodityPrices({fetchImpl});
  const record=result.commodities.find(item=>item.id==="rice").records[0];
  assert.equal(record.priceUSD,25);
  assert.equal(record.unit,"bag");
  assert.equal(record.unitNormalized,false);
});

test("regional price currency conversion preserves source values and records FX provenance", async () => {
  const input = {
    country:"Nigeria",
    commodities:[{id:"rice",records:[{price:1200,currency:"NGN",unit:"kg",date:"2026-10-01"}]}]
  };
  const fetchImpl = async url => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname,"open.er-api.com");
    assert.equal(parsed.pathname,"/v6/latest/NGN");
    return {ok:true,json:async()=>({result:"success",time_last_update_utc:"Thu, 26 Nov 2026 00:02:31 +0000",rates:{USD:0.0007}})};
  };
  const result = await convertRegionalPricesToCurrency(input,"USD",{fetchImpl});
  const record = result.commodities[0].records[0];
  assert.equal(result.fxStatus,"complete");
  assert.equal(record.price,1200);
  assert.equal(record.originalPrice,1200);
  assert.equal(record.originalCurrency,"NGN");
  assert.equal(record.convertedPrice,0.84);
  assert.equal(record.displayCurrency,"USD");
  assert.equal(record.fxDate,"Thu, 26 Nov 2026 00:02:31 +0000");
  assert.equal(record.fxProvider,"ExchangeRate-API Open Access (daily reference rates)");
});

test("regional FX conversion also converts countrywide market records", async () => {
  const input = {
    commodities:[{
      id:"rice",
      records:[{price:100,currency:"KES"}],
      countrywideRecords:[{price:200,currency:"KES"}]
    }]
  };
  const result = await convertRegionalPricesToCurrency(input,"GBP",{
    fetchImpl:async()=>({ok:true,json:async()=>({result:"success",time_last_update_utc:"2026-11-01",rates:{GBP:0.001}})})
  });
  const rice = result.commodities[0];
  assert.equal(rice.records[0].convertedPrice,0.1);
  assert.equal(rice.countrywideRecords[0].convertedPrice,0.2);
});

test("regional price currency conversion leaves source price visible when FX is unavailable", async () => {
  const input = {commodities:[{id:"rice",records:[{price:1200,currency:"NGN"}]}]};
  const result = await convertRegionalPricesToCurrency(input,"GBP",{fetchImpl:async()=>({ok:false,status:503})});
  const record = result.commodities[0].records[0];
  assert.equal(result.fxStatus,"unavailable");
  assert.equal(record.price,1200);
  assert.equal(record.convertedPrice,null);
  assert.equal(record.displayCurrency,null);
});


test("FX conversion reuses a valid cached reference rate for the same currency pair", async () => {
  const input = { commodities:[{ id:"maize", records:[{ price:10, currency:"ZAR", date:"2026-10-01" }] }] };
  let requests = 0;
  const fetchImpl = async url => {
    requests += 1;
    assert.equal(new URL(url).pathname, "/v6/latest/ZAR");
    return { ok:true, json:async()=>({ result:"success", time_last_update_utc:"Fri, 27 Nov 2026 00:00:00 +0000", rates:{ CAD:0.08 } }) };
  };

  const first = await convertRegionalPricesToCurrency(input,"CAD",{fetchImpl});
  const second = await convertRegionalPricesToCurrency(input,"CAD",{fetchImpl:async()=>{ throw new Error("Cached rate should avoid another request"); }});

  assert.equal(requests,1);
  assert.equal(first.commodities[0].records[0].convertedPrice,0.8);
  assert.equal(second.commodities[0].records[0].convertedPrice,0.8);
  assert.deepEqual(second.fxDates,["Fri, 27 Nov 2026 00:00:00 +0000"]);
});

test("FX conversion rejects malformed target currency without making an upstream request", async () => {
  const input = { commodities:[{ id:"rice", records:[{ price:100, currency:"NGN" }] }] };
  const result = await convertRegionalPricesToCurrency(input,"Naira",{fetchImpl:async()=>{ throw new Error("Should not fetch"); }});
  assert.equal(result.fxStatus,"target_currency_unavailable");
  assert.equal(result.displayCurrency,null);
});


test("regional adapter follows every FPMA catalogue and price page", async () => {
  const calls = [];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    calls.push(parsed.toString());
    if (parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      const page2 = new URL(parsed);
      page2.searchParams.set("page","2");
      if (parsed.searchParams.get("page") === "2") {
        return {ok:true,json:async()=>({count:2,next:null,results:[
          {uuid:"rice-page-2",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Gombe Market",admin_unit1:"Gombe",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"weekly"}]}
        ]})};
      }
      return {ok:true,json:async()=>({count:2,next:page2.toString(),results:[
        {uuid:"rice-page-1",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Bajoga Market",admin_unit1:"Gombe",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"weekly"}]}
      ]})};
    }
    if (parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      const page2 = new URL(parsed);
      page2.searchParams.set("page","2");
      if (parsed.searchParams.get("page") === "2") {
        return {ok:true,json:async()=>({count:2,next:null,results:[
          {uuid:"rice-page-2",datapoints:[{id:22,date:"2026-11-02",price_value:1500,periodicity:"weekly"}]}
        ]})};
      }
      return {ok:true,json:async()=>({count:2,next:page2.toString(),results:[
        {uuid:"rice-page-1",datapoints:[{id:11,date:"2026-11-01",price_value:1400,periodicity:"weekly"}]}
      ]})};
    }
    throw new Error("Unexpected FPMA endpoint: "+parsed.pathname);
  };

  const result = await getRegionalCommodityPrices({country:"Nigeria",state:"Gombe",currencyCode:"NGN",fetchImpl});
  const rice = result.commodities.find(item=>item.id==="rice");
  assert.equal(rice.records.length,2);
  assert.deepEqual(rice.records.map(item=>item.market).sort(),["Bajoga Market","Gombe Market"]);
  assert.equal(rice.records.some(item=>item.price===1400),true);
  assert.equal(rice.records.some(item=>item.price===1500),true);
  assert.equal(calls.filter(url=>url.includes("FpmaSerieDomestic")).length,2);
  assert.equal(calls.filter(url=>url.includes("FpmaSeriePrice")).length,2);
});

test("global adapter follows every FPMA international catalogue and price page", async () => {
  const calls = [];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    calls.push(parsed.toString());
    if (parsed.pathname.endsWith("/FpmaSerieInternational/")) {
      const page2 = new URL(parsed);
      page2.searchParams.set("page","2");
      if (parsed.searchParams.get("page") === "2") {
        return {ok:true,json:async()=>({count:2,next:null,results:[
          {uuid:"global-maize-page-2",commodity:"Maize",currency:"USD",market:"Argentina Export",measure_unit_label:"tonne",periodicity:[{period:"monthly"}]}
        ]})};
      }
      return {ok:true,json:async()=>({count:2,next:page2.toString(),results:[
        {uuid:"global-rice-page-1",commodity:"Rice",currency:"USD",market:"Thailand Export",measure_unit_label:"tonne",periodicity:[{period:"monthly"}]}
      ]})};
    }
    if (parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      const page2 = new URL(parsed);
      page2.searchParams.set("page","2");
      if (parsed.searchParams.get("page") === "2") {
        return {ok:true,json:async()=>({count:2,next:null,results:[
          {uuid:"global-maize-page-2",datapoints:[{id:32,date:"2026-11-02",price_value:210,price_value_dollar:210,periodicity:"monthly"}]}
        ]})};
      }
      return {ok:true,json:async()=>({count:2,next:page2.toString(),results:[
        {uuid:"global-rice-page-1",datapoints:[{id:31,date:"2026-11-01",price_value:500,price_value_dollar:500,periodicity:"monthly"}]}
      ]})};
    }
    throw new Error("Unexpected FPMA endpoint: "+parsed.pathname);
  };

  const result = await getGlobalCommodityPrices({fetchImpl});
  assert.equal(result.commodities.find(item=>item.id==="rice").records[0].priceUSD,500);
  assert.equal(result.commodities.find(item=>item.id==="maize").records[0].priceUSD,210);
  assert.equal(calls.filter(url=>url.includes("FpmaSerieInternational")).length,2);
  assert.equal(calls.filter(url=>url.includes("FpmaSeriePrice")).length,4);
});

test("FPMA pagination rejects next-page URLs outside the official API", async () => {
  let calls = 0;
  const fetchImpl = async url => {
    calls += 1;
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      return {ok:true,json:async()=>({results:[],next:"https://example.com/steal-data"})};
    }
    throw new Error("Unexpected request");
  };
  await assert.rejects(
    getRegionalCommodityPrices({country:"Nigeria",fetchImpl}),
    /outside the official API/
  );
  assert.equal(calls,1);
});


test("countrywide markets select the five newest observations across the full commodity catalogue", async () => {
  const series = Array.from({length:15},(_,index)=>({
    uuid:`rice-market-${index+1}`,
    iso3_country_code:"NGA",
    commodity:"Rice",
    price_type:"RETAIL",
    market:`Market ${String(index+1).padStart(2,"0")}`,
    currency:"NGN",
    measure_unit_label:"kg",
    periodicity:[{period:"monthly"}]
  }));
  const dates = [
    ...Array.from({length:12},(_,index)=>`2026-11-${String(index+1).padStart(2,"0")}`),
    "2026-12-09","2026-12-10","2026-12-11","2026-12-12"
  ];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if(parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      return {ok:true,json:async()=>({results:series})};
    }
    if(parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      const uuids = parsed.searchParams.get("uuid__in").split(",");
      return {ok:true,json:async()=>({results:uuids.map(uuid=>{
        const index = Number(uuid.split("-").at(-1))-1;
        return {uuid,datapoints:[{date:dates[index],price_value:1000+index,periodicity:"monthly"}]};
      })})};
    }
    throw new Error("Unexpected FPMA endpoint");
  };

  const result = await getRegionalCommodityPrices({
    country:"Nigeria",
    fetchImpl,
    now:() => new Date("2026-12-11T12:00:00.000Z")
  });
  const rice = result.commodities.find(item=>item.id==="rice");
  assert.equal(rice.countrywideRecords.length,5);
  assert.deepEqual(rice.countrywideRecords.map(item=>item.date),[
    "2026-12-11","2026-12-10","2026-12-09","2026-11-12","2026-11-11"
  ]);
  assert.equal(rice.countrywideRecords.some(item=>item.date > "2026-12-11"),false);
  assert.deepEqual(rice.records.map(item=>item.market),rice.countrywideRecords.map(item=>item.market));
});


test("state matching reads explicit administrative units from FPMA price datapoints", async () => {
  const series = [
    {uuid:"rice-datapoint-gombe",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Gombe Main Market",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"monthly"}]},
    {uuid:"rice-datapoint-kaduna",iso3_country_code:"NGA",commodity:"Rice",price_type:"RETAIL",market:"Gombe Rice Market",currency:"NGN",measure_unit_label:"kg",periodicity:[{period:"monthly"}]}
  ];
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if(parsed.pathname.endsWith("/FpmaSerieDomestic/")) return {ok:true,json:async()=>({results:series})};
    if(parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      const uuids = parsed.searchParams.get("uuid__in").split(",");
      return {ok:true,json:async()=>({results:uuids.map(uuid=>({
        uuid,
        datapoints:[{
          date:"2026-12-01",
          price_value:uuid.endsWith("gombe")?1500:1400,
          admin_unit1:uuid.endsWith("gombe")?"Gombe":"Kaduna",
          periodicity:"monthly"
        }]
      }))})};
    }
    throw new Error("Unexpected FPMA endpoint");
  };

  const result = await getRegionalCommodityPrices({country:"Nigeria",state:"Gombe State",fetchImpl});
  const rice = result.commodities.find(item=>item.id==="rice");
  assert.deepEqual(rice.records.map(item=>item.market),["Gombe Main Market"]);
  assert.equal(rice.records[0].administrativeArea,"Gombe");
  assert.equal(rice.countrywideRecords.length,2);
});

test("regional adapter rejects future-dated and malformed observations", async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if(parsed.pathname.endsWith("/FpmaSerieDomestic/")) {
      return {ok:true,json:async()=>({results:[{
        uuid:"rice-date-check",iso3_country_code:"NGA",commodity:"Rice",
        price_type:"RETAIL",market:"Kano",currency:"NGN",measure_unit_label:"kg",
        periodicity:[{period:"monthly"}],source_name:"National Statistics Office"
      }]})};
    }
    if(parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      return {ok:true,json:async()=>({results:[{uuid:"rice-date-check",datapoints:[
        {date:"2026-12-10",price_value:100},
        {date:"2026-12-12",price_value:999},
        {date:"2026-02-30",price_value:888}
      ]}]})};
    }
    throw new Error("Unexpected FPMA endpoint");
  };
  const result = await getRegionalCommodityPrices({
    country:"Nigeria",fetchImpl,now:() => new Date("2026-12-11T12:00:00.000Z")
  });
  const rice = result.commodities.find(item=>item.id==="rice");
  assert.equal(rice.records.length,1);
  assert.equal(rice.records[0].price,100);
  assert.equal(rice.records[0].date,"2026-12-10");
  assert.equal(rice.records[0].source,"National Statistics Office");
  assert.deepEqual(rice.records[0].history,[{date:"2026-12-10",price:100}]);
});

test("global adapter excludes future-dated and malformed observations", async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if(parsed.pathname.endsWith("/FpmaSerieInternational/")) {
      return {ok:true,json:async()=>({results:[{
        uuid:"global-rice-date-check",commodity:"Rice",currency:"USD",
        market:"Export",measure_unit_label:"tonne",periodicity:[{period:"monthly"}]
      }]})};
    }
    if(parsed.pathname.endsWith("/FpmaSeriePrice/")) {
      return {ok:true,json:async()=>({results:[{uuid:"global-rice-date-check",datapoints:[
        {date:"2026-12-10",price_value:100,price_value_dollar:100},
        {date:"2026-12-12",price_value:999,price_value_dollar:999},
        {date:"2026-02-30",price_value:888,price_value_dollar:888}
      ]}]})};
    }
    throw new Error("Unexpected FPMA endpoint");
  };
  const result = await getGlobalCommodityPrices({
    fetchImpl,now:() => new Date("2026-12-11T12:00:00.000Z")
  });
  const rice = result.commodities.find(item=>item.id==="rice");
  assert.equal(rice.records.length,1);
  assert.equal(rice.records[0].date,"2026-12-10");
  assert.equal(rice.records[0].priceUSD,100);
  assert.deepEqual(rice.records[0].history,[{date:"2026-12-10",priceUSD:100}]);
});

test("FX conversion rejects missing, malformed and future-dated reference timestamps", async () => {
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toUTCString();
  const input = {commodities:[{id:"rice",records:[{price:1200,currency:"NGN"}]}]};
  const result = await convertRegionalPricesToCurrency(input,"CAD",{
    fetchImpl:async()=>({ok:true,json:async()=>({
      result:"success",time_last_update_utc:futureDate,rates:{CAD:0.001}
    })})
  });
  const record = result.commodities[0].records[0];
  assert.equal(result.fxStatus,"unavailable");
  assert.equal(record.price,1200);
  assert.equal(record.convertedPrice,null);
  assert.equal(record.fxDate,null);
});
