import test from "node:test";
import assert from "node:assert/strict";
import { buildPauseActionKey } from "../src/services/keeperOutbox.js";

const valid = {
  chainId: 97,
  factoryAddress: "0x0000000000000000000000000000000000000001",
  marketAddress: "0x0000000000000000000000000000000000000002",
  reasonCode: "quote_stale",
  evidenceHash: "a".repeat(64),
  policyVersion: "phase4-v1"
};

test("creates deterministic idempotency keys for the exact market and evidence", () => {
  const first = buildPauseActionKey(valid);
  assert.equal(first, buildPauseActionKey({ ...valid }));
  assert.match(first, /^[a-f0-9]{64}$/);
});

test("scopes idempotency to market, chain, evidence and policy version", () => {
  const first = buildPauseActionKey(valid);
  assert.notEqual(first, buildPauseActionKey({ ...valid, marketAddress: "0x0000000000000000000000000000000000000003" }));
  assert.notEqual(first, buildPauseActionKey({ ...valid, chainId: 56 }));
  assert.notEqual(first, buildPauseActionKey({ ...valid, evidenceHash: "b".repeat(64) }));
  assert.notEqual(first, buildPauseActionKey({ ...valid, policyVersion: "phase4-v2" }));
});

test("rejects malformed chain IDs, addresses, reason codes, hashes and policy versions", () => {
  for (const input of [
    { ...valid, chainId: 0 },
    { ...valid, chainId: 1.5 },
    { ...valid, factoryAddress: "not-an-address" },
    { ...valid, marketAddress: "0x1234" },
    { ...valid, reasonCode: "Quote Stale" },
    { ...valid, evidenceHash: "not-a-hash" },
    { ...valid, policyVersion: "" }
  ]) assert.throws(() => buildPauseActionKey(input));
});

import { buildPauseFailureFilter } from "../src/services/keeperOutbox.js";

test("failure updates require the exact current worker fencing token and an unexpired lease", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  const filter = buildPauseFailureFilter({
    actionId: "action-id",
    workerId: "worker-001",
    fencingToken: 7,
    now
  });
  assert.deepEqual(filter, {
    _id: "action-id",
    status: "LEASED",
    leaseOwner: "worker-001",
    fencingToken: 7,
    leaseUntil: { $gt: now }
  });
  assert.throws(() => buildPauseFailureFilter({
    actionId: "action-id", workerId: "worker-001", fencingToken: 0, now
  }));
  assert.throws(() => buildPauseFailureFilter({
    actionId: "action-id", workerId: "worker-001", fencingToken: 7, now: new Date("invalid")
  }));
});
