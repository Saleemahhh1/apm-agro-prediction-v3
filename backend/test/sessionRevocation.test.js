import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { revokeSessionToken } from "../src/utils/sessionRevocation.js";

const secret = "test-secret-with-at-least-32-characters-long";
const token = (sv = 2) => jwt.sign({ sv }, secret, {
  subject: "0123456789abcdef01234567",
  issuer: "apm-agro",
  expiresIn: "1h"
});

function fakeUserModel({ fail = false } = {}) {
  const calls = [];
  return {
    calls,
    updateOne(filter, update) {
      calls.push({ filter, update });
      return {
        maxTimeMS(value) {
          assert.equal(value, 5000);
          return {
            exec: async () => {
              if (fail) throw new Error("database unavailable");
              return { modifiedCount: 1 };
            }
          };
        }
      };
    }
  };
}

test("logout waits for server-side session version revocation", async () => {
  const UserModel = fakeUserModel();
  const result = await revokeSessionToken({ token: token(), secret, UserModel });
  assert.equal(result.revoked, true);
  assert.equal(result.reason, "revoked");
  assert.equal(UserModel.calls.length, 1);
  assert.equal(UserModel.calls[0].filter._id, "0123456789abcdef01234567");
  assert.deepEqual(UserModel.calls[0].update, { $inc: { sessionVersion: 1 } });
});

test("logout does not report successful revocation when storage fails", async () => {
  const UserModel = fakeUserModel({ fail: true });
  const result = await revokeSessionToken({ token: token(), secret, UserModel });
  assert.deepEqual(result, { revoked: false, reason: "storage-unavailable" });
});

test("missing or already-invalid sessions need no database revocation", async () => {
  const UserModel = fakeUserModel();
  assert.equal((await revokeSessionToken({ token: "", secret, UserModel })).revoked, true);
  assert.equal((await revokeSessionToken({ token: "not-a-jwt", secret, UserModel })).revoked, true);
  assert.equal(UserModel.calls.length, 0);
});
