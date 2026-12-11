import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { allMarkets, getUserDashboard } from "../utils/contractHelpers";
import { authApi } from "../utils/authApi";
import MarketCard from "../components/MarketCard";
import CreateMarket from "../components/CreateMarket";
import APMNavigationDashboard from "../components/APMNavigationDashboard";

const compact = value => new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value || 0);

function StatCard({ label, value, hint, accent = "green" }) {
  const accentStyles = accent === "gold"
    ? "border-apmGold/25 from-[#211b0a] via-[#171710] to-[#10151b]"
    : "border-apmGreen/25 from-[#102319] via-[#101a1a] to-[#10151b]";
  return <div className={`group relative overflow-hidden rounded-2xl border bg-gradient-to-br p-4 shadow-[0_14px_34px_rgba(0,0,0,.18)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_40px_rgba(0,0,0,.28)] sm:p-5 ${accentStyles}`}>
    <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/[.035] blur-2xl transition duration-300 group-hover:bg-white/[.07]" />
    <p className="relative text-[10px] font-bold uppercase tracking-[.16em] text-white/55 sm:text-xs">{label}</p>
    <p className={`relative mt-2 text-2xl font-extrabold sm:text-3xl ${accent === "gold" ? "text-apmGold" : "text-apmGreen"}`}>{value}</p>
    {hint && <p className="relative mt-1 text-[11px] text-white/45">{hint}</p>}
  </div>;
}

