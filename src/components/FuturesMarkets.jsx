import React, { useCallback, useEffect, useState } from "react";
import { authApi } from "../utils/authApi";

const FALLBACK_MESSAGE = {
  title: "Predictions Temporarily Unavailable",
  message: "We cannot verify a reliable market price at this time. Predictions for this market are temporarily disabled. Please check again later."
};
const APPROVED_MARKET_IDS = ["gold", "silver", "brent", "wti"];

function isSafeCatalog(result) {
  if (result?.status !== "catalog_only" || !Array.isArray(result.markets)) return false;
  if (result.markets.length !== APPROVED_MARKET_IDS.length) return false;
  if (!APPROVED_MARKET_IDS.every((id, index) => result.markets[index]?.id === id)) return false;
  return result.markets.every(market =>
    market &&
    typeof market.label === "string" &&
    typeof market.exchange === "string" &&
    typeof market.exchangeProduct === "string" &&
    typeof market.instrument === "string" &&
    typeof market.exchangeTimeZone === "string" &&
    market.available === false &&
    market.tradable === false &&
    !Object.prototype.hasOwnProperty.call(market, "price")
  );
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
