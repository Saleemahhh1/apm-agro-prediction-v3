import React, { useState } from "react";
import { authApi } from "../utils/authApi";

export default function AIHelper() {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const ask = async event => {
    event.preventDefault();
    if (busy || !query.trim()) return;

    setBusy(true);
    setAnswer("");
    setError("");
    try {
      const result = await authApi.askAi(query.trim());
      setAnswer(result.answer || "The assistant did not return an answer.");
    } catch (err) {
      setError(err.message || "The APM AI Assistant is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-apmGold/20 bg-[#0b111b] p-4 sm:p-5">
      <div className="mb-4">
        <h2 className="text-base font-bold text-apmGold">APM Agro AI Assistant</h2>
        <p className="mt-1 text-xs leading-5 text-white/55">
          Ask about agricultural commodities, verified APM observations and prediction-market concepts.
          The assistant is informational only and cannot resolve markets or submit transactions.
        </p>
      </div>

      <form onSubmit={ask}>
        <label htmlFor="apm-ai-question" className="sr-only">Your question</label>
        <textarea
          id="apm-ai-question"
          value={query}
          onChange={event => setQuery(event.target.value.slice(0, 1200))}
          maxLength={1200}
          rows={3}
          placeholder="Ask about rice prices, FAO observations, market risks or how APM predictions work…"
          className="w-full resize-y rounded-xl border border-white/10 bg-[#080d17] p-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-apmGold/50"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[10px] text-white/35">{query.length}/1200 characters · Never enter passwords or wallet secrets.</span>
          <button
            type="submit"
            disabled={busy || !query.trim()}
            className="rounded-lg bg-apmGold px-4 py-2.5 text-xs font-bold text-[#171208] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Checking…" : "Ask APM Assistant"}
          </button>
        </div>
      </form>

      {error && <p role="alert" className="mt-4 rounded-xl border border-apmGold/20 bg-apmGold/[.06] p-3 text-xs leading-5 text-apmGold">{error}</p>}
      {answer && <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4"><h3 className="text-xs font-bold text-white">Assistant response</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-white/75">{answer}</p></div>}

      <p className="mt-4 border-t border-white/5 pt-3 text-[10px] leading-5 text-white/35">
        Data-backed AI responses will be enabled only after the provider, approved data sources, privacy controls and usage limits pass review.
      </p>
    </section>
  );
}
