import test from "node:test";
import assert from "node:assert/strict";
import { createFuturesMarketRegistryRepository } from "../src/repositories/futuresMarketRegistryRepository.js";

test("creates registry and initial evidence inside one Mongo transaction", async () => {
  const session = {
    transactionStarted: false,
    transactionCommitted: false,
    async withTransaction(callback) {
      this.transactionStarted = true;
      await callback();
      this.transactionCommitted = true;
    },
    async endSession() { this.ended = true; }
  };
  const calls = [];
  const connection = { async startSession() { return session; } };
  const RegistryModel = {
    async findOne(filter) { return { lean: async () => ({ ...filter }) }; },
    async create(docs, options) {
      calls.push({ type: "registry", session: options.session, value: docs[0] });
      return [{ _id: "registry-123", toObject: () => ({ _id: "registry-123", ...docs[0] }) }];
    }
  };
  const EvidenceModel = {
    async create(docs, options) {
      calls.push({ type: "evidence", session: options.session, value: docs });
      return docs;
    }
  };
  const repository = createFuturesMarketRegistryRepository({ connection, RegistryModel, EvidenceModel });
  const result = await repository.createWithEvidence(
    { chainId: 97, marketAddress: "0xmarket" },
    [
      { evidenceType: "CONTRACT_MASTER", evidenceHash: "a".repeat(64) },
      { evidenceType: "EXCHANGE_CALENDAR", evidenceHash: "b".repeat(64) }
    ]
  );
  assert.equal(session.transactionStarted, true);
  assert.equal(session.transactionCommitted, true);
  assert.equal(session.ended, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].session, session);
  assert.equal(calls[1].session, session);
  assert.equal(calls[1].value[0].registryId, "registry-123");
  assert.equal(calls[1].value.length, 2);
  assert.equal(result._id, "registry-123");
});

test("ends the Mongo session if the evidence write fails", async () => {
  const session = {
    async withTransaction(callback) { await callback(); },
    async endSession() { this.ended = true; }
  };
  const repository = createFuturesMarketRegistryRepository({
    connection: { async startSession() { return session; } },
    RegistryModel: {
      async findOne() { return { lean: async () => null }; },
      async create(docs) { return [{ _id: "registry-456", toObject: () => docs[0] }]; }
    },
    EvidenceModel: { async create() { throw new Error("evidence_write_failed"); } }
  });
  await assert.rejects(() => repository.createWithEvidence(
    { chainId: 97 },
    [
      { evidenceType: "CONTRACT_MASTER" },
      { evidenceType: "EXCHANGE_CALENDAR" }
    ]
  ), /evidence_write_failed/);
  assert.equal(session.ended, true);
});
