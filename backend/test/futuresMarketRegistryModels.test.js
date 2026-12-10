import test from "node:test";
import assert from "node:assert/strict";
import FuturesMarketRegistry from "../src/models/FuturesMarketRegistry.js";
import FuturesMarketEvidence from "../src/models/FuturesMarketEvidence.js";

function validRegistry() {
  const cutoff = new Date(Date.now() + 120_000);
  return {
    chainId: 97,
    factoryAddress: "0x0000000000000000000000000000000000000001",
    marketAddress: "0x0000000000000000000000000000000000000002",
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
    bettingCutoffAt: cutoff,
    onchainDeadline: Math.floor(cutoff.getTime() / 1000),
    creatorAddress: "0x0000000000000000000000000000000000000003",
    tokenAddress: "0x0000000000000000000000000000000000000004",
    treasuryAddress: "0x0000000000000000000000000000000000000005",
    feeBps: 200,
    creationTransactionHash: `0x${"a".repeat(64)}`,
    creationBlockNumber: 123,
    creationBlockHash: `0x${"b".repeat(64)}`,
    factoryRuntimeCodeHash: `0x${"c".repeat(64)}`,
    marketRuntimeCodeHash: `0x${"d".repeat(64)}`,
    sourceEvidenceHash: "b".repeat(64),
    sourceEvidenceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    sourceRetrievedAt: new Date(),
    calendarEvidenceHash: "c".repeat(64),
    calendarEvidenceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    calendarRetrievedAt: new Date(),
    calendarVersion: "cme-calendar-v1",
    contractMasterVersion: "cme-master-v1",
    policyVersion: "phase4-policy-v1",
    mappingVersion: "provider-map-v1"
  };
}

test("futures registry schema accepts a complete immutable market binding", () => {
  const doc = new FuturesMarketRegistry(validRegistry());
  assert.equal(doc.validateSync(), undefined);
  assert.equal(FuturesMarketRegistry.schema.path("marketAddress").options.immutable, true);
  assert.equal(FuturesMarketRegistry.schema.path("contractMonth").options.immutable, true);
  assert.equal(FuturesMarketRegistry.schema.path("settlementMethod").options.immutable, true);
  assert.equal(FuturesMarketRegistry.schema.path("creationBlockHash").options.immutable, true);
  assert.equal(FuturesMarketRegistry.schema.path("marketRuntimeCodeHash").options.immutable, true);
  assert.equal(FuturesMarketRegistry.schema.path("treasuryAddress").options.immutable, true);
  const uniqueIndex = FuturesMarketRegistry.schema.indexes().find(([keys, options]) =>
    keys.chainId === 1 && keys.factoryAddress === 1 && keys.marketAddress === 1 && options.unique === true
  );
  assert.ok(uniqueIndex);
});

test("futures registry schema rejects invalid contract month and unknown fields", () => {
  const invalid = new FuturesMarketRegistry({ ...validRegistry(), contractMonth: "2026-13" });
  assert.ok(invalid.validateSync());
  assert.throws(() => new FuturesMarketRegistry({ ...validRegistry(), mutableContract: "GCZ26" }));
});

test("futures evidence schema enforces immutable digest records and unique evidence identity", () => {
  const evidence = new FuturesMarketEvidence({
    registryId: "507f1f77bcf86cd799439011",
    evidenceType: "CONTRACT_MASTER",
    sourceAuthority: "CME",
    sourceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    evidenceHash: "d".repeat(64),
    retrievedAt: new Date(),
    version: "cme-master-v1"
  });
  assert.equal(evidence.validateSync(), undefined);
  assert.equal(FuturesMarketEvidence.schema.path("evidenceHash").options.immutable, true);
  assert.ok(FuturesMarketEvidence.schema.indexes().some(([keys, options]) =>
    keys.registryId === 1 && keys.evidenceType === 1 && keys.evidenceHash === 1 && options.unique === true
  ));
});
