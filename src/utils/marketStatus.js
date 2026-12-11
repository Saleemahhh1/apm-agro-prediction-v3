export function normalizeMarketStatus(status) {
  const value = String(status ?? "").trim().toLowerCase().replace(/[\s_-]/g, "");

  if (["refund", "resolved", "marketresolved"].includes(value)) return "Resolved";
  if (["awaitingresolution", "closed", "expired"].includes(value)) return "Closed";
  if (value === "open") return "Open";

  // Unknown contract status must never be treated as tradable.
  return "Unknown";
}
