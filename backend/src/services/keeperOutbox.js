import { createHash } from "node:crypto";
import { getAddress } from "ethers";
import KeeperAction from "../models/KeeperAction.js";

const REASON_CODE = /^[a-z][a-z0-9_]{2,99}$/;
const POLICY_VERSION = /^[a-zA-Z0-9._-]{1,64}$/;
export const KEEPER_MAX_ATTEMPTS = 5;
const RETRY_BASE_BACKOFF_MS = 30_000;
const RETRY_MAX_BACKOFF_MS = 15 * 60_000;

function normalizeAddress(value, field) {
  try { return getAddress(value).toLowerCase(); }
  catch { throw new TypeError(`${field} must be a valid EVM address.`); }
}

export function buildPauseActionKey({ chainId, factoryAddress, marketAddress, reasonCode, evidenceHash, policyVersion }) {
  const normalized = {
    action: "PAUSE_MARKET",
    chainId,
    factoryAddress: normalizeAddress(factoryAddress, "factoryAddress"),
    marketAddress: normalizeAddress(marketAddress, "marketAddress"),
    reasonCode,
    evidenceHash,
    policyVersion
  };
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new TypeError("chainId must be a positive safe integer.");
  if (!REASON_CODE.test(reasonCode || "")) throw new TypeError("reasonCode is invalid.");
  if (!/^[a-f0-9]{64}$/.test(evidenceHash || "")) throw new TypeError("evidenceHash must be a SHA-256 hex digest.");
  if (!POLICY_VERSION.test(policyVersion || "")) throw new TypeError("policyVersion is invalid.");
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

/**
 * Persist an idempotent PAUSE-only request. This function deliberately accepts
 * a digest, not browser-supplied quote/calendar objects or private evidence.
 * The caller must be a trusted internal evaluator after source verification.
 */
export async function enqueueMarketPause(input) {
  const actionKey = buildPauseActionKey(input);
  const document = {
    actionKey,
    action: "PAUSE_MARKET",
    chainId: input.chainId,
    factoryAddress: normalizeAddress(input.factoryAddress, "factoryAddress"),
    marketAddress: normalizeAddress(input.marketAddress, "marketAddress"),
    reasonCode: input.reasonCode,
    evidenceHash: input.evidenceHash,
    policyVersion: input.policyVersion,
    status: "QUEUED"
  };
  try {
    const result = await KeeperAction.findOneAndUpdate(
      { actionKey },
      { $setOnInsert: document },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    ).lean();
    return { createdOrExisting: true, action: result };
  } catch (error) {
    // Duplicate-key races are safe: the unique actionKey is the idempotency boundary.
    if (error?.code !== 11000) throw error;
    const existing = await KeeperAction.findOne({ actionKey }).lean();
    if (!existing) throw error;
    return { createdOrExisting: true, action: existing };
  }
}

/**
 * Atomic, per-record lease claim. Expired leases may be reclaimed; the
 * monotonically increasing fencingToken prevents an old worker from writing.
 */
export async function claimNextPauseAction({ workerId, leaseMs = 30_000, now = new Date() } = {}) {
  if (typeof workerId !== "string" || !/^[a-zA-Z0-9._:-]{3,100}$/.test(workerId)) {
    throw new TypeError("workerId is invalid.");
  }
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 5_000 || leaseMs > 120_000) {
    throw new TypeError("leaseMs must be between 5 and 120 seconds.");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("now must be a valid Date.");
  return KeeperAction.findOneAndUpdate(
    {
      action: "PAUSE_MARKET",
      attempts: { $lt: KEEPER_MAX_ATTEMPTS },
      $or: [
        { status: "QUEUED", $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] },
        { status: "LEASED", leaseUntil: { $lte: now } }
      ]
    },
    {
      $set: { status: "LEASED", leaseOwner: workerId, leaseUntil: new Date(now.getTime() + leaseMs) },
      $inc: { attempts: 1, fencingToken: 1 }
    },
    { sort: { createdAt: 1 }, returnDocument: "after" }
  ).lean();
}

