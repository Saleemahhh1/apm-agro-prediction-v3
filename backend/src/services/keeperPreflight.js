import { Contract, getAddress } from "ethers";

const FACTORY_ABI = [
  "function isMarket(address) view returns (bool)",
  "function isMarketKeeper(address market, address keeper) view returns (bool)",
  "function token() view returns (address)"
];
const MARKET_ABI = [
  "function factory() view returns (address)",
  "function token() view returns (address)",
  "function treasury() view returns (address)",
  "function tradingPaused() view returns (bool)",
  "function resolved() view returns (bool)"
];

function normalizeAddress(value) {
  try { return getAddress(value); } catch { return null; }
}

/**
 * Read-only preflight for a leased PAUSE action.
 *
 * This deliberately requires trusted chain-specific factory/token/treasury
 * configuration and the reviewed immutable-aware runtime verifier. It never
 * accepts a signer and never builds or broadcasts a transaction.
 */
export async function preflightMarketPause({
  action,
  provider,
  expectedChainId,
  trustedDeployments,
  keeperAddress,
  workerId,
  verifyContractCode,
  now = new Date()
} = {}) {
  if (!action || action.action !== "PAUSE_MARKET" || action.status !== "LEASED") {
    return { ready: false, state: "BLOCKED", reason: "action_not_leased_pause" };
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("now must be a valid Date.");
  }
  if (typeof workerId !== "string" || !/^[a-zA-Z0-9._:-]{3,100}$/.test(workerId) ||
      action.leaseOwner !== workerId ||
      !Number.isSafeInteger(action.fencingToken) || action.fencingToken < 1 ||
      !(action.leaseUntil instanceof Date) || action.leaseUntil.getTime() <= now.getTime()) {
    return { ready: false, state: "BLOCKED", reason: "lease_identity_invalid_or_expired" };
  }
  if (!provider || typeof provider.getNetwork !== "function" ||
      typeof provider.getCode !== "function") {
    throw new TypeError("A read-only JSON-RPC provider is required.");
  }
  if (!Number.isSafeInteger(expectedChainId) || expectedChainId <= 0) {
    throw new TypeError("expectedChainId must be a positive safe integer.");
  }
  if (!trustedDeployments || typeof trustedDeployments !== "object" ||
      typeof verifyContractCode !== "function") {
    return { ready: false, state: "BLOCKED", reason: "trusted_deployment_or_bytecode_verifier_missing" };
  }

  const deployment = trustedDeployments[String(expectedChainId)];
  const trustedFactory = normalizeAddress(deployment?.factoryAddress);
  const expectedToken = normalizeAddress(deployment?.tokenAddress);
  const expectedTreasury = normalizeAddress(deployment?.treasuryAddress);
  const factoryAddress = normalizeAddress(action.factoryAddress);
  const marketAddress = normalizeAddress(action.marketAddress);
  const normalizedKeeper = normalizeAddress(keeperAddress);

  if (!trustedFactory || !expectedToken || !expectedTreasury ||
      !factoryAddress || !marketAddress || !normalizedKeeper) {
    return { ready: false, state: "BLOCKED", reason: "trusted_deployment_configuration_invalid" };
  }
  if (factoryAddress !== trustedFactory) {
    return { ready: false, state: "BLOCKED", reason: "factory_not_in_trusted_allowlist" };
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

    const [factoryCodeValid, marketCodeValid] = await Promise.all([
      verifyContractCode({ contractKind: "MARKET_FACTORY", address: factoryAddress, bytecode: factoryCode }),
      verifyContractCode({ contractKind: "PREDICTION_MARKET", address: marketAddress, bytecode: marketCode })
    ]);
    if (factoryCodeValid !== true || marketCodeValid !== true) {
      return { ready: false, state: "BLOCKED", reason: "deployed_bytecode_unverified" };
    }

    const factory = new Contract(factoryAddress, FACTORY_ABI, provider);
    const market = new Contract(marketAddress, MARKET_ABI, provider);
    const [knownMarket, keeperAuthorized, factoryToken, marketFactory, marketToken,
      marketTreasury, tradingPaused, resolved] = await Promise.all([
      factory.isMarket(marketAddress),
      factory.isMarketKeeper(marketAddress, normalizedKeeper),
      factory.token(),
      market.factory(),
      market.token(),
      market.treasury(),
      market.tradingPaused(),
      market.resolved()
    ]);

    if (knownMarket !== true) return { ready: false, state: "BLOCKED", reason: "market_not_registered" };
    if (marketFactory !== factoryAddress) return { ready: false, state: "BLOCKED", reason: "market_factory_mismatch" };
    if (factoryToken !== expectedToken || marketToken !== expectedToken) {
      return { ready: false, state: "BLOCKED", reason: "trusted_token_mismatch" };
    }
    if (marketTreasury !== expectedTreasury) {
      return { ready: false, state: "BLOCKED", reason: "trusted_treasury_mismatch" };
    }
    if (keeperAuthorized !== true) return { ready: false, state: "BLOCKED", reason: "keeper_not_authorized_for_market" };
    if (resolved === true) return { ready: false, state: "BLOCKED", reason: "market_already_resolved" };
    if (tradingPaused === true) return { ready: false, state: "ALREADY_PAUSED", reason: "market_already_paused" };

    return {
      ready: true,
      state: "READY_FOR_SEPARATE_SIGNER",
      chainId: expectedChainId,
      factoryAddress,
      marketAddress,
      keeperAddress: normalizedKeeper,
      leaseOwner: workerId,
      fencingToken: action.fencingToken,
      leaseUntil: action.leaseUntil.toISOString()
    };
  } catch {
    return { ready: false, state: "RETRY", reason: "rpc_preflight_unavailable" };
  }
}
