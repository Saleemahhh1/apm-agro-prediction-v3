import { Contract, getAddress } from "ethers";

const FACTORY_ABI = [
  "function isMarket(address) view returns (bool)",
  "function isMarketKeeper(address market, address keeper) view returns (bool)"
];
const MARKET_ABI = [
  "function factory() view returns (address)",
  "function tradingPaused() view returns (bool)",
  "function resolved() view returns (bool)"
];

/**
 * Read-only preflight for a leased PAUSE action. It intentionally returns
 * readiness only; there is no signer, wallet, transaction builder or send().
 */
export async function preflightMarketPause({
  action,
  provider,
  expectedChainId,
  keeperAddress
} = {}) {
  if (!action || action.action !== "PAUSE_MARKET" || action.status !== "LEASED") {
    return { ready: false, state: "BLOCKED", reason: "action_not_leased_pause" };
  }
  if (!provider || typeof provider.getNetwork !== "function") {
    throw new TypeError("A read-only JSON-RPC provider is required.");
  }
  if (!Number.isSafeInteger(expectedChainId) || expectedChainId <= 0) {
    throw new TypeError("expectedChainId must be a positive safe integer.");
  }

  let factoryAddress;
  let marketAddress;
  let normalizedKeeper;
  try {
    factoryAddress = getAddress(action.factoryAddress);
    marketAddress = getAddress(action.marketAddress);
    normalizedKeeper = getAddress(keeperAddress);
  } catch {
    return { ready: false, state: "BLOCKED", reason: "configured_address_invalid" };
  }

  try {
    const network = await provider.getNetwork();
    if (BigInt(network.chainId) !== BigInt(expectedChainId) ||
        BigInt(action.chainId) !== BigInt(expectedChainId)) {
      return { ready: false, state: "BLOCKED", reason: "chain_id_mismatch" };
    }

    const [factoryCode, marketCode] = await Promise.all([
      provider.getCode(factoryAddress),
      provider.getCode(marketAddress)
    ]);
    if (!factoryCode || factoryCode === "0x" || !marketCode || marketCode === "0x") {
      return { ready: false, state: "BLOCKED", reason: "contract_code_missing" };
    }

    const factory = new Contract(factoryAddress, FACTORY_ABI, provider);
    const market = new Contract(marketAddress, MARKET_ABI, provider);
    const [knownMarket, keeperAuthorized, marketFactory, tradingPaused, resolved] = await Promise.all([
      factory.isMarket(marketAddress),
      factory.isMarketKeeper(marketAddress, normalizedKeeper),
      market.factory(),
      market.tradingPaused(),
      market.resolved()
    ]);

    if (knownMarket !== true) return { ready: false, state: "BLOCKED", reason: "market_not_registered" };
    if (getAddress(marketFactory) !== factoryAddress) return { ready: false, state: "BLOCKED", reason: "market_factory_mismatch" };
    if (keeperAuthorized !== true) return { ready: false, state: "BLOCKED", reason: "keeper_not_authorized_for_market" };
    if (resolved === true) return { ready: false, state: "BLOCKED", reason: "market_already_resolved" };
    if (tradingPaused === true) return { ready: false, state: "ALREADY_PAUSED", reason: "market_already_paused" };

    return {
      ready: true,
      state: "READY_FOR_SEPARATE_SIGNER",
      chainId: expectedChainId,
      factoryAddress,
      marketAddress,
      keeperAddress: normalizedKeeper
    };
  } catch {
    return { ready: false, state: "RETRY", reason: "rpc_preflight_unavailable" };
  }
}
