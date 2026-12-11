import React, { useState } from "react";
import { createMarket } from "../utils/contractHelpers";

export default function CreateMarket({ onCreated }) {
  const [form, setForm] = useState({ title: "", description: "", deadline: "" });
  const [loading, setLoading] = useState(false);

  const handleChange = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  const handleSubmit = async () => {
    if (!form.title.trim() || !form.deadline) return alert("Enter a question and deadline.");
    const deadline = Math.floor(new Date(form.deadline).getTime() / 1000);
    if (!Number.isFinite(deadline) || deadline <= Math.floor(Date.now() / 1000)) return alert("Deadline must be in the future.");

    setLoading(true);
    try {
      await createMarket({ question: form.title.trim(), deadline });
      alert("Market created successfully on-chain.");
      setForm({ title: "", description: "", deadline: "" });
      onCreated?.();
    } catch (error) {
      console.error(error);
      alert(error?.shortMessage || error?.message || "Market creation failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="group relative mt-0 overflow-hidden rounded-3xl border border-apmGold/25 bg-gradient-to-br from-[#102319] via-[#10151b] to-[#211b0a] p-5 shadow-[0_18px_48px_rgba(0,0,0,.24)] transition duration-300 hover:border-apmGold/40 sm:p-7">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-apmGold">BUILD THE NEXT PREDICTION</p><h2 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">Create Prediction Market</h2><p className="mt-2 max-w-2xl text-xs leading-5 text-white/55">Launch a new community prediction on BNB Testnet using the V2 market system. Market creation has no APM creation fee. Set a clear question and closing deadline.</p></div><span className="rounded-full border border-apmGreen/30 bg-apmGreen/10 px-3 py-1.5 text-[10px] font-bold tracking-wide text-apmGreen">ON-CHAIN MARKET</span></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <input aria-label="Prediction question" name="title" placeholder="Prediction question" className="min-w-0 rounded-xl border border-white/10 bg-darkBg/80 p-3.5 text-sm outline-none transition placeholder:text-white/35 focus:border-apmGreen/55 sm:col-span-2" value={form.title} onChange={handleChange} />
        <textarea aria-label="Optional notes" name="description" placeholder="Optional notes (not stored by the current smart contract)" className="min-h-24 min-w-0 rounded-xl border border-white/10 bg-darkBg/80 p-3.5 text-sm outline-none transition placeholder:text-white/35 focus:border-apmGreen/55 sm:col-span-2" value={form.description} onChange={handleChange} />
        <input aria-label="Market deadline" type="datetime-local" name="deadline" className="min-w-0 rounded-xl border border-white/10 bg-darkBg/80 p-3.5 text-sm text-white outline-none transition focus:border-apmGreen/55 sm:col-span-2" value={form.deadline} onChange={handleChange} />
        <p className="text-[11px] leading-5 text-white/45 sm:col-span-2">V2 stores the question and deadline on-chain. No creation fee or token approval is required; optional notes are not stored.</p>
      </div>
      <button disabled={loading} onClick={handleSubmit} className="mt-5 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-apmGreen/40 bg-apmGreen px-6 py-3 text-sm font-extrabold text-[#07120c] shadow-[0_8px_24px_rgba(0,200,83,.13)] transition duration-200 hover:-translate-y-0.5 hover:bg-apmGreen/90 hover:shadow-[0_12px_28px_rgba(0,200,83,.2)] disabled:cursor-not-allowed disabled:opacity-50">
        {loading ? "Creating..." : "Create Market"}
      </button>
    </div>
  );
}
