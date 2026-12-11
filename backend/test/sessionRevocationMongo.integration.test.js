import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import User from "../src/models/User.js";
import { revokeSessionToken } from "../src/utils/sessionRevocation.js";

const uri = process.env.APM_FUTURES_MONGO_REPLICA_URI;
const secret = "test-session-revocation-secret-at-least-32-characters";

async function withMongo(t) {
  const dbName = `apm_session_revocation_test_${process.pid}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10_000 });
  await mongoose.connection.dropDatabase();
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  return User;
}

async function createUser(UserModel, sessionVersion = 2) {
  return UserModel.create({
    fullName: "APM Integration Farmer",
    email: `farmer-${process.pid}@example.test`,
    phoneNumber: "+2348000000000",
    country: "Nigeria",
    state: "Kano",
    passwordHash: "integration-test-hash",
    emailVerifiedAt: new Date(),
    sessionVersion
  });
}

function makeToken(userId, sessionVersion = 2) {
  return jwt.sign({ sv: sessionVersion }, secret, {
    subject: String(userId),
    issuer: "apm-agro",
    expiresIn: "1h"
  });
}

test("MongoDB serializes concurrent logout requests for the same session", {
  skip: !uri ? "APM_FUTURES_MONGO_REPLICA_URI is not configured." : false
}, async t => {
  const UserModel = await withMongo(t);
  const user = await createUser(UserModel);
  const sessionToken = makeToken(user._id);

  const results = await Promise.all([
    revokeSessionToken({ token: sessionToken, secret, UserModel }),
    revokeSessionToken({ token: sessionToken, secret, UserModel })
  ]);

  assert.ok(results.every(result => result.revoked === true));
  const stored = await UserModel.findById(user._id).select("+passwordHash").lean();
  assert.equal(stored.sessionVersion, 3);
});

test("MongoDB logout racing with password-change revokes the old session exactly once", {
  skip: !uri ? "APM_FUTURES_MONGO_REPLICA_URI is not configured." : false
}, async t => {
  const UserModel = await withMongo(t);
  const user = await createUser(UserModel);
  const sessionToken = makeToken(user._id);

  const [logoutResult, passwordChangeResult] = await Promise.all([
    revokeSessionToken({ token: sessionToken, secret, UserModel }),
    UserModel.findOneAndUpdate(
      { _id: user._id, sessionVersion: 2 },
      { $set: { passwordHash: "new-integration-test-hash" }, $inc: { sessionVersion: 1 } },
      { returnDocument: "after" }
    )
  ]);

  assert.equal(logoutResult.revoked, true);
  const stored = await UserModel.findById(user._id).lean();
  assert.equal(stored.sessionVersion, 3);
  assert.ok(passwordChangeResult === null || passwordChangeResult.sessionVersion === 3);
});
