import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import User from "../src/models/User.js";
import authRoutes from "../src/routes/auth.js";
import { isEmailConfigured } from "../src/services/email.js";

async function withServer(t, configure) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/auth", authRoutes);
  app.use((error, _req, res, _next) => {
    res.status(500).json({ message: "An unexpected server error occurred." });
  });
  configure?.(app);
  const server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function setEnv(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

test("password reset route atomically consumes the token and revokes sessions", async t => {
  setEnv(t, { COOKIE_NAME: "apm_session", NODE_ENV: "test" });
  let call;
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    call = { filter, update, options };
    return { _id: "0123456789abcdef01234567" };
  });
  const base = await withServer(t);
  const response = await fetch(`${base}/api/auth/reset-password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: "single-use-token", password: "a-strong-password-123" })
  });
  assert.equal(response.status, 200);
  assert.equal(call.filter.passwordResetTokenHash.length, 64);
  assert.deepEqual(call.update.$inc, { sessionVersion: 1 });
  assert.equal(call.update.$set.passwordHash.length > 0, true);
  assert.deepEqual(call.update.$unset, {
    passwordResetTokenHash: "",
    passwordResetExpiresAt: ""
  });
});

test("email verification route atomically consumes its verification token", async t => {
  setEnv(t, { CLIENT_URL: "http://localhost:5173" });
  let call;
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    call = { filter, update, options };
    return { _id: "0123456789abcdef01234567" };
  });
  const base = await withServer(t);
  const response = await fetch(`${base}/api/auth/verify-email?token=verification-token`, { redirect: "manual" });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "http://localhost:5173/?emailVerification=success");
  assert.equal(call.filter.emailVerificationTokenHash.length, 64);
  assert.deepEqual(call.filter.emailVerifiedAt, null);
  assert.deepEqual(call.update.$unset, {
    emailVerificationTokenHash: "",
    emailVerificationExpiresAt: "",
    emailVerificationLastSentAt: ""
  });
});

test("failed reset-email delivery revokes only its token and retains cooldown", async t => {
  setEnv(t, {
    RESEND_API_KEY: "test-resend-key",
    EMAIL_FROM: "APM Test <test@example.com>",
    CLIENT_URL: "http://localhost:5173"
  });
  assert.equal(process.env.RESEND_API_KEY, "test-resend-key");
  assert.equal(process.env.EMAIL_FROM, "APM Test <test@example.com>");
  assert.equal(isEmailConfigured(), true);
  let issuance;
  let rollback;
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    issuance = { filter, update, options };
    return { _id: "0123456789abcdef01234567", email: "farmer@example.com" };
  });
  t.mock.method(User, "updateOne", async (filter, update) => {
    rollback = { filter, update };
    return { modifiedCount: 1 };
  });
  const originalFetch = globalThis.fetch.bind(globalThis);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).startsWith("https://api.resend.com/emails")) {
      return new Response("provider detail must not leak", { status: 503 });
    }
    return originalFetch(url, options);
  });
  const base = await withServer(t);
  const response = await fetch(`${base}/api/auth/forgot-password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "farmer@example.com" })
  });
  assert.equal(response.status, 500);
  assert.equal(issuance.filter.email, "farmer@example.com");
  assert.equal(issuance.update.$set.passwordResetLastSentAt instanceof Date, true);
  assert.equal(rollback.filter._id, "0123456789abcdef01234567");
  assert.equal(rollback.filter.passwordResetTokenHash, issuance.update.$set.passwordResetTokenHash);
  assert.deepEqual(rollback.update.$unset, {
    passwordResetTokenHash: "",
    passwordResetExpiresAt: ""
  });
  assert.equal("passwordResetLastSentAt" in rollback.update.$unset, false);
});

