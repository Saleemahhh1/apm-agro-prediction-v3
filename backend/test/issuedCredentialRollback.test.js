import test from "node:test";
import assert from "node:assert/strict";
import { rollbackIssuedCredential } from "../src/utils/issuedCredentialRollback.js";

test("delivery rollback clears only the credential belonging to this request", async () => {
  let call;
  const UserModel = {
    updateOne(filter, update) {
      call = { filter, update };
      return Promise.resolve({ modifiedCount: 1 });
    }
  };

  await rollbackIssuedCredential({
    UserModel,
    userId: "user-1",
    credentialHash: "issued-hash",
    hashField: "passwordResetTokenHash",
    expiryField: "passwordResetExpiresAt"
  });

  assert.deepEqual(call.filter, {
    _id: "user-1",
    passwordResetTokenHash: "issued-hash"
  });
  assert.deepEqual(call.update, {
    $unset: {
      passwordResetTokenHash: "",
      passwordResetExpiresAt: ""
    }
  });
});

test("delivery rollback preserves cooldown and supports resetting OTP attempts", async () => {
  let call;
  const UserModel = {
    updateOne(filter, update) {
      call = { filter, update };
      return Promise.resolve({ modifiedCount: 1 });
    }
  };

  await rollbackIssuedCredential({
    UserModel,
    userId: "user-2",
    credentialHash: "otp-hash",
    hashField: "passwordChangeOtpHash",
    expiryField: "passwordChangeOtpExpiresAt",
    setFields: { passwordChangeOtpAttempts: 0 }
  });

  assert.deepEqual(call.update, {
    $unset: {
      passwordChangeOtpHash: "",
      passwordChangeOtpExpiresAt: ""
    },
    $set: { passwordChangeOtpAttempts: 0 }
  });
  assert.equal("passwordChangeOtpLastSentAt" in call.update.$unset, false);
});

test("delivery rollback rejects incomplete arguments", async () => {
  await assert.rejects(
    rollbackIssuedCredential({}),
    /required/
  );
});
