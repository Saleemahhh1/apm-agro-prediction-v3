let selectedWalletProvider = null;

export function setSelectedWalletProvider(provider) {
  selectedWalletProvider = provider || null;
}

export function getActiveWalletProvider() {
  return selectedWalletProvider;
}

// Legacy fallback helper; new connections should use the AppKit wallet selector.
export function getMetaMaskProvider() {
  if (selectedWalletProvider) return selectedWalletProvider;
  if (typeof window === "undefined" || !window.ethereum) return null;
  const injected = window.ethereum;
  const providers = Array.isArray(injected.providers) ? injected.providers : [injected];
  return providers.find((provider) => provider.isMetaMask && !provider.isBinanceWallet)
    || providers.find((provider) => provider.isMetaMask)
    || null;
}

export async function assertActiveWallet(expectedAddress) {
  if (!expectedAddress) throw new Error("Expected wallet address is required.");
  const provider = getActiveWalletProvider();
  if (!provider || typeof provider.request !== "function") {
    throw new Error("The active wallet provider is unavailable. Reconnect your wallet before continuing.");
  }
  const accounts = await provider.request({ method: "eth_accounts" });
  const activeAddress = Array.isArray(accounts) ? accounts[0] : null;
  if (!activeAddress || activeAddress.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new Error("Wallet changed during this operation. Reconnect the original wallet and retry.");
  }
  return activeAddress;
}
