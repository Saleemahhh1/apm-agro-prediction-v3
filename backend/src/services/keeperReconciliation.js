import { Contract, Interface, getAddress } from "ethers";
import { markPauseConfirmed } from "./keeperOutbox.js";

const FACTORY_ABI = [
  "function isMarket(address) view returns (bool)",
  "event MarketTradingPauseUpdated(address indexed marketAddress, bool paused, address indexed operator)"
];
const MARKET_ABI = [
  "function factory() view returns (address)",
  "function tradingPaused() view returns (bool)"
];
const FACTORY_INTERFACE = new Interface(FACTORY_ABI);

function sameAddress(left, right) {
  try { return getAddress(left) === getAddress(right); }
  catch { return false; }
}

/**
 * Pure verification of the chain evidence required before an outbox action
 * may be marked CONFIRMED. No RPC, database, or signing capability here.
 */
export function verifyPauseReceiptEvidence({
  action,
  receipt,
  canonicalBlock,
  headBlock,
  marketIsKnown,
  marketFactory,
  tradingPaused,
  requiredConfirmations = 3
} = {}) {
  if (!action || action.action !== "PAUSE_MARKET" || action.status !== "SUBMITTED") {
    return { verified: false, reason: "action_not_submitted_pause" };
  }
  if (!Number.isSafeInteger(action.chainId) || action.chainId <= 0 ||
      !sameAddress(action.factoryAddress, action.factoryAddress) ||
      !sameAddress(action.marketAddress, action.marketAddress)) {
    return { verified: false, reason: "action_identity_invalid" };
  }
  if (!receipt || receipt.status !== 1) {
    return { verified: false, reason: "transaction_not_successful" };
  }
  if (!sameAddress(receipt.to, action.factoryAddress)) {
    return { verified: false, reason: "transaction_factory_mismatch" };
  }
  if (typeof action.transactionHash !== "string" ||
      String(receipt.hash || "").toLowerCase() !== action.transactionHash.toLowerCase()) {
    return { verified: false, reason: "transaction_hash_mismatch" };
  }
  if (!Number.isSafeInteger(receipt.blockNumber) || receipt.blockNumber < 0 ||
      !Number.isSafeInteger(headBlock) || headBlock < receipt.blockNumber) {
    return { verified: false, reason: "confirmation_height_invalid" };
  }
  if (!canonicalBlock || !receipt.blockHash ||
      String(canonicalBlock.hash).toLowerCase() !== String(receipt.blockHash).toLowerCase()) {
    return { verified: false, reason: "receipt_block_not_canonical" };
  }
  if (!Number.isSafeInteger(requiredConfirmations) || requiredConfirmations < 1) {
    return { verified: false, reason: "confirmation_policy_invalid" };
  }
  const confirmations = headBlock - receipt.blockNumber + 1;
  if (confirmations < requiredConfirmations) {
    return { verified: false, pending: true, reason: "confirmations_pending", confirmations };
  }
  if (marketIsKnown !== true || !sameAddress(marketFactory, action.factoryAddress) || tradingPaused !== true) {
    return { verified: false, reason: "market_state_not_verified", confirmations };
  }

  let matchingEvent = false;
  for (const log of receipt.logs || []) {
    if (!sameAddress(log.address, action.factoryAddress)) continue;
    try {
      const parsed = FACTORY_INTERFACE.parseLog(log);
      if (parsed?.name === "MarketTradingPauseUpdated" &&
          sameAddress(parsed.args.marketAddress, action.marketAddress) &&
          parsed.args.paused === true &&
          sameAddress(parsed.args.operator, receipt.from)) {
        matchingEvent = true;
        break;
      }
    } catch {
      // Ignore unrelated logs; only the exact factory event can confirm this action.
    }
  }
  if (!matchingEvent) return { verified: false, reason: "pause_event_not_verified", confirmations };
  return { verified: true, confirmations, transactionHash: receipt.hash };
}

/**
 * Read-only RPC reconciler. It has no Wallet/Signer and cannot submit calls.
 * RPC uncertainty returns a retryable result; it never assumes success.
 */
export async function reconcileSubmittedPauseAction({
  action,
  provider,
  requiredConfirmations = 3
} = {}) {
  if (!provider || typeof provider.getNetwork !== "function") {
    throw new TypeError("A read-only JSON-RPC provider is required.");
  }
  if (!action || action.status !== "SUBMITTED" || action.action !== "PAUSE_MARKET") {
    return { state: "IGNORED", reason: "action_not_submitted_pause" };
  }

  try {
    const network = await provider.getNetwork();
    if (BigInt(network.chainId) !== BigInt(action.chainId)) {
      return { state: "BLOCKED", reason: "chain_id_mismatch" };
    }
    const factoryAddress = getAddress(action.factoryAddress);
    const marketAddress = getAddress(action.marketAddress);
    const [factoryCode, marketCode, receipt] = await Promise.all([
      provider.getCode(factoryAddress),
      provider.getCode(marketAddress),
      provider.getTransactionReceipt(action.transactionHash)
    ]);
    if (!factoryCode || factoryCode === "0x" || !marketCode || marketCode === "0x") {
      return { state: "BLOCKED", reason: "contract_code_missing" };
    }
    if (!receipt) return { state: "WAITING", reason: "transaction_receipt_pending" };

    const factory = new Contract(factoryAddress, FACTORY_ABI, provider);
    const market = new Contract(marketAddress, MARKET_ABI, provider);
    const [marketIsKnown, marketFactory, tradingPaused, headBlock, canonicalBlock] = await Promise.all([
      factory.isMarket(marketAddress),
      market.factory(),
      market.tradingPaused(),
      provider.getBlockNumber(),
      provider.getBlock(receipt.blockNumber)
    ]);
    const evidence = verifyPauseReceiptEvidence({
      action,
      receipt,
      canonicalBlock,
      headBlock,
      marketIsKnown,
      marketFactory,
      tradingPaused,
      requiredConfirmations
    });
    if (!evidence.verified) {
      return { state: evidence.pending ? "WAITING" : "BLOCKED", ...evidence };
    }
    const confirmed = await markPauseConfirmed({
      actionId: action._id,
      transactionHash: action.transactionHash
    });
    if (!confirmed) return { state: "RETRY", reason: "outbox_confirmation_write_not_applied" };
    return { state: "CONFIRMED", confirmations: evidence.confirmations, transactionHash: action.transactionHash };
  } catch {
    // Do not leak provider details or convert RPC outages into false success.
    return { state: "RETRY", reason: "rpc_or_reconciliation_unavailable" };
  }
}
