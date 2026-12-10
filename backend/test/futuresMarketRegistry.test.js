import test from "node:test";
import assert from "node:assert/strict";
import { validateFuturesRegistryInput, registerExistingFuturesMarket } from "../src/services/futuresMarketRegistry.js";

const addr = (n) => `0x${String(n).padStart(40, "0")}`;
const chainMetadata = () => ({
  creationBlockNumber: 100,
  creationBlockHash: `0x${"c".repeat(64)}`,
  factoryRuntimeCodeHash: `0x${"d".repeat(64)}`,
  marketRuntimeCodeHash: `0x${"e".repeat(64)}`
});
const base = () => {
  const cutoff = new Date(Math.ceil((Date.now() + 60_000) / 1000) * 1000);
  const deadline = Math.floor(cutoff.getTime() / 1000);
  return {
    chainId: 97,
    factoryAddress: addr(1),
    marketAddress: addr(2),
    product: "GOLD",
    exchange: "COMEX",
    exchangeTimezone: "America/Chicago",
    provider: "BARCHART",
    providerContractId: "GCZ26",
    contractMonth: "2026-12",
    targetTradeDate: "2026-12-10",
    officialLastTradeDate: "2026-12-28",
    settlementMethod: "OFFICIAL_DAILY_SETTLEMENT",
    settlementCurrency: "USD",
    settlementUnit: "USD per troy ounce",
    bettingCutoffAt: cutoff.toISOString(),
    onchainDeadline: deadline,
    creatorAddress: addr(3),
    tokenAddress: addr(4),
    treasuryAddress: addr(5),
    feeBps: 200,
    creationTransactionHash: `0x${"a".repeat(64)}`,
    sourceEvidenceHash: "b".repeat(64),
    sourceEvidenceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    sourceRetrievedAt: new Date().toISOString(),
    calendarEvidenceHash: "c".repeat(64),
    calendarEvidenceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    calendarRetrievedAt: new Date().toISOString(),
    calendarVersion: "cme-calendar-v1",
    contractMasterVersion: "cme-master-v1",
    policyVersion: "phase4-policy-v1",
    mappingVersion: "provider-map-v1"
  };
};

test("validates an exact, frozen generic-contract futures mapping", () => {
  const result = validateFuturesRegistryInput(base());
  assert.equal(result.providerContractId, "GCZ26");
  assert.equal(result.settlementMethod, "OFFICIAL_DAILY_SETTLEMENT");
  assert.equal(result.status, undefined);
});

test("rejects unsupported product, exchange mismatch, bad contract and deadline mismatch", () => {
  for (const mutate of [
    x => { x.product = "COPPER"; },
    x => { x.exchange = "NYMEX"; },
    x => { x.providerContractId = "GC"; },
    x => { x.settlementMethod = "LAST_TRADE"; },
    x => { x.officialLastTradeDate = x.targetTradeDate; },
    x => { x.onchainDeadline += 1; },
    x => { x.sourceEvidenceUrl = "https://example.com/fake"; },
    x => { x.calendarEvidenceHash = "not-a-hash"; },
    x => { x.calendarEvidenceUrl = "https://example.com/fake"; },
    x => { x.targetTradeDate = "2026-02-30"; }
  ]) {
    const input = base(); mutate(input);
    assert.throws(() => validateFuturesRegistryInput(input));
  }
});

test("registers only when the read-only on-chain identity exactly matches", async () => {
  const input = base();
  let created = null;
  let appended = null;
  const chainReader = {
    async readMarketIdentity() {
      return {
        chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
        isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
        tokenAddress: input.tokenAddress, treasuryAddress: input.treasuryAddress, factoryTokenAddress: input.tokenAddress, deadline: input.onchainDeadline, feeBps: input.feeBps,
        resolved: false, creationTransactionHash: input.creationTransactionHash,
        ...chainMetadata()
      };
    }
  };
  const registryRepository = {
    async findByIdentity() { return null; },
    async createWithEvidence(value, evidence) { created = value; appended = evidence; return { _id: "registry-1", ...value }; }
  };
  const result = await registerExistingFuturesMarket({
    input, chainReader, registryRepository,
    expectedChainId: 97, expectedFactoryAddress: input.factoryAddress, expectedTokenAddress: input.tokenAddress
  });
  assert.equal(result.created, true);
  assert.equal(result.status, "REGISTERED_DORMANT");
  assert.equal(created.marketAddress, input.marketAddress.toLowerCase());
  assert.equal(created.creationBlockNumber, 100);
  assert.equal(created.marketRuntimeCodeHash, chainMetadata().marketRuntimeCodeHash);
  assert.equal(appended.length, 2);
  assert.equal(appended[0].evidenceType, "CONTRACT_MASTER");
  assert.equal(appended[1].evidenceType, "EXCHANGE_CALENDAR");
});

