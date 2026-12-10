import test from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { verifyPauseReceiptEvidence } from "../src/services/keeperReconciliation.js";

const factory = "0x0000000000000000000000000000000000000001";
const market = "0x0000000000000000000000000000000000000002";
const operator = "0x0000000000000000000000000000000000000003";
const txHash = "0x" + "a".repeat(64);
const blockHash = "0x" + "b".repeat(64);
const iface = new Interface([
  "event MarketTradingPauseUpdated(address indexed marketAddress, bool paused, address indexed operator)"
]);
const event = iface.encodeEventLog(iface.getEvent("MarketTradingPauseUpdated"), [market, true, operator]);
const action = {
  _id: "action-id",
  action: "PAUSE_MARKET",
  status: "SUBMITTED",
  chainId: 97,
  factoryAddress: factory,
  marketAddress: market,
  transactionHash: txHash
};
const receipt = {
  status: 1,
  to: factory,
  from: operator,
  hash: txHash,
  blockNumber: 100,
  blockHash,
  logs: [{ address: factory, topics: event.topics, data: event.data }]
};
const base = {
  action,
  receipt,
  canonicalBlock: { hash: blockHash },
  headBlock: 102,
  marketIsKnown: true,
  marketFactory: factory,
  tradingPaused: true,
  requiredConfirmations: 3
};

test("confirms only an exact successful factory pause event and read-back state", () => {
  const result = verifyPauseReceiptEvidence(base);
  assert.equal(result.verified, true);
  assert.equal(result.confirmations, 3);
});

test("waits for configured confirmation depth", () => {
  const result = verifyPauseReceiptEvidence({ ...base, headBlock: 101 });
  assert.equal(result.verified, false);
  assert.equal(result.pending, true);
  assert.equal(result.reason, "confirmations_pending");
});

test("rejects failed receipts, wrong factory, non-canonical blocks and missing pause state", () => {
  assert.equal(verifyPauseReceiptEvidence({ ...base, receipt: { ...receipt, status: 0 } }).reason, "transaction_not_successful");
  assert.equal(verifyPauseReceiptEvidence({ ...base, receipt: { ...receipt, to: market } }).reason, "transaction_factory_mismatch");
  assert.equal(verifyPauseReceiptEvidence({ ...base, receipt: { ...receipt, hash: "0x" + "d".repeat(64) } }).reason, "transaction_hash_mismatch");
  assert.equal(verifyPauseReceiptEvidence({ ...base, canonicalBlock: { hash: "0x" + "c".repeat(64) } }).reason, "receipt_block_not_canonical");
  assert.equal(verifyPauseReceiptEvidence({ ...base, tradingPaused: false }).reason, "market_state_not_verified");
});

test("rejects unrelated event, wrong market, unpaused event, or mismatched operator", () => {
  const wrongMarket = iface.encodeEventLog(iface.getEvent("MarketTradingPauseUpdated"), [factory, true, operator]);
  const wrongOperator = iface.encodeEventLog(iface.getEvent("MarketTradingPauseUpdated"), [market, true, market]);
  const unpaused = iface.encodeEventLog(iface.getEvent("MarketTradingPauseUpdated"), [market, false, operator]);
  for (const encoded of [wrongMarket, wrongOperator, unpaused]) {
    assert.equal(verifyPauseReceiptEvidence({
      ...base, receipt: { ...receipt, logs: [{ address: factory, topics: encoded.topics, data: encoded.data }] }
    }).reason, "pause_event_not_verified");
  }
});

test("rejects action types or states outside submitted pause", () => {
  assert.equal(verifyPauseReceiptEvidence({ ...base, action: { ...action, action: "RESUME_MARKET" } }).reason, "action_not_submitted_pause");
  assert.equal(verifyPauseReceiptEvidence({ ...base, action: { ...action, status: "QUEUED" } }).reason, "action_not_submitted_pause");
});
