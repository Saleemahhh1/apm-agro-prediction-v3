import React, { useEffect, useMemo, useRef, useState } from "react";
import { authApi } from "../utils/authApi";
import RegionalCommodityPrices from "./RegionalCommodityPrices";
import GlobalCommodityPrices from "./GlobalCommodityPrices";
import FuturesMarkets from "./FuturesMarkets";
import WalletSecurityCenter from "./WalletSecurityCenter";
import AIHelper from "./aiHelper";

function AccountDeletionPanel() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const submit = async event => {
    event.preventDefault(); setError(""); setNotice("");
    if (confirmation !== "DELETE MY APM ACCOUNT") {
      setError("The confirmation phrase does not match."); return;
    }
    const approved = window.confirm("Final warning: deleting your APM account removes your app account data. It does not delete your blockchain wallet or recover your funds. Have you secured your wallet recovery phrase and moved any assets if needed?");
    if (!approved) return;
    setBusy(true);
    try {
      const result = await authApi.deleteAccount({ password, confirmation });
      setNotice(result.message || "APM account deleted.");
      setPassword("");
      window.setTimeout(() => { window.location.assign("/"); }, 1800);
    } catch (err) { setError(err.message || "Account deletion failed."); }
    finally { setBusy(false); }
  };

  return <div className="mt-5 rounded-xl border border-red-400/25 bg-red-950/15 p-4 sm:p-5">
    <h3 className="text-sm font-bold text-red-200">Delete APM account</h3>
    <p className="mt-2 text-xs leading-5 text-white/65">This permanently deletes your APM app account and its saved profile/watchlist data. It does not delete your self-custody wallet, reverse blockchain transactions, or recover assets. Make sure you have safely backed up your recovery phrase offline and secured any funds before proceeding. Never enter your seed phrase or private key into APM.</p>
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:max-w-lg">
      <label className="text-xs text-white/65">Current APM account password<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#080d17] px-3 py-2.5 text-sm text-white" /></label>
      <label className="text-xs text-white/65">Type <strong className="text-red-200">DELETE MY APM ACCOUNT</strong> to confirm<input required value={confirmation} onChange={event => setConfirmation(event.target.value)} className="mt-1.5 w-full rounded-lg border border-red-400/20 bg-[#080d17] px-3 py-2.5 text-sm text-white" /></label>
      <button disabled={busy || !password || confirmation !== "DELETE MY APM ACCOUNT"} className="rounded-lg border border-red-400/40 bg-red-500/10 px-4 py-3 text-xs font-bold text-red-200 disabled:opacity-40">{busy ? "Deleting account…" : "Permanently delete APM account"}</button>
    </form>
    {notice && <p role="status" className="mt-3 text-xs text-green-200">{notice}</p>}
    {error && <p role="alert" className="mt-3 text-xs text-red-200">{error}</p>}
  </div>;
}

function PasswordChangePanel() {
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const requestCode = async () => {
    setBusy(true); setError(""); setNotice("");
    try { const result = await authApi.requestPasswordChangeCode(); setSent(true); setNotice(result.message || "Verification code sent to your email."); }
    catch (err) { setError(err.message || "Could not send verification code."); }
    finally { setBusy(false); }
  };

  const submit = async event => {
    event.preventDefault(); setError(""); setNotice("");
    if (newPassword !== confirmPassword) { setError("The new passwords do not match."); return; }
    setBusy(true);
    try { const result = await authApi.confirmPasswordChange({ code, newPassword }); setNotice(result.message || "Password changed. Sign in again."); setCode(""); setNewPassword(""); setConfirmPassword(""); setSent(false); }
    catch (err) { setError(err.message || "Password could not be changed."); }
    finally { setBusy(false); }
  };

  return <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-4 sm:p-5">
    <h3 className="text-sm font-bold text-white">Change APM account password</h3>
    <p className="mt-1 text-xs leading-5 text-white/50">We will send a one-time six-digit code to your registered email. The code expires after 10 minutes and is limited to five incorrect attempts.</p>
    <button type="button" onClick={requestCode} disabled={busy} className="mt-3 rounded-lg border border-apmGold/40 px-4 py-2.5 text-xs font-bold text-apmGold hover:bg-apmGold/10 disabled:opacity-50">{busy ? "Please wait…" : sent ? "Resend verification code" : "Send email verification code"}</button>
    {sent && <form onSubmit={submit} className="mt-4 grid gap-3 sm:max-w-lg">
      <label className="text-xs text-white/65">Six-digit email code<input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#080d17] px-3 py-2.5 font-mono text-sm text-white" /></label>
      <label className="text-xs text-white/65">New password (at least 10 characters)<input required type="password" minLength={10} maxLength={72} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#080d17] px-3 py-2.5 text-sm text-white" /></label>
      <label className="text-xs text-white/65">Confirm new password<input required type="password" minLength={10} maxLength={72} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#080d17] px-3 py-2.5 text-sm text-white" /></label>
      <button disabled={busy || code.length !== 6 || newPassword.length < 10 || !confirmPassword} className="rounded-lg bg-apmGreen px-4 py-3 text-xs font-bold text-[#07120c] disabled:opacity-50">{busy ? "Verifying…" : "Verify code & change password"}</button>
    </form>}
    {notice && <p role="status" className="mt-3 text-xs text-green-200">{notice}</p>}
    {error && <p role="alert" className="mt-3 text-xs text-red-200">{error}</p>}
  </div>;
}

