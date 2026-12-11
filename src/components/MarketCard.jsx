import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";

export default function MarketCard({ market }) {
  const navigate = useNavigate();
  const [currentPrice, setCurrentPrice] = useState(null);

  const handleClick = () => navigate(`/market/${market.id}`);

  // Fetch live price
  useEffect(() => {
    const fetchPrice = async () => {
      if (!market.assetSymbol) return;
      try {
        const res = await axios.get(
          `https://api.binance.com/api/v3/ticker/price?symbol=${market.assetSymbol}`
        );
        setCurrentPrice(parseFloat(res.data.price));
      } catch (e) {
        console.error(e);
      }
    };
    fetchPrice();
    const interval = setInterval(fetchPrice, 15000);
    return () => clearInterval(interval);
  }, [market.assetSymbol]);

  const statusColors = {
    Open: "bg-apmGreen/30 text-apmGreen",
    Closed: "bg-yellow-500/30 text-yellow-500",
    Resolved: "bg-red-500/30 text-red-500",
  };

  return (
    <div
      onClick={handleClick}
      className="bg-darkBg/50 border border-white/10 p-5 rounded-2xl shadow-lg cursor-pointer hover:scale-105 transition-transform duration-200"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className={`inline-block rounded-full px-3 py-1 text-sm font-semibold ${statusColors[market.status] || "bg-white/10 text-white"}`}>{market.status}</span>
        {market.version === 2 && <span className="rounded-full border border-apmGold/30 bg-apmGold/10 px-2.5 py-1 text-[10px] font-bold text-apmGold">V2 · 100 APM min</span>}
        {market.version === 2 && Number.isFinite(market.participantCount) && <span className="text-[10px] text-white/45">{market.participantCount} participants</span>}
      </div>

      <h2 className="text-xl font-bold mb-2">{market.question}</h2>
      <p className="text-white/60 mb-4 truncate">{market.description}</p>

      {/* Outcome & Prices */}
      <div className="flex justify-between mb-2">
        <div className="text-green-400 font-semibold">YES: {Number(market.yesPrice).toFixed(1)}%</div>
        <div className="text-red-400 font-semibold">NO: {Number(market.noPrice).toFixed(1)}%</div>
      </div>

      {/* Live Price */}
      {currentPrice && (
        <p className="text-white/70 text-sm mb-2">
          Live Price: {currentPrice} {market.assetSymbol || "USD"}
        </p>
      )}

      {/* Liquidity Bar */}
      <div className="h-3 w-full bg-white/10 rounded-full mb-2">
        <div
          className="h-3 rounded-full bg-apmGreen"
          style={{ width: `${market.liquidityPercentage}%` }}
        />
      </div>
      <p className="text-xs text-white/60">Liquidity: {market.totalLiquidity} APM</p>
    </div>
  );
}
