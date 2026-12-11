import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { issueWalletLinkChallenge, issueWalletLoginChallenge } from "../src/utils/walletChallengeIssuance.js";

const hash = value => createHash("sha256").update(value).digest("hex");
const now = new Date("2026-12-11T12:00:00.000Z");
const id = "0123456789abcdef01234567";

test("wallet-link challenge issuance atomically stores a hashed, expiring nonce", async () => {
  let call;
  const UserModel = {
    async findOneAndUpdate(filter, update, options) {
      call = { filter, update, options };
      return { _id: id };
    }
  };
  const result = await issueWalletLinkChallenge({ UserModel, userId: id, now, nonce: "link-nonce" });
  assert.deepEqual(call.filter, { _id: id });
  assert.equal(call.update.$set.walletLinkNonceHash, hash("link-nonce"));
  assert.equal(call.update.$set.walletLinkNonceExpiresAt.toISOString(), "2026-12-11T12:05:00.000Z");
  assert.ok(result.message.includes("\n"));
  assert.equal(result.message.includes("\\n"), false);
  assert.deepEqual(result, {
    message: [
      "APM-Agro Wallet Ownership Verification",
      "This signature links the wallet to your APM-Agro account.",
      "It does not authorize transactions or token transfers.",
      `Account: ${id}`,
      "Nonce: link-nonce",
      "Issued At: 2026-12-11T12:00:00.000Z"
    ].join("\n"),
    expiresInSeconds: 300
  });
});

test("wallet-login challenge binds issuance to the still-linked wallet", async () => {
  let call;
  const user = { _id: id, walletAddress: "0x1111111111111111111111111111111111111111" };
  const UserModel = {
    async findOneAndUpdate(filter, update) {
      call = { filter, update };
      return { _id: id };
    }
  };
  const result = await issueWalletLoginChallenge({ UserModel, user, now, nonce: "login-nonce" });
  assert.deepEqual(call.filter, { _id: id, walletAddress: user.walletAddress });
  assert.equal(call.update.$set.walletLoginNonceHash, hash("login-nonce"));
  assert.equal(result.expiresInSeconds, 300);
});

test("wallet-login challenge fails closed if wallet was unlinked during issuance", async () => {
  const UserModel = { async findOneAndUpdate() { return null; } };
  const result = await issueWalletLoginChallenge({
    UserModel,
    user: { _id: id, walletAddress: "0x1111111111111111111111111111111111111111" },
    now,
    nonce: "login-nonce"
  });
  assert.equal(result, null);
});