export default function Home({ account, navigationOpen = false, navigationSearch = "", onCloseNavigation, onLogout }) {
  const navigate = useNavigate();
  const [markets, setMarkets] = useState([]);
  const [dashboard, setDashboard] = useState({ positions: [], createdMarkets: [], activity: [], totalStaked: 0, claimableCount: 0, warnings: { positions: [], createdMarkets: [], activity: null, activityLookbackLimited: false } });
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [error, setError] = useState("");
  const [dashboardError, setDashboardError] = useState("");
  const [filter, setFilter] = useState("All");
  const dashboardRequest = useRef(0);
  const marketsRequest = useRef(0);

  const fetchMarkets = useCallback(async () => {
    const requestId = ++marketsRequest.current;
    setLoading(true); setError("");
    try {
      const result = await allMarkets();
      if (requestId === marketsRequest.current) setMarkets(result);
    } catch (err) {
      console.error("Failed to fetch markets:", err);
      if (requestId === marketsRequest.current) setError(err?.shortMessage || err?.message || "Unable to load markets. Check the public BNB Testnet RPC and Market Factory address.");
    } finally {
      if (requestId === marketsRequest.current) setLoading(false);
    }
  }, []);

  const fetchDashboard = useCallback(async () => {
    const requestId = ++dashboardRequest.current;
    setDashboard({ positions: [], createdMarkets: [], activity: [], totalStaked: 0, claimableCount: 0, warnings: { positions: [], createdMarkets: [], activity: null, activityLookbackLimited: false } });
    setProfile(null);
    setDashboardLoading(true); setDashboardError("");
    try {
      const [profileResult, walletResult] = await Promise.allSettled([
        authApi.me(),
        account ? getUserDashboard(account) : Promise.resolve(null)
      ]);
      if (requestId !== dashboardRequest.current) return;
      setProfile(profileResult.status === "fulfilled" ? profileResult.value.user : null);
      if (account && walletResult.status === "fulfilled" && walletResult.value) setDashboard(walletResult.value);
      else setDashboard({ positions: [], createdMarkets: [], activity: [], totalStaked: 0, claimableCount: 0, warnings: { positions: [], createdMarkets: [], activity: null, activityLookbackLimited: false } });
      if (account && walletResult.status === "rejected") throw walletResult.reason;
    } catch (err) {
      console.error("Dashboard data:", err);
      if (requestId === dashboardRequest.current) setDashboardError(err?.message || "Could not load on-chain account activity.");
    } finally { if (requestId === dashboardRequest.current) setDashboardLoading(false); }
  }, [account]);

  useEffect(() => { fetchMarkets(); }, [fetchMarkets]);
  useEffect(() => { fetchDashboard(); }, [fetchDashboard]);

  const filteredMarkets = filter === "All" ? markets : markets.filter(market => market.status.toLowerCase() === filter.toLowerCase());
  const displayName = profile?.fullName || (account ? "Wallet user" : "APM member");

  if (navigationOpen) return <APMNavigationDashboard account={account} profile={profile} onProfileUpdated={setProfile} markets={markets} initialSearch={navigationSearch} onClose={onCloseNavigation} onLogout={onLogout} />;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 text-white sm:px-6 sm:py-8">
      <section className="mb-6 rounded-2xl border border-white/10 bg-white/[0.025] p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-white/45">MARKET STATUS</p><p className="mt-1 text-xs text-white/40">Open a dedicated dashboard for each market lifecycle status.</p></div>
          <div className="flex flex-wrap gap-2">{["All", "Open", "Closed", "Resolved"].map(value => <button key={value} onClick={() => value === "All" ? setFilter("All") : navigate(`/markets/${value.toLowerCase()}`)} aria-pressed={value === "All" && filter === "All"} className={`rounded-xl px-4 py-2.5 text-xs font-bold transition duration-200 ${value === "All" && filter === "All" ? "border border-apmGold/50 bg-apmGold/10 text-apmGold shadow-[0_0_18px_rgba(255,215,0,.08)]" : "border border-white/10 bg-darkBg/60 text-white/65 hover:border-apmGreen/40 hover:text-apmGreen"}`}>{value}</button>)}</div>
        </div>
      </section>

      <section className="mb-7">
        <CreateMarket onCreated={fetchMarkets} />
      </section>

      <section className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Available markets" value={markets.length} hint="On BNB Testnet" accent="green" />
        <StatCard label="My positions" value={dashboard.positions.length} hint="Wallet-linked predictions" accent="gold" />
        <StatCard label="Claimable rewards" value={dashboard.claimableCount} hint="Resolved positions awaiting claim" accent="gold" />
        <StatCard label="Total stake" value={compact(dashboard.totalStaked) + " APM"} hint="Across your current positions" accent="green" />
      </section>

      {dashboardError && <div role="alert" className="mb-5 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">{dashboardError}</div>}

      {dashboard.warnings?.positions?.length > 0 && <div role="status" className="mb-4 rounded-xl border border-yellow-400/25 bg-yellow-500/10 p-3 text-xs text-yellow-100">Some market positions could not be verified from the blockchain. The positions shown below are partial; an empty list does not mean you have no positions.</div>}
      {dashboard.warnings?.createdMarkets?.length > 0 && <div role="status" className="mb-4 rounded-xl border border-yellow-400/25 bg-yellow-500/10 p-3 text-xs text-yellow-100">Some created markets could not be loaded. The list below may be incomplete.</div>}
      <section className="mb-8 grid gap-5 lg:grid-cols-2">
        <div className="group relative overflow-hidden rounded-2xl border border-apmGreen/25 bg-gradient-to-br from-[#102319] via-[#101a1a] to-[#10151b] p-4 shadow-[0_14px_34px_rgba(0,0,0,.18)] transition duration-300 hover:-translate-y-1 hover:border-apmGreen/40 hover:shadow-[0_18px_40px_rgba(0,0,0,.28)] sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/[.035] blur-2xl" />
          <div className="relative mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-bold text-apmGreen">My Predictions</h2><span className="text-xs text-white/40">{dashboard.positions.length} positions</span></div>
          {!account ? <div className="rounded-xl border border-dashed border-apmGreen/30 bg-apmGreen/5 p-5 text-sm text-white/60">Your email account is active. Connect a wallet to see your on-chain predictions and stake APM tokens.</div> : dashboardLoading ? <p className="text-sm text-white/45">Loading your positions…</p> : dashboard.positions.length === 0 ? <p className="text-sm text-white/45">No prediction positions found for this wallet yet.</p> : <div className="space-y-3">{dashboard.positions.map(position => <div key={position.id} className="rounded-xl border border-white/10 p-3"><p className="text-sm font-semibold">{position.question}</p><div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-white/55"><span>YES: {compact(position.yesStake)} APM · NO: {compact(position.noStake)} APM</span><span className="text-apmGold">{position.status}{position.claimable ? " · Claim available" : (position.status === "Resolved" && !position.hasClaimed ? " · No winning claim" : "")}</span></div></div>)}</div>}
        </div>
        <div className="group relative overflow-hidden rounded-2xl border border-apmGold/25 bg-gradient-to-br from-[#211b0a] via-[#171710] to-[#10151b] p-4 shadow-[0_14px_34px_rgba(0,0,0,.18)] transition duration-300 hover:-translate-y-1 hover:border-apmGold/40 hover:shadow-[0_18px_40px_rgba(0,0,0,.28)] sm:p-5">
          <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/[.035] blur-2xl" />
          <div className="relative mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-bold text-apmGold">My Created Markets</h2><span className="text-xs text-white/40">{dashboard.createdMarkets.length} markets</span></div>
          {!account ? <p className="text-sm text-white/45">Connect your wallet to view markets created by your address.</p> : dashboard.createdMarkets.length === 0 ? <p className="text-sm text-white/45">You have not created a market with this wallet yet.</p> : <div className="space-y-3">{dashboard.createdMarkets.map(market => <div key={market.id} className="rounded-xl border border-white/10 p-3"><p className="text-sm font-semibold">{market.question}</p><p className="mt-1 text-xs text-white/45">{market.status} · {compact(market.totalLiquidity)} APM liquidity</p></div>)}</div>}
        </div>
      </section>

      <section className="group relative mb-8 overflow-hidden rounded-2xl border border-apmGreen/25 bg-gradient-to-br from-[#102319] via-[#101a1a] to-[#10151b] p-4 shadow-[0_14px_34px_rgba(0,0,0,.18)] transition duration-300 hover:border-apmGreen/40 hover:shadow-[0_18px_40px_rgba(0,0,0,.28)] sm:p-5">
        <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/[.035] blur-2xl" />
        <div className="relative mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-apmGreen">Recent Transactions</h2><span className="text-xs text-white/40">Latest on-chain activity</span></div>
        {!account ? <p className="text-sm text-white/45">Connect a wallet to view your transaction history.</p> : <>{dashboard.warnings?.activityLookbackLimited && <p className="mb-2 text-xs text-yellow-100">Showing activity within the configured recent block window; older transactions may not appear.</p>}{dashboard.warnings?.activity && <p role="status" className="mb-2 text-xs text-yellow-100">{dashboard.warnings.activity}</p>}{dashboard.activity.length === 0 ? <p className="text-sm text-white/45">{dashboard.warnings?.activity ? "No complete transaction result is available because some history could not be verified." : "No stake or reward transactions found for this wallet."}</p> : <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead className="text-xs text-white/40"><tr><th className="pb-3 pr-3 font-medium">Activity</th><th className="pb-3 pr-3 font-medium">Market</th><th className="pb-3 pr-3 font-medium">Amount</th><th className="pb-3 font-medium">Transaction</th></tr></thead><tbody>{dashboard.activity.map(item => <tr key={item.id} className="border-t border-white/10"><td className="py-3 pr-3 text-apmGreen">{item.type}</td><td className="max-w-[220px] truncate py-3 pr-3">{item.market}</td><td className="py-3 pr-3">{compact(item.amount)} APM</td><td className="py-3"><a className="text-apmGold hover:underline" href={`https://testnet.bscscan.com/tx/${item.txHash}`} target="_blank" rel="noreferrer">{item.txHash.slice(0, 8)}…</a></td></tr>)}</tbody></table></div>}</>}
      </section>

      <section className="group relative mb-8 overflow-hidden rounded-2xl border border-apmGold/25 bg-gradient-to-br from-[#211b0a] via-[#171710] to-[#10151b] p-4 shadow-[0_14px_34px_rgba(0,0,0,.18)] transition duration-300 hover:border-apmGold/40 hover:shadow-[0_18px_40px_rgba(0,0,0,.28)] sm:p-5">
        <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-white/[.035] blur-2xl" />
        <div className="relative mb-5 flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-xl font-bold text-apmGold">Prediction Markets</h2><p className="mt-1 text-sm text-white/55">Explore live markets on BNB Testnet.</p></div><button onClick={fetchMarkets} disabled={loading} className="rounded-xl border border-apmGold/45 bg-apmGold/[.07] px-4 py-2.5 text-sm font-bold text-apmGold transition hover:bg-apmGold/15 hover:shadow-[0_0_18px_rgba(255,215,0,.08)] disabled:cursor-not-allowed disabled:opacity-50">{loading ? "Refreshing…" : "↻ Refresh markets"}</button></div>
        {loading ? <p className="py-10 text-center text-white/60">Loading markets from BNB Testnet…</p> : error ? <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 p-5 text-red-100"><p>{error}</p><button onClick={fetchMarkets} className="mt-3 underline">Try again</button></div> : filteredMarkets.length === 0 ? <p className="py-10 text-center text-white/60">No markets found.</p> : <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">{filteredMarkets.map(market => <MarketCard key={market.id} market={market} />)}</div>}
      </section>
    </main>
  );
}