export async function markPauseSubmitted({ actionId, workerId, fencingToken, transactionHash, now = new Date() } = {}) {
  if (typeof transactionHash !== "string" || !/^0x[a-fA-F0-9]{64}$/.test(transactionHash)) {
    throw new TypeError("transactionHash must be a valid transaction hash.");
  }
  return KeeperAction.findOneAndUpdate(
    { _id: actionId, status: "LEASED", leaseOwner: workerId, fencingToken, leaseUntil: { $gt: now } },
    { $set: { status: "SUBMITTED", transactionHash: transactionHash.toLowerCase(), submittedAt: now, leaseOwner: null, leaseUntil: null } },
    { returnDocument: "after" }
  ).lean();
}

export async function markPauseConfirmed({ actionId, transactionHash, now = new Date() } = {}) {
  return KeeperAction.findOneAndUpdate(
    { _id: actionId, action: "PAUSE_MARKET", status: "SUBMITTED", transactionHash: String(transactionHash || "").toLowerCase() },
    { $set: { status: "CONFIRMED", confirmedAt: now, failureCode: null } },
    { returnDocument: "after" }
  ).lean();
}

export function buildPauseFailureFilter({ actionId, workerId, fencingToken, now = new Date() } = {}) {
  if (typeof workerId !== "string" || !/^[a-zA-Z0-9._:-]{3,100}$/.test(workerId)) throw new TypeError("workerId is invalid.");
  if (!Number.isSafeInteger(fencingToken) || fencingToken < 1) throw new TypeError("fencingToken must be a positive safe integer.");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("now must be a valid Date.");
  return { _id: actionId, status: "LEASED", leaseOwner: workerId, fencingToken, leaseUntil: { $gt: now } };
}

export function buildPauseFailureTransition({ attempts, retryable = false, now = new Date(), baseBackoffMs = RETRY_BASE_BACKOFF_MS, maxAttempts = KEEPER_MAX_ATTEMPTS } = {}) {
  if (!Number.isSafeInteger(attempts) || attempts < 1) throw new TypeError("attempts must be a positive integer.");
  if (typeof retryable !== "boolean") throw new TypeError("retryable must be boolean.");
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("now must be a valid Date.");
  if (!Number.isSafeInteger(baseBackoffMs) || baseBackoffMs < 1 || baseBackoffMs > RETRY_MAX_BACKOFF_MS) throw new TypeError("baseBackoffMs is invalid.");
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) throw new TypeError("maxAttempts is invalid.");
  if (!retryable) return { status: "FAILED", nextAttemptAt: null, deadLetteredAt: null };
  if (attempts >= maxAttempts) return { status: "DEAD_LETTER", nextAttemptAt: null, deadLetteredAt: now };
  const delay = Math.min(baseBackoffMs * (2 ** Math.max(0, attempts - 1)), RETRY_MAX_BACKOFF_MS);
  return { status: "QUEUED", nextAttemptAt: new Date(now.getTime() + delay), deadLetteredAt: null };
}

export async function markPauseFailed({ actionId, workerId, fencingToken, failureCode, retryable = false, now = new Date() } = {}) {
  if (!REASON_CODE.test(failureCode || "")) throw new TypeError("failureCode is invalid.");
  const filter = buildPauseFailureFilter({ actionId, workerId, fencingToken, now });
  const current = await KeeperAction.findOne(filter).lean();
  if (!current) return null;
  const transition = buildPauseFailureTransition({ attempts: current.attempts, retryable, now });
  return KeeperAction.findOneAndUpdate({ ...filter, attempts: current.attempts }, { $set: { ...transition, failureCode, leaseOwner: null, leaseUntil: null } }, { returnDocument: "after" }).lean();
}

export async function deadLetterExhaustedPauseActions({ now = new Date() } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new TypeError("now must be a valid Date.");
  const result = await KeeperAction.updateMany({ action: "PAUSE_MARKET", attempts: { $gte: KEEPER_MAX_ATTEMPTS }, $or: [{ status: "QUEUED" }, { status: "LEASED", leaseUntil: { $lte: now } }] }, { $set: { status: "DEAD_LETTER", failureCode: "attempt_limit_exhausted", leaseOwner: null, leaseUntil: null, nextAttemptAt: null, deadLetteredAt: now } });
  return { modifiedCount: result.modifiedCount ?? 0 };
}
