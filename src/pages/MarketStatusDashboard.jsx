import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { allMarkets } from "../utils/contractHelpers";
import MarketCard from "../components/MarketCard";

const STATUS_LABELS = {
  open: "Open",
  closed: "Closed",
  resolved: "Resolved",
};

export default function MarketStatusDashboard() {
  const { status: statusSlug } = useParams();
  const navigate = useNavigate();
  const targetStatus = STATUS_LABELS[String(statusSlug || "").toLowerCase()];
  const [markets, setMarkets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  const loadMarkets = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setLoading(true);
    setError("");
    try {
      const nextMarkets = await allMarkets();
      if (requestId === requestSequence.current) setMarkets(nextMarkets);
    } catch (loadError) {
      console.error("Failed to load status dashboard markets:", loadError);
      if (requestId === requestSequence.current) {
        setError(loadError?.shortMessage || loadError?.message || "Unable to load markets. Check the BNB Testnet RPC and factory configuration.");
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMarkets();
  }, [loadMarkets]);

  const visibleMarkets = useMemo(
    () => markets.filter((market) => market.status === targetStatus),
    [markets, targetStatus]
  );

  if (!targetStatus) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 text-white sm:px-6">
        <button onClick={() => navigate("/")} className="rounded-lg border border-apmGold/40 px-4 py-2 text-sm font-semibold text-apmGold">
          ← Back to Main Dashboard
        </button>
        <p className="mt-5 text-red-200">Unknown market dashboard.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 text-white sm:px-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="rounded-lg border border-apmGold/40 bg-apmGold/5 px-4 py-2 text-sm font-semibold text-apmGold transition hover:bg-apmGold/10"
        >
          ← Back to Main Dashboard
        </button>
        <button
          type="button"
          onClick={loadMarkets}
          disabled={loading}
          className="rounded-xl border border-apmGold/45 bg-apmGold/[.07] px-4 py-2.5 text-sm font-bold text-apmGold transition hover:bg-apmGold/15 disabled:opacity-50"
        >
          {loading ? "Refreshing…" : "↻ Refresh markets"}
        </button>
      </div>

      <section className="mb-7 rounded-2xl border border-white/10 bg-white/[.025] p-5 sm:p-7">
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-white/45">APM MARKET LIFECYCLE</p>
        <h1 className="mt-2 text-2xl font-extrabold text-apmGold sm:text-3xl">{targetStatus} Markets</h1>
        <p className="mt-2 text-sm text-white/55">
          {targetStatus === "Open" && "Markets that are currently accepting new YES or NO positions."}
          {targetStatus === "Closed" && "Markets whose staking deadline has passed and are awaiting resolution."}
          {targetStatus === "Resolved" && "Markets with a completed outcome or an approved refund resolution."}
        </p>
        <p className="mt-4 text-sm text-white/65">
          {loading ? "Checking on-chain market status…" : `${visibleMarkets.length} ${targetStatus.toLowerCase()} market(s)`}
        </p>
      </section>

      {error && (
        <div role="alert" className="mb-5 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">
          {error}
          <button onClick={loadMarkets} className="ml-3 underline">Try again</button>
        </div>
      )}

      {loading ? (
        <p className="py-12 text-center text-white/55">Loading markets from BNB Testnet…</p>
      ) : visibleMarkets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 p-10 text-center text-white/55">
          No {targetStatus.toLowerCase()} markets found.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {visibleMarkets.map((market) => <MarketCard key={market.id} market={market} />)}
        </div>
      )}
    </main>
  );
}
