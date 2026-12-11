const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

async function request(path, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...fetchOptions,
      credentials: "include",
      signal: controller.signal,
      headers: {
        ...(fetchOptions.body ? { "Content-Type": "application/json" } : {}),
        ...fetchOptions.headers
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "The request could not be completed.");
    return data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error("The request timed out. Please check your connection and try again.");
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export const authApi = {
  me: () => request("/api/auth/me"),
  register: payload => request("/api/auth/register", { method: "POST", body: JSON.stringify(payload) }),
  login: payload => request("/api/auth/login", { method: "POST", body: JSON.stringify(payload) }),
  forgotPassword: payload => request("/api/auth/forgot-password", { method: "POST", body: JSON.stringify(payload) }),
  resendVerification: payload => request("/api/auth/resend-verification", { method: "POST", body: JSON.stringify(payload) }),
  resetPassword: payload => request("/api/auth/reset-password", { method: "POST", body: JSON.stringify(payload) }),
  requestPasswordChangeCode: () => request("/api/auth/password-change/request", { method: "POST" }),
  confirmPasswordChange: payload => request("/api/auth/password-change/confirm", { method: "POST", body: JSON.stringify(payload) }),
  deleteAccount: payload => request("/api/auth/account", { method: "DELETE", body: JSON.stringify(payload) }),
  walletLinkChallenge: () => request("/api/auth/wallet-link/challenge", { method: "POST" }),
  walletLinkVerify: payload => request("/api/auth/wallet-link/verify", { method: "POST", body: JSON.stringify(payload) }),
  walletLoginChallenge: address => request("/api/auth/wallet-login/challenge", { method: "POST", body: JSON.stringify({ address }) }),
  walletLoginVerify: payload => request("/api/auth/wallet-login/verify", { method: "POST", body: JSON.stringify(payload) }),
  walletUnlink: payload => request("/api/auth/wallet-link", { method: "DELETE", body: JSON.stringify(payload) }),
  regionalCommodityPrices: ({ refresh = false } = {}) => request(`/api/commodities/regional${refresh ? "?refresh=1" : ""}`),
  globalCommodityPrices: ({ refresh = false } = {}) => request(`/api/commodities/global${refresh ? "?refresh=1" : ""}`),
  futuresCatalog: () => request("/api/futures/catalog"),
  askAi: question => request("/api/ai/chat", { method: "POST", body: JSON.stringify({ question }) }),
  getWatchlist: () => request("/api/auth/watchlist"),
  getLeaderboard: () => request("/api/leaderboard"),
  updateWatchlist: items => request("/api/auth/watchlist", { method: "PUT", body: JSON.stringify({ items }) }),
  logout: () => request("/api/auth/logout", { method: "POST", timeoutMs: 2500 })
};