test("blocks creator, token, fee, deadline and resolved-state mismatches", async () => {
  const input = base();
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, treasuryAddress: input.treasuryAddress,
    factoryTokenAddress: input.tokenAddress, deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash,
    ...chainMetadata()
  };
  const repos = {
    registryRepository: { async findByIdentity() { return null; }, async createWithEvidence(v) { return v; } },
  };
  for (const [field, value, expected] of [
    ["creatorAddress", addr(9), "CREATOR_MISMATCH"],
    ["tokenAddress", addr(9), "TOKEN_MISMATCH"],
    ["treasuryAddress", addr(9), "TREASURY_MISMATCH"],
    ["feeBps", 300, "FEE_MISMATCH"],
    ["deadline", input.onchainDeadline + 1, "DEADLINE_MISMATCH"],
    ["resolved", true, "MARKET_NOT_UNRESOLVED"]
  ]) {
    const resultIdentity = { ...identity, [field]: value };
    await assert.rejects(() => registerExistingFuturesMarket({
      input, chainReader: { async readMarketIdentity() { return resultIdentity; } },
      ...repos, expectedChainId: 97, expectedFactoryAddress: input.factoryAddress, expectedTokenAddress: input.tokenAddress
    }), new RegExp(expected));
  }
});

test("does not overwrite a conflicting registry identity", async () => {
  const input = base();
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, treasuryAddress: input.treasuryAddress,
    factoryTokenAddress: input.tokenAddress, deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash,
    ...chainMetadata()
  };
  await assert.rejects(() => registerExistingFuturesMarket({
    input, chainReader: { async readMarketIdentity() { return identity; } },
    registryRepository: {
      async findByIdentity() { return { sourceEvidenceHash: "different", providerContractId: input.providerContractId,
        contractMonth: input.contractMonth, onchainDeadline: input.onchainDeadline }; },
      async createWithEvidence() { throw new Error("must not create"); }
    },
    expectedChainId: 97, expectedFactoryAddress: input.factoryAddress, expectedTokenAddress: input.tokenAddress
  }), /REGISTRY_IDENTITY_CONFLICT/);
});


test("treats an exact duplicate registration as idempotent", async () => {
  const input = base();
  const normalized = { ...validateFuturesRegistryInput(input), ...chainMetadata(), status: "REGISTERED_DORMANT" };
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, treasuryAddress: input.treasuryAddress, factoryTokenAddress: input.tokenAddress,
    deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash,
    ...chainMetadata()
  };
  let createCalled = false;
  const result = await registerExistingFuturesMarket({
    input,
    chainReader: { async readMarketIdentity() { return identity; } },
    registryRepository: {
      async findByIdentity() { return normalized; },
      async createWithEvidence() { createCalled = true; throw new Error("must not create duplicate"); }
    },
    expectedChainId: 97,
    expectedFactoryAddress: input.factoryAddress,
    expectedTokenAddress: input.tokenAddress
  });
  assert.equal(result.created, false);
  assert.equal(result.status, "REGISTERED_DORMANT");
  assert.equal(createCalled, false);
});

test("rejects duplicate market identity if any frozen commercial or evidence field differs", async () => {
  const input = base();
  const normalized = { ...validateFuturesRegistryInput(input), ...chainMetadata(), status: "REGISTERED_DORMANT" };
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, treasuryAddress: input.treasuryAddress,
    factoryTokenAddress: input.tokenAddress,
    deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash,
    ...chainMetadata()
  };
  const existing = { ...normalized, settlementCurrency: "EUR" };
  await assert.rejects(() => registerExistingFuturesMarket({
    input,
    chainReader: { async readMarketIdentity() { return identity; } },
    registryRepository: {
      async findByIdentity() { return existing; },
      async createWithEvidence() { throw new Error("must not mutate existing record"); }
    },
    expectedChainId: 97,
    expectedFactoryAddress: input.factoryAddress,
    expectedTokenAddress: input.tokenAddress
  }), /REGISTRY_IDENTITY_CONFLICT/);
});


test("blocks registration against a factory outside the configured allowlist", async () => {
  const input = base();
  await assert.rejects(() => registerExistingFuturesMarket({
    input,
    chainReader: { async readMarketIdentity() { throw new Error("chain reader must not be called"); } },
    registryRepository: {
      async findByIdentity() { return null; },
      async createWithEvidence() { throw new Error("must not create"); }
    },
    expectedChainId: 97,
    expectedFactoryAddress: addr(9),
    expectedTokenAddress: input.tokenAddress
  }), /FACTORY_CONFIGURATION_MISMATCH/);
});


test("blocks registration when canonical creation or runtime bytecode evidence is missing", async () => {
  const input = base();
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, treasuryAddress: input.treasuryAddress,
    factoryTokenAddress: input.tokenAddress,
    deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash,
    ...chainMetadata()
  };
  for (const [field, value, expected] of [
    ["creationBlockNumber", -1, "CREATION_BLOCK_NUMBER_INVALID"],
    ["creationBlockHash", "bad", "CREATIONBLOCKHASH_INVALID"],
    ["factoryRuntimeCodeHash", "bad", "FACTORYRUNTIMECODEHASH_INVALID"],
    ["marketRuntimeCodeHash", undefined, "MARKETRUNTIMECODEHASH_INVALID"]
  ]) {
    const resultIdentity = { ...identity, [field]: value };
    await assert.rejects(() => registerExistingFuturesMarket({
      input,
      chainReader: { async readMarketIdentity() { return resultIdentity; } },
      registryRepository: {
        async findByIdentity() { return null; },
        async createWithEvidence() { throw new Error("must not persist incomplete chain evidence"); }
      },
      expectedChainId: 97,
      expectedFactoryAddress: input.factoryAddress,
      expectedTokenAddress: input.tokenAddress
    }), new RegExp(expected));
  }
});
