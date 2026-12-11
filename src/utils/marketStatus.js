export function normalizeMarketStatus(status) {
  const value = String(status ?? "").trim().toLowerCase().replace(/[\\s_-]/g, "");

  if (value === "refund" || value.includes("resolved")) return "Resolved";
  if (value.includes("awaitingresolution") || value.includes("closed") || value.includes("expired")) return "Closed";
  if (value === "open") return "Open";

  // Unknown contract status must never be treated as tradable.
  return "Unknown";
}
