import test from "node:test";
import assert from "node:assert/strict";
import { Interface, getAddress } from "ethers";
import { preflightMarketPause } from "../src/services/keeperPreflight.js";

const factory = "0x0000000000000000000000000000000000000001";
const market = "0x0000000000000000000000000000000000000002";
const keeperAddress = "0x0000000000000000000000000000000000000003";
const token = "0x0000000000000000000000000000000000000004";
const treasury = "0x0000000000000000000000000000000000000005";
const now = new Date("2026-12-10T12:00:00.000Z");
const action = {
  action: "PAUSE_MARKET",
  status: "LEASED",
  chainId: 97,
  factoryAddress: factory,
  marketAddress: market,
  leaseOwner: "keeper-worker-1",
  leaseUntil: new Date(now.getTime() + 30_000),
  fencingToken: 7
};
const trustedDeployments = {
  "97": { factoryAddress: factory, tokenAddress: token, treasuryAddress: treasury }
};
const verifyContractCode = async ({ contractKind, bytecode }) =>
  (contractKind === "MARKET_FACTORY" && bytecode === "0x6001") ||
  (contractKind === "PREDICTION_MARKET" && bytecode === "0x6002");

function mockProvider({ overrides = {}, failRpc = false } = {}) {
  const abi = new Interface([
    "function isMarket(address) view returns (bool)",
    "function isMarketKeeper(address,address) view returns (bool)",
    "function token() view returns (address)",
    "function factory() view returns (address)",
    "function treasury() view returns (address)",
    "function tradingPaused() view returns (bool)",
    "function resolved() view returns (bool)"
  ]);
  const values = {
    isMarket: true,
    isMarketKeeper: true,
    token,
    factory,
    treasury,
    tradingPaused: false,
    resolved: false,
    ...overrides
  };
  return {
    getNetwork: async () => {
      if (failRpc) throw new Error("offline");
      return { chainId: 97n };
    },
    getCode: async address => address.toLowerCase() === factory.toLowerCase() ? "0x6001" : "0x6002",
    call: async ({ data }) => {
      const parsed = abi.parseTransaction({ data });
      const name = parsed.name;
      const result = name === "isMarketKeeper"
        ? values.isMarketKeeper
        : name === "isMarket"
          ? values.isMarket
          : values[name];
      return abi.encodeFunctionResult(name, [result]);
    }
  };
}

const baseArgs = {
  action,
  provider: mockProvider(),
  expectedChainId: 97,
  trustedDeployments,
  keeperAddress,
  workerId: "keeper-worker-1",
  verifyContractCode,
  now
};

test("requires a leased PAUSE action and a read-only provider", async () => {
  const result = await preflightMarketPause({
    ...baseArgs,
    action: { ...action, status: "QUEUED" }
  });
  assert.equal(result.reason, "action_not_leased_pause");
  await assert.rejects(() => preflightMarketPause({
    ...baseArgs,
    provider: undefined
  }));
});

test("rejects invalid chain configuration and mismatched action chain", async () => {
  await assert.rejects(() => preflightMarketPause({ ...baseArgs, expectedChainId: 0 }));
  const result = await preflightMarketPause({
    ...baseArgs,
    action: { ...action, chainId: 56 }
  });
  assert.equal(result.reason, "chain_id_mismatch");
});

test("fails closed when trusted deployment or reviewed bytecode verifier is absent", async () => {
  const missing = await preflightMarketPause({
    ...baseArgs,
    trustedDeployments: undefined
  });
  assert.equal(missing.reason, "trusted_deployment_or_bytecode_verifier_missing");
  const noVerifier = await preflightMarketPause({
    ...baseArgs,
    verifyContractCode: undefined
  });
  assert.equal(noVerifier.ready, false);
});

test("rejects a factory address outside the chain-specific trusted allowlist", async () => {
  const result = await preflightMarketPause({
    ...baseArgs,
    action: { ...action, factoryAddress: "0x0000000000000000000000000000000000000099" }
  });
  assert.equal(result.reason, "factory_not_in_trusted_allowlist");
});

test("requires the current worker lease owner, fencing token and unexpired lease", async () => {
  for (const invalidAction of [
    { ...action, leaseOwner: "another-worker" },
    { ...action, fencingToken: 0 },
    { ...action, leaseUntil: new Date(now.getTime()) }
  ]) {
    const result = await preflightMarketPause({ ...baseArgs, action: invalidAction });
    assert.equal(result.reason, "lease_identity_invalid_or_expired");
  }
});

test("does not report readiness when deployed bytecode differs from reviewed pins", async () => {
  const result = await preflightMarketPause({
    ...baseArgs,
    provider: {
      ...mockProvider(),
      getCode: async address => address.toLowerCase() === factory.toLowerCase() ? "0x6009" : "0x6002"
    }
  });
  assert.equal(result.ready, false);
  assert.equal(result.reason, "deployed_bytecode_unverified");
});

test("reports readiness only after trusted bytecode, token, treasury and keeper checks", async () => {
  const result = await preflightMarketPause(baseArgs);
  assert.equal(result.ready, true);
  assert.equal(result.state, "READY_FOR_SEPARATE_SIGNER");
  assert.equal(result.fencingToken, action.fencingToken);
  assert.equal(result.leaseOwner, action.leaseOwner);
});

test("rejects token or treasury configuration mismatches", async () => {
  const wrongToken = await preflightMarketPause({
    ...baseArgs,
    provider: mockProvider({ overrides: { token: getAddress("0x0000000000000000000000000000000000000099") } })
  });
  assert.equal(wrongToken.reason, "trusted_token_mismatch");
  const wrongTreasury = await preflightMarketPause({
    ...baseArgs,
    provider: mockProvider({ overrides: { treasury: getAddress("0x0000000000000000000000000000000000000099") } })
  });
  assert.equal(wrongTreasury.reason, "trusted_treasury_mismatch");
});

test("does not report readiness when RPC is unavailable", async () => {
  const result = await preflightMarketPause({
    ...baseArgs,
    provider: mockProvider({ failRpc: true })
  });
  assert.equal(result.state, "RETRY");
  assert.equal(result.ready, false);
});
