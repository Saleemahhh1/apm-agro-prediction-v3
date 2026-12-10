import test from "node:test";
import assert from "node:assert/strict";
import { buildPauseActionKey, buildPauseFailureTransition, KEEPER_MAX_ATTEMPTS } from "../src/services/keeperOutbox.js";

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


test("keeper retries use bounded exponential backoff and dead-letter at the attempt limit", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  const first = buildPauseFailureTransition({ attempts: 1, retryable: true, now });
  assert.equal(first.status, "QUEUED");
  assert.equal(first.nextAttemptAt.toISOString(), "2026-12-10T10:00:30.000Z");

  const second = buildPauseFailureTransition({ attempts: 2, retryable: true, now });
  assert.equal(second.status, "QUEUED");
  assert.equal(second.nextAttemptAt.toISOString(), "2026-12-10T10:01:00.000Z");

  const exhausted = buildPauseFailureTransition({ attempts: KEEPER_MAX_ATTEMPTS, retryable: true, now });
  assert.equal(exhausted.status, "DEAD_LETTER");
  assert.equal(exhausted.deadLetteredAt, now);
  assert.equal(exhausted.nextAttemptAt, null);
});

test("non-retryable keeper failures are terminal and invalid retry inputs are rejected", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");
  assert.deepEqual(buildPauseFailureTransition({ attempts: 1, retryable: false, now }), {
    status: "FAILED", nextAttemptAt: null, deadLetteredAt: null
  });
  assert.throws(() => buildPauseFailureTransition({ attempts: 0, retryable: true, now }));
  assert.throws(() => buildPauseFailureTransition({ attempts: 1, retryable: "yes", now }));
});
