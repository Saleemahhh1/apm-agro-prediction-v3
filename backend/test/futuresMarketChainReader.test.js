import test from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { createFuturesMarketChainReader, createReviewedFuturesMarketChainReader } from "../src/services/futuresMarketChainReader.js";

const factoryAddress = "0x0000000000000000000000000000000000000001";
const marketAddress = "0x0000000000000000000000000000000000000002";
const creatorAddress = "0x0000000000000000000000000000000000000003";
const tokenAddress = "0x0000000000000000000000000000000000000004";
const treasuryAddress = "0x0000000000000000000000000000000000000005";
const txHash = `0x${"a".repeat(64)}`;
const blockHash = `0x${"b".repeat(64)}`;
const factoryAbi = [
  "function isMarket(address) view returns (bool)",
  "function token() view returns (address)",
  "event MarketCreated(address indexed marketAddress,string question,address indexed creator,uint256 deadline,uint256 feeBps)"
];
const marketAbi = [
  "function factory() view returns (address)",
  "function owner() view returns (address)",
  "function token() view returns (address)",
  "function treasury() view returns (address)",
  "function deadline() view returns (uint256)",
  "function feeBps() view returns (uint256)",
  "function resolved() view returns (bool)"
];
const factoryInterface = new Interface(factoryAbi);
const marketInterface = new Interface(marketAbi);

function mockProvider(overrides = {}) {
  const deadline = 1_800_000_000;
  const feeBps = 200;
  const event = factoryInterface.encodeEventLog(
    factoryInterface.getEvent("MarketCreated"),
    [marketAddress, "Gold YES/NO", creatorAddress, deadline, feeBps]
  );
  return {
    async getNetwork() { return { chainId: 97n }; },
    async getCode() { return "0x60016000"; },
    async call(tx) {
      if (tx.to.toLowerCase() === factoryAddress.toLowerCase()) {
        const parsed = factoryInterface.parseTransaction({ data: tx.data });
        if (parsed.name === "isMarket") return factoryInterface.encodeFunctionResult(parsed.name, [true]);
        if (parsed.name === "token") return factoryInterface.encodeFunctionResult(parsed.name, [tokenAddress]);
      }
      const parsed = marketInterface.parseTransaction({ data: tx.data });
      const values = {
        factory: factoryAddress,
        owner: creatorAddress,
        token: tokenAddress,
        treasury: treasuryAddress,
        deadline,
        feeBps,
        resolved: false
      };
      return marketInterface.encodeFunctionResult(parsed.name, [values[parsed.name]]);
    },
    async getTransactionReceipt() {
      return {
        status: 1,
        to: factoryAddress,
        hash: txHash,
        from: overrides.receiptFrom ?? creatorAddress,
        blockNumber: 100,
        blockHash,
        logs: [{ address: factoryAddress, topics: event.topics, data: event.data }]
      };
    },
    async getBlockNumber() { return overrides.currentBlock ?? 110; },
    async getBlock() { return { hash: blockHash }; }
  };
}

test("read-only chain adapter verifies exact generic factory, market and creation event", async () => {
  const reader = createFuturesMarketChainReader({
    provider: mockProvider(),
    minimumConfirmations: 5,
    verifyContractCode: async () => true
  });
  const identity = await reader.readMarketIdentity({
    chainId: 97,
    factoryAddress,
    marketAddress,
    creationTransactionHash: txHash
  });
  assert.equal(identity.isRegistered, true);
  assert.equal(identity.marketFactory, factoryAddress);
  assert.equal(identity.creatorAddress, creatorAddress);
  assert.equal(identity.tokenAddress, tokenAddress);
  assert.equal(identity.treasuryAddress, treasuryAddress);
  assert.equal(identity.factoryTokenAddress, tokenAddress);
  assert.equal(identity.deadline, 1_800_000_000);
  assert.equal(identity.feeBps, 200);
  assert.equal(identity.confirmations, 11);
  assert.equal(identity.creationBlockNumber, 100);
  assert.equal(identity.creationBlockHash, blockHash);
  assert.match(identity.factoryRuntimeCodeHash, /^0x[a-f0-9]{64}$/);
  assert.match(identity.marketRuntimeCodeHash, /^0x[a-f0-9]{64}$/);
});

test("read-only chain adapter rejects a receipt below configured finality", async () => {
  const reader = createFuturesMarketChainReader({
    provider: mockProvider({ currentBlock: 102 }),
    minimumConfirmations: 5,
    verifyContractCode: async () => true
  });
  await assert.rejects(() => reader.readMarketIdentity({
    chainId: 97,
    factoryAddress,
    marketAddress,
    creationTransactionHash: txHash
  }), /CREATION_RECEIPT_NOT_FINAL/);
});

test("read-only chain adapter rejects a different network", async () => {
  const provider = mockProvider();
  provider.getNetwork = async () => ({ chainId: 56n });
  const reader = createFuturesMarketChainReader({ provider, verifyContractCode: async () => true });
  await assert.rejects(() => reader.readMarketIdentity({
    chainId: 97,
    factoryAddress,
    marketAddress,
    creationTransactionHash: txHash
  }), /CHAIN_ID_MISMATCH/);
});


test("chain adapter refuses to initialize without a deployed-bytecode verifier", () => {
  assert.throws(() => createFuturesMarketChainReader({ provider: mockProvider() }), /bytecode verifier is required/);
});

test("chain adapter blocks bytecode that does not match reviewed artifacts", async () => {
  const reader = createFuturesMarketChainReader({
    provider: mockProvider(),
    verifyContractCode: async ({ contractKind }) => contractKind === "MARKET_FACTORY"
  });
  await assert.rejects(() => reader.readMarketIdentity({
    chainId: 97,
    factoryAddress,
    marketAddress,
    creationTransactionHash: txHash
  }), /DEPLOYED_BYTECODE_UNVERIFIED/);
});


test("accepts contract-wallet creator when transaction sender differs from MarketCreated creator", async () => {
  const reader = createFuturesMarketChainReader({
    provider: mockProvider({ receiptFrom: "0x0000000000000000000000000000000000000005" }),
    minimumConfirmations: 5,
    verifyContractCode: async () => true
  });
  const identity = await reader.readMarketIdentity({
    chainId: 97,
    factoryAddress,
    marketAddress,
    creationTransactionHash: txHash
  });
  assert.equal(identity.creatorAddress, creatorAddress);
});

test("reviewed chain reader is wired to pinned artifacts and rejects unreviewed deployed bytecode", async () => {
  const reader = createReviewedFuturesMarketChainReader({ provider: mockProvider() });
  await assert.rejects(() => reader.readMarketIdentity({
    chainId: 97,
    factoryAddress,
    marketAddress,
    creationTransactionHash: txHash
  }), /DEPLOYED_BYTECODE_UNVERIFIED/);
});