const ITEMS = [
  { id: "profile", title: "My Profile", description: "Your personal and account information", icon: "👤" },
  { id: "regional", title: "Current Commodity Price", description: "Regional commodity prices and market observations", icon: "🌾" },
  { id: "global", title: "Global Commodity Benchmark", description: "International commodity benchmarks", icon: "🌍" },
  { id: "futures", title: "Exchange Futures Markets", description: "Gold, silver and crude-oil futures with verified availability", icon: "📈" },
  { id: "ai", title: "AI Assistant", description: "Agricultural market questions and insights", icon: "✦" },
  { id: "watchlist", title: "Watchlist", description: "Keep track of favorite commodities and markets", icon: "☆" },
  { id: "leaderboard", title: "Leaderboard & Achievements", description: "Daily and weekly rankings, levels and prediction badges", icon: "🏆" },
  { id: "explorer", title: "Explorer", description: "Check blockchain transaction status", icon: "⌕" },
  { id: "wallet-security", title: "Wallet Ownership & Recovery", description: "Verify wallet ownership safely and review recovery guidance", icon: "🛡️" },
  { id: "private", title: "Account & Private", description: "Password management, account privacy and deletion controls", icon: "🔐" },
  { id: "notifications", title: "Notifications & Alerts", description: "Your market and account alert preferences", icon: "🔔" },
];

