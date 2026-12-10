import test from "node:test";
import assert from "node:assert/strict";
import { preflightMarketPause } from "../src/services/keeperPreflight.js";

const action = {
  action: "PAUSE_MARKET",
  status: "LEASED",
  chainId: 97,
  factoryAddress: "0x0000000000000000000000000000000000000001",
  marketAddress: "0x0000000000000000000000000000000000000002"
};
const keeperAddress = "0x0000000000000000000000000000000000000003";

test("requires a leased PAUSE action and a read-only provider", async () => {
  const result = await preflightMarketPause({
    action: { ...action, status: "QUEUED" },
    provider: { getNetwork: async () => ({ chainId: 97n }) },
    expectedChainId: 97,
    keeperAddress
  });
  assert.equal(result.reason, "action_not_leased_pause");
  await assert.rejects(() => preflightMarketPause({ action, expectedChainId: 97, keeperAddress }));
});

test("rejects invalid chain configuration and mismatched action chain", async () => {
  await assert.rejects(() => preflightMarketPause({
    action, provider: { getNetwork: async () => ({ chainId: 97n }) },
    expectedChainId: 0, keeperAddress
  }));
  const result = await preflightMarketPause({
    action: { ...action, chainId: 56 },
    provider: { getNetwork: async () => ({ chainId: 97n }) },
    expectedChainId: 97, keeperAddress
  });
  assert.equal(result.reason, "chain_id_mismatch");
});

test("does not report readiness when RPC is unavailable", async () => {
  const result = await preflightMarketPause({
    action,
    provider: { getNetwork: async () => { throw new Error("offline"); } },
    expectedChainId: 97,
    keeperAddress
  });
  assert.equal(result.state, "RETRY");
  assert.equal(result.ready, false);
});
