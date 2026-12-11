import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import User from "../src/models/User.js";
import authRoutes from "../src/routes/auth.js";

async function withServer(t, configure) {
  const app = express();
  app.use(express.json());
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
  t.mock.method(globalThis, "fetch", async () => new Response("provider detail must not leak", { status: 503 }));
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