function LeaderboardPanel({ account, profile }) {
  const [data, setData] = useState(null);
  const [period, setPeriod] = useState("daily");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true); setError("");
    try { setData(await authApi.getLeaderboard()); }
    catch (err) { setError(err.message || "Verified leaderboard data is not available yet."); }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);
  const wallet = String(profile?.walletAddress || account || "").toLowerCase();
  const myProfile = data?.profiles?.find(row => row.walletAddress === wallet);
  const rows = period === "daily" ? data?.daily : data?.sevenDays;

  const tierStyle = tier => tier === "Gold"
    ? "border-apmGold/35 bg-apmGold/10 text-apmGold"
    : tier === "Silver" ? "border-slate-300/25 bg-slate-300/10 text-slate-200"
    : tier === "Bronze" ? "border-orange-400/25 bg-orange-400/10 text-orange-200"
    : "border-white/10 bg-white/5 text-white/50";

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-sm text-white/65">Rankings are calculated from resolved on-chain predictions. Stake size does not increase points.</p><p className="mt-1 text-[11px] text-white/35">Only email-verified APM accounts with a linked wallet are eligible.</p></div>
      <button onClick={() => void load()} disabled={loading} className="rounded-lg border border-apmGold/40 px-4 py-2 text-xs font-bold text-apmGold disabled:opacity-50">{loading ? "Updating…" : "Refresh rankings"}</button>
    </div>
    {error && <div role="status" className="rounded-xl border border-apmGold/20 bg-apmGold/[.05] p-4 text-sm leading-6 text-white/65">{error} Rankings will appear after the BNB Chain indexer is configured and verified. No sample or fabricated rankings are displayed.</div>}
    {loading && !data && <p className="rounded-xl border border-white/10 p-5 text-sm text-white/50">Checking verified BNB Chain results…</p>}
    {data && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-[10px] uppercase tracking-wider text-white/40">Markets indexed</p><p className="mt-1 text-xl font-bold text-white">{data.marketCount}</p></div>
        <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-[10px] uppercase tracking-wider text-white/40">Chain</p><p className="mt-1 text-xl font-bold text-white">BNB · {data.chainId}</p></div>
        <div className="rounded-xl border border-white/10 bg-black/20 p-3"><p className="text-[10px] uppercase tracking-wider text-white/40">Updated</p><p className="mt-1 text-sm font-semibold text-white">{data.generatedAt ? new Date(data.generatedAt).toLocaleString() : "—"}</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setPeriod("daily")} aria-pressed={period === "daily"} className={`rounded-lg border px-4 py-2 text-xs font-bold ${period === "daily" ? "border-apmGold/50 bg-apmGold/10 text-apmGold" : "border-white/10 text-white/55"}`}>Today</button>
        <button onClick={() => setPeriod("sevenDays")} aria-pressed={period === "sevenDays"} className={`rounded-lg border px-4 py-2 text-xs font-bold ${period === "sevenDays" ? "border-apmGold/50 bg-apmGold/10 text-apmGold" : "border-white/10 text-white/55"}`}>Past 7 days</button>
      </div>
      {rows?.length ? <div className="overflow-x-auto rounded-xl border border-white/10"><table className="w-full min-w-[520px] text-left text-sm"><thead className="bg-white/[.035] text-[10px] uppercase tracking-wider text-white/40"><tr><th className="p-3">Rank</th><th className="p-3">Member</th><th className="p-3">Points</th><th className="p-3">Correct</th><th className="p-3">Accuracy</th><th className="p-3">Level</th></tr></thead><tbody>{rows.map(row => <tr key={row.walletAddress} className="border-t border-white/10"><td className="p-3 font-bold text-apmGold">#{row.rank}</td><td className="p-3 font-semibold text-white">{row.displayName}</td><td className="p-3">{row.points}</td><td className="p-3">{row.correct}</td><td className="p-3">{row.accuracy}%</td><td className="p-3"><span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${tierStyle(row.tier)}`}>{row.tier}</span></td></tr>)}</tbody></table></div> : <p className="rounded-xl border border-dashed border-white/15 p-5 text-sm text-white/45">No resolved eligible predictions in this period yet.</p>}
      <div className="rounded-xl border border-apmGold/20 bg-apmGold/[.04] p-4">
        <h3 className="text-sm font-bold text-apmGold">My Leaderboard Profile</h3>
        {!wallet ? <p className="mt-2 text-xs leading-5 text-white/55">Connect and link your wallet to your verified APM account to view your achievements.</p>
          : !myProfile ? <p className="mt-2 text-xs leading-5 text-white/55">No eligible resolved predictions found for this linked wallet yet.</p>
          : <><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{[["All-time rank", "#" + myProfile.rank],["Points",myProfile.points],["Correct",myProfile.correct],["Accuracy",myProfile.accuracy + "%"]].map(([label,value])=><div key={label} className="rounded-lg border border-white/10 bg-black/20 p-3"><p className="text-[10px] text-white/40">{label}</p><p className="mt-1 text-lg font-bold text-white">{value}</p></div>)}</div><div className="mt-3 flex flex-wrap gap-2">{myProfile.badges.map(badge=><span key={badge} className="rounded-full border border-apmGold/25 bg-apmGold/10 px-3 py-1.5 text-[10px] font-semibold text-apmGold">🏅 {badge}</span>)}</div><div className="mt-4"><h4 className="text-xs font-bold text-white/70">Ranking history · last 30 days</h4>{myProfile.rankingHistory?.length ? <div className="mt-2 flex flex-wrap gap-2">{myProfile.rankingHistory.slice(-7).reverse().map(point=><span key={point.date} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[10px] text-white/60">{point.date} · <strong className="text-apmGold">#{point.rank}</strong></span>)}</div> : <p className="mt-2 text-[11px] text-white/40">No ranking history has been recorded yet.</p>}</div></>}
      </div>
      <p className="text-[10px] leading-5 text-white/35">Scoring: 10 points per correct resolved prediction. Predictions on both outcomes of the same market are excluded. Refunded markets are excluded. Tiers: Gold top 3, Silver ranks 4–10, Bronze ranks 11–25.</p>
    </>}
  </div>;
}

function ProfilePanel({ profile, account, onOpenLogout }) {
  const fields = [
    ["Full name", profile?.fullName],
    ["Email address", profile?.email],
    ["Phone number", profile?.phoneNumber],
    ["Country", profile?.country],
    ["Region / State", profile?.state],
    ["Postal code", profile?.postalCode],
    ["Connected wallet", profile?.walletAddress || account],
    ["Preferred currency", profile?.currencyCode ? `${profile.currencyCode} (${profile.currencySymbol || ""})` : null],
    ["Email verification", profile?.email ? (profile.emailVerified ? "Verified" : "Not verified") : null],
    ["APM account ID", profile?.id],
    ["Accepted terms version", profile?.acceptedTermsVersion]
  ];

  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map(([label, value]) =>
        <div key={label} className="rounded-xl border border-white/10 bg-black/20 p-4">
          <p className="text-[10px] uppercase tracking-wider text-white/40">{label}</p>
          <p className="mt-2 break-all text-sm font-semibold text-white">{value || "Not provided / not connected"}</p>
        </div>
      )}
    </div>
    <div className="rounded-2xl border border-red-400/20 bg-red-950/10 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-red-200">Logout from APM</h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-white/55">Open the secure logout screen to review what happens before signing out and disconnecting your wallet.</p>
        </div>
        <button type="button" onClick={onOpenLogout} className="shrink-0 rounded-xl border border-red-400/40 bg-red-500/10 px-5 py-3 text-sm font-bold text-red-200 transition hover:bg-red-500/15">Open Logout dashboard</button>
      </div>
    </div>
  </div>;
}

function LogoutDashboard({ onConfirm, onCancel }) {
  return <div className="mx-auto max-w-2xl space-y-5">
    <div className="rounded-2xl border border-red-400/25 bg-red-950/15 p-5 sm:p-7">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-red-300/25 bg-red-400/10 text-2xl text-red-200">↪</div>
      <p className="mt-5 text-[10px] font-bold uppercase tracking-[.2em] text-red-200">APM ACCOUNT SECURITY</p>
      <h3 className="mt-2 text-2xl font-extrabold text-white">Logout from APM?</h3>
      <p className="mt-3 text-sm leading-6 text-white/65">Please confirm that you want to end your APM session. When you confirm, APM will sign you out and automatically request disconnection of your connected wallet.</p>
      <div className="mt-4 rounded-xl border border-apmGold/20 bg-apmGold/[.05] p-4">
        <p className="text-xs font-bold text-apmGold">What happens next?</p>
        <ul className="mt-2 space-y-2 text-xs leading-5 text-white/65">
          <li>• Your APM login session will be ended.</li>
          <li>• Your connected wallet will be disconnected from the APM app.</li>
          <li>• The next time you use wallet features in APM, you will need to connect your wallet again.</li>
          <li>• Your wallet, blockchain assets and on-chain transactions will not be deleted or changed.</li>
        </ul>
      </div>
    </div>
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <button type="button" onClick={onCancel} className="rounded-xl border border-white/15 px-5 py-3 text-sm font-semibold text-white/70 hover:bg-white/5">Cancel · Stay signed in</button>
      <button type="button" onClick={onConfirm} className="rounded-xl border border-red-400/40 bg-red-500/15 px-5 py-3 text-sm font-bold text-red-200 hover:bg-red-500/25">Yes, logout & disconnect wallet</button>
    </div>
  </div>;
}

function WatchlistPanel({ account, profile, markets }) {
  // Prefer the authenticated APM account ID; wallet/email are only stable
  // fallbacks for device cache names. Never share a generic anonymous key.
  const identity = String(profile?.id || account || profile?.walletAddress || profile?.email || "").trim().toLowerCase();
  const storageKey = identity ? "apm-watchlist:" + identity : null;
  const requestSequence = useRef(0);
  const [saved, setSaved] = useState(() => {
    if (!storageKey) return [];
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(value) ? value.filter(entry => typeof entry === "string") : [];
    } catch { return []; }
  });
  const [item, setItem] = useState("");
  const [syncStatus, setSyncStatus] = useState("Checking account sync…");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const sequence = ++requestSequence.current;
    setBusy(false);
    setSaved(() => {
      if (!storageKey) return [];
      try {
        const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
        return Array.isArray(value) ? value.filter(entry => typeof entry === "string") : [];
      } catch { return []; }
    });
    if (!identity) {
      setSyncStatus("Connect or sign in to save a private watchlist");
      return () => { active = false; };
    }
    setBusy(true);
    authApi.getWatchlist().then(result => {
      if (!active || sequence !== requestSequence.current) return;
      const items = Array.isArray(result.items) ? result.items : [];
      setSaved(items);
      try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(items)); } catch { /* Account storage remains authoritative. */ }
      setSyncStatus("Synced with your APM account");
    }).catch(() => {
      if (active && sequence === requestSequence.current) setSyncStatus("Device-only mode · sign in to sync across devices");
    }).finally(() => {
      if (active && sequence === requestSequence.current) setBusy(false);
    });
    return () => { active = false; };
  }, [storageKey, identity]);

  const save = async next => {
    const sequence = ++requestSequence.current;
    setSaved(next);
    try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Continue with server save when available. */ }
    if (!identity) {
      setSyncStatus("Connect or sign in to sync this watchlist");
      return;
    }
    setBusy(true);
    try {
      const result = await authApi.updateWatchlist(next);
      if (sequence !== requestSequence.current) return;
      const serverItems = Array.isArray(result.items) ? result.items : next;
      setSaved(serverItems);
      try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(serverItems)); } catch { /* Server remains authoritative. */ }
      setSyncStatus("Synced with your APM account");
    } catch {
      if (sequence === requestSequence.current) setSyncStatus("Saved on this device only · sign in to sync across devices");
    } finally {
      if (sequence === requestSequence.current) setBusy(false);
    }
  };

  const add = event => {
    event.preventDefault();
    const value = item.trim();
    if (!value || saved.some(entry => entry.toLowerCase() === value.toLowerCase()) || saved.length >= 100) return;
    void save([...saved, value]); setItem("");
  };

  return <div className="space-y-4">
    <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
      <input value={item} onChange={event => setItem(event.target.value)} maxLength={120} placeholder="Add a commodity or prediction market to follow" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#080d17] px-4 py-3 text-sm text-white outline-none focus:border-apmGreen/50" />
      <button disabled={busy || !item.trim() || saved.length >= 100} className="rounded-xl bg-apmGreen px-5 py-3 text-sm font-bold text-[#07120c] disabled:opacity-50">{busy ? "Saving…" : "Add to watchlist"}</button>
    </form>
    {saved.length ? <div className="grid gap-2 sm:grid-cols-2">{saved.map(entry => <div key={entry} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-3"><span className="min-w-0 break-words text-sm text-white">{entry}</span><button disabled={busy} onClick={() => void save(saved.filter(value => value !== entry))} className="shrink-0 text-xs text-red-300 hover:text-red-200 disabled:opacity-50">Remove</button></div>)}</div> : <p className="rounded-xl border border-dashed border-white/15 p-5 text-sm text-white/45">Your watchlist is empty. Add commodities or prediction-market names to keep them here.</p>}
    <p role="status" className="text-[11px] leading-5 text-white/45">{syncStatus} · {saved.length}/100 items</p>
    {markets?.length > 0 && <div><h3 className="mb-2 text-sm font-semibold text-white/75">Available prediction markets</h3><div className="space-y-2">{markets.slice(0, 6).map(market => <button key={market.id} disabled={busy || !market.question || saved.includes(market.question)} onClick={() => { if (market.question && !saved.includes(market.question)) void save([...saved, market.question]); }} className="block w-full rounded-lg border border-white/10 p-3 text-left text-xs text-white/70 hover:border-apmGreen/40 disabled:opacity-40">＋ {market.question || "Prediction market"}</button>)}</div></div>}
  </div>;
}

function ExplorerPanel() {
  const [hash, setHash] = useState("");
  const [network, setNetwork] = useState("testnet");
  const validHash = /^0x[a-fA-F0-9]{64}$/.test(hash.trim());
  const base = network === "testnet" ? "https://testnet.bscscan.com/tx/" : "https://bscscan.com/tx/";
  return <div className="max-w-2xl space-y-4">
    <p className="text-sm leading-6 text-white/55">Enter a transaction hash to open its confirmation status and on-chain details in the official BNB Chain explorer.</p>
    <label className="block text-xs text-white/55">Network<select value={network} onChange={event => setNetwork(event.target.value)} className="mt-2 w-full rounded-xl border border-white/10 bg-[#080d17] px-3 py-3 text-sm text-white"><option value="testnet">BNB Testnet</option><option value="mainnet">BNB Smart Chain Mainnet</option></select></label>
    <label className="block text-xs text-white/55">Transaction hash<input value={hash} onChange={event => setHash(event.target.value)} placeholder="0x…" spellCheck="false" className="mt-2 w-full rounded-xl border border-white/10 bg-[#080d17] px-3 py-3 font-mono text-sm text-white outline-none focus:border-apmGreen/50" /></label>
    <a aria-disabled={!validHash} href={validHash ? base + hash.trim() : undefined} target="_blank" rel="noreferrer" className={`inline-flex rounded-xl px-5 py-3 text-sm font-bold ${validHash ? "bg-apmGreen text-[#07120c]" : "cursor-not-allowed bg-white/10 text-white/35"}`}>View transaction ↗</a>
    <p className="text-[11px] text-white/35">Explorer data is provided by BscScan. APM-Agro does not control block confirmation times.</p>
  </div>;
}

export default function APMNavigationDashboard({ account, profile, onProfileUpdated, markets = [], onClose, onLogout, initialSearch = "" }) {
  const [active, setActive] = useState(null);
  const [query, setQuery] = useState(initialSearch);
  const visibleItems = useMemo(() => ITEMS.filter(item => (item.title + " " + item.description).toLowerCase().includes(query.toLowerCase())), [query]);
  const selected = active === "logout"
    ? { title: "Logout", description: "Confirm sign-out and wallet disconnection", icon: "↪" }
    : ITEMS.find(item => item.id === active);

  const renderFeature = () => {
    if (active === "profile") return <ProfilePanel profile={profile} account={account} onOpenLogout={() => setActive("logout")} />;
    if (active === "regional") return <RegionalCommodityPrices profile={profile} />;
    if (active === "global") return <GlobalCommodityPrices />;
    if (active === "futures") return <FuturesMarkets />;
    if (active === "ai") return <AIHelper />;
    if (active === "watchlist") return <WatchlistPanel account={account} profile={profile} markets={markets} />;
    if (active === "leaderboard") return <LeaderboardPanel account={account} profile={profile} />;
    if (active === "explorer") return <ExplorerPanel />;
    if (active === "wallet-security") return <WalletSecurityCenter account={account} profile={profile} onProfileUpdated={onProfileUpdated} />;
    if (active === "private") return <><PasswordChangePanel /><AccountDeletionPanel /></>;
    if (active === "notifications") return <div className="space-y-3"><p className="text-sm leading-6 text-white/55">Notification controls will be enabled after the notification service is connected to the backend.</p>{["Commodity price movements","Prediction market updates","Transaction confirmations","Account security notices"].map(label => <div key={label} className="flex items-center justify-between rounded-xl border border-white/10 p-3"><span className="text-sm text-white/75">{label}</span><span className="rounded-full bg-apmGold/10 px-2.5 py-1 text-[10px] text-apmGold">Coming soon</span></div>)}</div>;
    if (active === "logout") return <LogoutDashboard onConfirm={onLogout} onCancel={() => setActive("profile")} />;
    return null;
  };

  return <main className="mx-auto w-full max-w-7xl px-4 py-6 text-white sm:px-6 sm:py-8">
    <section className="mb-6 overflow-hidden rounded-3xl border border-apmGold/20 bg-gradient-to-br from-[#102319] via-[#10151b] to-[#211b0a] p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-apmGold">APM AGRO · MEMBER SPACE</p><h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">{selected ? selected.title : "APM Agro Dashboard"}</h1><p className="mt-2 text-sm text-white/50">{selected ? selected.description : "Your profile, agricultural intelligence and account tools in one place."}</p></div>
        <button onClick={() => selected ? setActive(null) : onClose?.()} className="rounded-xl border border-apmGold/40 px-4 py-2.5 text-sm font-semibold text-apmGold hover:bg-apmGold/10">{selected ? "← All features" : "← Main dashboard"}</button>
      </div>
    </section>

    {!selected ? <>
      <div className="mb-5"><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search dashboard features…" className="w-full rounded-xl border border-white/10 bg-[#080d17] px-4 py-3 text-sm text-white outline-none focus:border-apmGreen/50" /></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleItems.map(item => <button key={item.id} onClick={() => setActive(item.id)} className="rounded-2xl border border-white/10 bg-white/[.025] p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-apmGreen/35">
          <span className="text-2xl">{item.icon}</span><h2 className="mt-3 text-sm font-bold text-white">{item.title}</h2><p className="mt-1 text-xs leading-5 text-white/45">{item.description}</p><span className="mt-3 inline-flex text-[10px] font-bold uppercase tracking-wider text-apmGold">Open dashboard →</span>
        </button>)}
      </div>
    </> : <section className="rounded-2xl border border-white/10 bg-white/[.025] p-4 sm:p-6">
      <div className="mb-5 border-b border-white/10 pb-4"><p className="text-[10px] font-bold uppercase tracking-[.18em] text-apmGold">DEDICATED FEATURE DASHBOARD</p><h2 className="mt-1 text-xl font-bold">{selected.title}</h2></div>
      {renderFeature()}
    </section>}
  </main>;
}