test("password-change confirmation atomically consumes OTP and revokes sessions", async t => {
  const userId = "0123456789abcdef01234567";
  const secret = "test-secret-with-at-least-32-characters-long";
  setEnv(t, { COOKIE_NAME: "apm_session", JWT_SECRET: secret, NODE_ENV: "test" });
  const authUser = { _id: userId, id: userId, emailVerifiedAt: new Date(), sessionVersion: 2 };
  const otpUser = {
    _id: userId,
    passwordChangeOtpHash: createHash("sha256").update("123456").digest("hex"),
    passwordChangeOtpExpiresAt: new Date(Date.now() + 60_000),
    passwordChangeOtpAttempts: 0
  };
  let updateCall;
  t.mock.method(User, "findById", () => ({
    select: async projection => projection.includes("passwordChangeOtpHash") ? otpUser : authUser
  }));
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    updateCall = { filter, update, options };
    return { _id: userId, sessionVersion: 3 };
  });
  const base = await withServer(t);
  const token = jwt.sign({ sv: 2 }, secret, { subject: userId, issuer: "apm-agro", expiresIn: "1h" });
  const response = await fetch(`${base}/api/auth/password-change/confirm`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `apm_session=${token}`
    },
    body: JSON.stringify({ code: "123456", newPassword: "a-new-strong-password-123" })
  });
  assert.equal(response.status, 200);
  assert.equal(updateCall.filter._id, userId);
  assert.equal(updateCall.filter.passwordChangeOtpHash, otpUser.passwordChangeOtpHash);
  assert.equal(updateCall.filter.passwordChangeOtpExpiresAt.$gt instanceof Date, true);
  assert.deepEqual(updateCall.filter.passwordChangeOtpAttempts, { $lt: 5 });
  assert.deepEqual(updateCall.update.$inc, { sessionVersion: 1 });
  assert.equal(updateCall.update.$set.passwordHash.length > 0, true);
  assert.deepEqual(updateCall.update.$unset, {
    passwordChangeOtpHash: "",
    passwordChangeOtpExpiresAt: "",
    passwordChangeOtpLastSentAt: ""
  });
});

test("account deletion requires confirmation and conditionally matches the verified password hash", async t => {
  const userId = "0123456789abcdef01234567";
  const secret = "test-secret-with-at-least-32-characters-long";
  const passwordHash = await bcrypt.hash("current-password", 4);
  setEnv(t, { COOKIE_NAME: "apm_session", JWT_SECRET: secret, NODE_ENV: "test" });
  const authUser = { _id: userId, id: userId, emailVerifiedAt: new Date(), sessionVersion: 2 };
  const passwordUser = { _id: userId, id: userId, passwordHash };
  let deletionFilter;
  t.mock.method(User, "findById", () => ({
    select: async projection => projection === "-passwordHash" ? authUser : passwordUser
  }));
  t.mock.method(User, "deleteOne", async filter => {
    deletionFilter = filter;
    return { deletedCount: 1 };
  });
  const base = await withServer(t);
  const token = jwt.sign({ sv: 2 }, secret, { subject: userId, issuer: "apm-agro", expiresIn: "1h" });
  const response = await fetch(`${base}/api/auth/account`, {
    method: "DELETE",
    headers: {
      "content-type": "application/json",
      cookie: `apm_session=${token}`
    },
    body: JSON.stringify({ confirmation: "DELETE MY APM ACCOUNT", password: "current-password" })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(deletionFilter, { _id: userId, passwordHash });
});

test("wallet unlink conditionally matches the verified password hash", async t => {
  const userId = "0123456789abcdef01234567";
  const secret = "test-secret-with-at-least-32-characters-long";
  const passwordHash = await bcrypt.hash("current-password", 4);
  setEnv(t, { COOKIE_NAME: "apm_session", JWT_SECRET: secret, NODE_ENV: "test" });
  const authUser = { _id: userId, id: userId, emailVerifiedAt: new Date(), sessionVersion: 2 };
  const passwordUser = {
    _id: userId, id: userId, passwordHash, fullName: "APM Test",
    email: "farmer@example.com", phoneNumber: "+2348000000000",
    country: "Nigeria", state: "Kano", postalCode: "",
    currencyCode: "NGN", currencySymbol: "₦",
    emailVerifiedAt: new Date(), walletAddress: "0x1111111111111111111111111111111111111111"
  };
  let updateCall;
  t.mock.method(User, "findById", () => ({
    select: async projection => projection === "-passwordHash" ? authUser : passwordUser
  }));
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    updateCall = { filter, update, options };
    return { ...passwordUser, walletAddress: undefined };
  });
  const base = await withServer(t);
  const token = jwt.sign({ sv: 2 }, secret, { subject: userId, issuer: "apm-agro", expiresIn: "1h" });
  const response = await fetch(`${base}/api/auth/wallet-link`, {
    method: "DELETE",
    headers: {
      "content-type": "application/json",
      cookie: `apm_session=${token}`
    },
    body: JSON.stringify({ password: "current-password" })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(updateCall.filter, { _id: userId, passwordHash });
  assert.equal("walletAddress" in updateCall.update.$unset, true);
  assert.equal("walletLoginNonceHash" in updateCall.update.$unset, true);
});


test("resend-verification atomically issues a hashed token and sends only to an unverified account", async t => {
  setEnv(t, {
    RESEND_API_KEY: "test-resend-key",
    EMAIL_FROM: "APM Test <test@example.com>",
    API_PUBLIC_URL: "https://api.example.test"
  });
  let issuance;
  let delivery;
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    issuance = { filter, update, options };
    return { _id: "0123456789abcdef01234567", email: "farmer@example.com" };
  });
  const originalFetch = globalThis.fetch.bind(globalThis);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).startsWith("https://api.resend.com/emails")) {
      delivery = { url: String(url), options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ id: "email-test-id" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    return originalFetch(url, options);
  });
  const base = await withServer(t);
  const response = await fetch(`${base}/api/auth/resend-verification`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: " Farmer@Example.com " })
  });
  assert.equal(response.status, 200);
  assert.equal(issuance.filter.email, "farmer@example.com");
  assert.deepEqual(issuance.filter.emailVerifiedAt, null);
  assert.equal(issuance.update.$set.emailVerificationTokenHash.length, 64);
  assert.equal(issuance.update.$set.emailVerificationExpiresAt instanceof Date, true);
  assert.equal(issuance.update.$set.emailVerificationLastSentAt instanceof Date, true);
  assert.equal(delivery.body.to[0], "farmer@example.com");
  assert.match(delivery.body.html, /https:\/\/api\.example\.test\/api\/auth\/verify-email\?token=/);
  assert.equal(delivery.body.html.includes(issuance.update.$set.emailVerificationTokenHash), false);
});

