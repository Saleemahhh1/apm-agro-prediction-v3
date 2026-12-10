import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import FuturesMarketRegistry from "../src/models/FuturesMarketRegistry.js";
import FuturesMarketEvidence from "../src/models/FuturesMarketEvidence.js";
import { createFuturesMarketRegistryRepository } from "../src/repositories/futuresMarketRegistryRepository.js";

const uri = process.env.APM_FUTURES_MONGO_REPLICA_URI;

function registryFixture(marketSuffix = "2") {
  const cutoff = new Date(Date.now() + 15 * 60_000);
  return {
    chainId: 97,
    factoryAddress: "0x0000000000000000000000000000000000000001",
    marketAddress: `0x000000000000000000000000000000000000000${marketSuffix}`,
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
    creationBlockHash: `0x${"f".repeat(64)}`,
    factoryRuntimeCodeHash: `0x${"1".repeat(64)}`,
    marketRuntimeCodeHash: `0x${"2".repeat(64)}`,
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

function evidenceFixture(type, hash) {
  return {
    evidenceType: type,
    sourceAuthority: "CME",
    sourceUrl: "https://www.cmegroup.com/markets/metals/precious/gold.html",
    evidenceHash: hash,
    retrievedAt: new Date(),
    version: "cme-evidence-v1"
  };
}

test("MongoDB replica-set transactions persist registry and evidence atomically", {
  skip: !uri ? "APM_FUTURES_MONGO_REPLICA_URI is not configured." : false
}, async () => {
  const dbName = `apm_futures_registry_test_${process.pid}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10_000 });
  try {
    await mongoose.connection.dropDatabase();
    await FuturesMarketRegistry.syncIndexes();
    await FuturesMarketEvidence.syncIndexes();

    const repository = createFuturesMarketRegistryRepository();
    const first = registryFixture("2");
    const created = await repository.createWithEvidence(first, [
      evidenceFixture("CONTRACT_MASTER", "d".repeat(64)),
      evidenceFixture("EXCHANGE_CALENDAR", "e".repeat(64))
    ]);
    assert.ok(created._id);

    const stored = await FuturesMarketRegistry.findById(created._id).lean();
    const evidence = await FuturesMarketEvidence.find({ registryId: created._id }).lean();
    assert.equal(stored.marketAddress, first.marketAddress.toLowerCase());
    assert.equal(evidence.length, 2);

    await assert.rejects(() => repository.createWithEvidence(registryFixture("5"), [
      evidenceFixture("CONTRACT_MASTER", "f".repeat(64)),
      evidenceFixture("CONTRACT_MASTER", "f".repeat(64))
    ]));
    assert.equal(await FuturesMarketRegistry.countDocuments({ marketAddress: registryFixture("5").marketAddress.toLowerCase() }), 0);

    await assert.rejects(() => repository.createWithEvidence(first, [
      evidenceFixture("CONTRACT_MASTER", "1".repeat(64)),
      evidenceFixture("EXCHANGE_CALENDAR", "2".repeat(64))
    ]), error => error?.code === 11000);
    assert.equal(await FuturesMarketRegistry.countDocuments({ marketAddress: first.marketAddress.toLowerCase() }), 1);

    const indexes = await FuturesMarketRegistry.collection.indexes();
    assert.ok(indexes.some(index =>
      index.name === "uniq_futures_market_chain_factory_market" && index.unique === true
    ));
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
