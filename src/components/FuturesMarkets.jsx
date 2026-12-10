import React, { useCallback, useEffect, useState } from "react";
import { authApi } from "../utils/authApi";

const FALLBACK_MESSAGE = {
  title: "Predictions Temporarily Unavailable",
  message: "We cannot verify a reliable market price at this time. Predictions for this market are temporarily disabled. Please check again later."
};
const APPROVED_MARKETS = [
  { id: "gold", label: "Gold", exchange: "COMEX", exchangeProduct: "Gold Futures", instrument: "GC (COMEX Gold Futures root; active contract unverified)", exchangeTimeZone: "America/Chicago" },
  { id: "silver", label: "Silver", exchange: "COMEX", exchangeProduct: "Silver Futures", instrument: "SI (COMEX Silver Futures root; active contract unverified)", exchangeTimeZone: "America/Chicago" },
  { id: "brent", label: "Brent Crude Oil", exchange: "ICE Futures Europe", exchangeProduct: "Brent Crude Futures", instrument: "BRN (ICE Brent Futures logical root; active contract unverified)", exchangeTimeZone: "Europe/London" },
  { id: "wti", label: "WTI Crude Oil", exchange: "NYMEX", exchangeProduct: "WTI Crude Oil Futures", instrument: "CL (NYMEX WTI Futures root; active contract unverified)", exchangeTimeZone: "America/Chicago" }
];

function isSafeCatalog(result) {
  if (result?.status !== "catalog_only" || !Array.isArray(result.markets)) return false;
  if (result.markets.length !== APPROVED_MARKETS.length) return false;
  if (typeof result.message?.title !== "string" || typeof result.message?.message !== "string") return false;
  return APPROVED_MARKETS.every((expected, index) => {
    const market = result.markets[index];
    return market &&
      Object.entries(expected).every(([key, value]) => market[key] === value) &&
      market.available === false &&
      market.tradable === false &&
      market.reason === "live_provider_and_official_calendar_not_configured" &&
      !Object.prototype.hasOwnProperty.call(market, "price");
  });
};

export default function FuturesMarkets() {
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await authApi.futuresCatalog();
      if (!isSafeCatalog(result)) {
        throw new Error("The futures catalog response failed its safety checks. Predictions remain unavailable.");
      }
      setCatalog(result);
    } catch (err) {
      setError(err?.message || "Futures market information is temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const message = catalog?.message || FALLBACK_MESSAGE;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.2em] text-apmGold">PHASE 4 · EXCHANGE FUTURES</p>
          <h3 className="mt-1 text-lg font-bold text-white">Approved Futures Markets</h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-white/50">
            Gold, silver and crude-oil futures are listed separately from APM's FAO agricultural price intelligence and existing BNB Testnet prediction markets.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-apmGold/30 px-3 py-2 text-xs font-semibold text-apmGold transition hover:bg-apmGold/10 disabled:opacity-50">
          {loading ? "Checking…" : "Refresh catalog"}
        </button>
      </div>

      {loading && !catalog && <p role="status" className="rounded-xl border border-white/10 p-4 text-sm text-white/50">Checking the approved futures catalog…</p>}
      {error && <p role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 p-4 text-xs leading-5 text-red-100">{error}</p>}

      {catalog && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {catalog.markets.map(market => (
              <article key={market.id} className="rounded-xl border border-apmGold/20 bg-gradient-to-br from-[#211b0a] via-[#171710] to-[#10151b] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-white">{market.label}</h4>
                    <p className="mt-1 text-[11px] text-white/45">{market.exchange} · {market.exchangeProduct}</p>
                  </div>
                  <span className="rounded-full border border-apmGold/25 bg-apmGold/10 px-2.5 py-1 text-[9px] font-bold text-apmGold">
                    Temporarily unavailable
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[10px]">
                  <div><p className="text-white/35">Instrument</p><p className="mt-1 font-semibold text-white/75">{market.instrument}</p></div>
                  <div><p className="text-white/35">Exchange timezone</p><p className="mt-1 break-all font-semibold text-white/75">{market.exchangeTimeZone}</p></div>
                </div>
                <p className="mt-3 text-[11px] leading-5 text-white/50">{message.message}</p>
                <p className="mt-2 text-[9px] text-white/30">No live price is published and predictions are disabled until provider data and the official exchange calendar are verified.</p>
              </article>
            ))}
          </div>
          <p className="text-[10px] leading-5 text-white/35">
            This catalog is informational only. It does not create a prediction market, accept stakes, or change existing APM smart-contract behavior.
          </p>
        </>
      )}
    </section>
  );
}