test("failed verification-email delivery revokes only the issued token and keeps the cooldown", async t => {
  setEnv(t, {
    RESEND_API_KEY: "test-resend-key",
    EMAIL_FROM: "APM Test <test@example.com>",
    API_PUBLIC_URL: "https://api.example.test"
  });
  let issuance;
  let rollback;
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    issuance = { filter, update, options };
    return { _id: "0123456789abcdef01234567", email: "farmer@example.com" };
  });
  t.mock.method(User, "updateOne", async (filter, update) => {
    rollback = { filter, update };
    return { modifiedCount: 1 };
  });
  const originalFetch = globalThis.fetch.bind(globalThis);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url).startsWith("https://api.resend.com/emails")) {
      return new Response("provider response must remain private", { status: 503 });
    }
    return originalFetch(url, options);
  });
  const base = await withServer(t);
  const response = await fetch(`${base}/api/auth/resend-verification`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "farmer@example.com" })
  });
  assert.equal(response.status, 500);
  assert.equal(rollback.filter._id, "0123456789abcdef01234567");
  assert.equal(rollback.filter.emailVerificationTokenHash, issuance.update.$set.emailVerificationTokenHash);
  assert.deepEqual(rollback.update.$unset, {
    emailVerificationTokenHash: "",
    emailVerificationExpiresAt: ""
  });
  assert.equal("emailVerificationLastSentAt" in rollback.update.$unset, false);
});


test("wallet recovery route consumes a valid signed challenge and revokes prior sessions", async t => {
  const { Wallet } = await import("ethers");
  const userId = "0123456789abcdef01234567";
  const wallet = Wallet.createRandom();
  const secret = "test-secret-with-at-least-32-characters-long";
  setEnv(t, { COOKIE_NAME: "apm_session", JWT_SECRET: secret, NODE_ENV: "test" });
  const user = {
    _id: userId, id: userId, walletAddress: wallet.address.toLowerCase(),
    walletLoginNonceHash: null, walletLoginNonceExpiresAt: null,
    emailVerifiedAt: new Date(), sessionVersion: 2, fullName: "APM Test",
    email: "farmer@example.com", currencyCode: "NGN", currencySymbol: "₦"
  };
  let findOneCalls = 0;
  let challengeIssuance;
  let recoveryUpdate;
  t.mock.method(User, "findOne", (...args) => {
    findOneCalls += 1;
    if (findOneCalls === 1) return Promise.resolve(user);
    return { select: async () => user };
  });
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    if (!challengeIssuance) {
      challengeIssuance = { filter, update, options };
      return { _id: userId };
    }
    recoveryUpdate = { filter, update, options };
    return { ...user, sessionVersion: 3 };
  });
  const base = await withServer(t);
  const challengeResponse = await fetch(`${base}/api/auth/wallet-login/challenge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: wallet.address })
  });
  assert.equal(challengeResponse.status, 200);
  const challenge = await challengeResponse.json();
  const nonce = challenge.message.match(/^Nonce: ([a-f0-9]{64})$/m)?.[1];
  assert.ok(nonce);
  user.walletLoginNonceHash = createHash("sha256").update(nonce).digest("hex");
  user.walletLoginNonceExpiresAt = new Date(Date.now() + 5 * 60_000);
  const signature = await wallet.signMessage(challenge.message);
  const response = await fetch(`${base}/api/auth/wallet-login/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: wallet.address, message: challenge.message, signature })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(recoveryUpdate.update.$inc, { sessionVersion: 1 });
  assert.equal(recoveryUpdate.filter.walletLoginNonceHash, user.walletLoginNonceHash);
  assert.deepEqual(recoveryUpdate.update.$unset, {
    walletLoginNonceHash: "",
    walletLoginNonceExpiresAt: ""
  });
  assert.match(response.headers.get("set-cookie") || "", /apm_session=/);
});

