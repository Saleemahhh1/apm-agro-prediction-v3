import test from "node:test";
import assert from "node:assert/strict";
import { validateFuturesRegistryInput, registerExistingFuturesMarket } from "../src/services/futuresMarketRegistry.js";

const addr = (n) => `0x${String(n).padStart(40, "0")}`;
const base = () => {
  const cutoff = new Date(Date.now() + 60_000);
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
    feeBps: 200,
    creationTransactionHash: `0x${"a".repeat(64)}`,
    sourceEvidenceHash: "b".repeat(64),
    sourceEvidenceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    sourceRetrievedAt: new Date().toISOString(),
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
        tokenAddress: input.tokenAddress, deadline: input.onchainDeadline, feeBps: input.feeBps,
        resolved: false, creationTransactionHash: input.creationTransactionHash
      };
    }
  };
  const registryRepository = {
    async findByIdentity() { return null; },
    async create(value) { created = value; return { _id: "registry-1", ...value }; }
  };
  const evidenceRepository = { async append(value) { appended = value; } };
  const result = await registerExistingFuturesMarket({
    input, chainReader, registryRepository, evidenceRepository,
    expectedChainId: 97, expectedTokenAddress: input.tokenAddress
  });
  assert.equal(result.created, true);
  assert.equal(result.status, "REGISTERED_DORMANT");
  assert.equal(created.marketAddress, input.marketAddress.toLowerCase());
  assert.equal(appended.evidenceType, "ONCHAIN_CREATION");
});

test("blocks creator, token, fee, deadline and resolved-state mismatches", async () => {
  const input = base();
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash
  };
  const repos = {
    registryRepository: { async findByIdentity() { return null; }, async create(v) { return v; } },
    evidenceRepository: { async append() {} }
  };
  for (const [field, value, expected] of [
    ["creatorAddress", addr(9), "CREATOR_MISMATCH"],
    ["tokenAddress", addr(9), "TOKEN_MISMATCH"],
    ["feeBps", 300, "FEE_MISMATCH"],
    ["deadline", input.onchainDeadline + 1, "DEADLINE_MISMATCH"],
    ["resolved", true, "MARKET_NOT_UNRESOLVED"]
  ]) {
    const resultIdentity = { ...identity, [field]: value };
    await assert.rejects(() => registerExistingFuturesMarket({
      input, chainReader: { async readMarketIdentity() { return resultIdentity; } },
      ...repos, expectedChainId: 97, expectedTokenAddress: input.tokenAddress
    }), new RegExp(expected));
  }
});

test("does not overwrite a conflicting registry identity", async () => {
  const input = base();
  const identity = {
    chainId: 97, factoryAddress: input.factoryAddress, marketAddress: input.marketAddress,
    isRegistered: true, marketFactory: input.factoryAddress, creatorAddress: input.creatorAddress,
    tokenAddress: input.tokenAddress, deadline: input.onchainDeadline, feeBps: input.feeBps,
    resolved: false, creationTransactionHash: input.creationTransactionHash
  };
  await assert.rejects(() => registerExistingFuturesMarket({
    input, chainReader: { async readMarketIdentity() { return identity; } },
    registryRepository: {
      async findByIdentity() { return { sourceEvidenceHash: "different", providerContractId: input.providerContractId,
        contractMonth: input.contractMonth, onchainDeadline: input.onchainDeadline }; },
      async create() { throw new Error("must not create"); }
    },
    evidenceRepository: { async append() {} },
    expectedChainId: 97, expectedTokenAddress: input.tokenAddress
  }), /REGISTRY_IDENTITY_CONFLICT/);
});