test("wallet recovery route rejects a challenge that another request already consumed", async t => {
  const { Wallet } = await import("ethers");
  const userId = "0123456789abcdef01234567";
  const wallet = Wallet.createRandom();
  const secret = "test-secret-with-at-least-32-characters-long";
  setEnv(t, { COOKIE_NAME: "apm_session", JWT_SECRET: secret, NODE_ENV: "test" });
  const nonce = "b".repeat(64);
  const user = {
    _id: userId, id: userId, walletAddress: wallet.address.toLowerCase(),
    walletLoginNonceHash: createHash("sha256").update(nonce).digest("hex"),
    walletLoginNonceExpiresAt: new Date(Date.now() + 5 * 60_000)
  };
  t.mock.method(User, "findOne", () => ({ select: async () => user }));
  let consumeFilter;
  t.mock.method(User, "findOneAndUpdate", async (filter, update, options) => {
    consumeFilter = filter;
    return null;
  });
  const message = [
    "APM-Agro Wallet Ownership Verification",
    "This signature signs you in to the APM-Agro account linked to this wallet.",
    "It does not authorize transactions or token transfers.",
    `Account: ${userId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${new Date().toISOString()}`
  ].join("\n");
  const signature = await wallet.signMessage(message);
  const base = await withServer(t);
  const response = await fetch(`${base}/api/auth/wallet-login/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address: wallet.address, message, signature })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /already used/);
  assert.equal(consumeFilter.walletLoginNonceHash, user.walletLoginNonceHash);
});

test("concurrent password-change confirmations allow only one use of the same OTP", async t => {
  const userId = "0123456789abcdef01234567";
  const secret = "test-secret-with-at-least-32-characters-long";
  const otpHash = createHash("sha256").update("123456").digest("hex");
  setEnv(t, { COOKIE_NAME: "apm_session", JWT_SECRET: secret, NODE_ENV: "test" });
  const authUser = { _id: userId, id: userId, emailVerifiedAt: new Date(), sessionVersion: 2 };
  const otpUser = {
    _id: userId,
    passwordChangeOtpHash: otpHash,
    passwordChangeOtpExpiresAt: new Date(Date.now() + 60_000),
    passwordChangeOtpAttempts: 0
  };
  let consumed = false;
  let consumeCalls = 0;
  t.mock.method(User, "findById", () => ({
    select: async projection => projection === "-passwordHash" ? authUser : otpUser
  }));
  t.mock.method(User, "findOneAndUpdate", async (filter, update) => {
    consumeCalls += 1;
    assert.equal(filter.passwordChangeOtpHash, otpHash);
    assert.deepEqual(filter.passwordChangeOtpAttempts, { $lt: 5 });
    if (consumed) return null;
    consumed = true;
    return { _id: userId, sessionVersion: 3 };
  });
  const base = await withServer(t);
  const token = jwt.sign({ sv: 2 }, secret, { subject: userId, issuer: "apm-agro", expiresIn: "1h" });
  const sendConfirmation = () => fetch(`${base}/api/auth/password-change/confirm`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `apm_session=${token}`
    },
    body: JSON.stringify({ code: "123456", newPassword: "a-new-strong-password-123" })
  });
  const responses = await Promise.all([sendConfirmation(), sendConfirmation()]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 400]);
  assert.equal(consumeCalls, 2);
  const bodies = await Promise.all(responses.map(response => response.json()));
  assert.equal(bodies.filter(body => /successfully/.test(body.message)).length, 1);
  assert.equal(bodies.filter(body => /already been used/.test(body.message)).length, 1);
});
