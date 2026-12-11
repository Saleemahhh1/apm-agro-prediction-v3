import jwt from "jsonwebtoken";

/**
 * Revoke a valid session before reporting logout success.
 * Invalid/expired tokens are already unusable; database failures must not be
 * reported as a successful server-side revocation.
 */
export async function revokeSessionToken({ token, secret, UserModel }) {
  if (!token) return { revoked: true, reason: "no-session" };

  let payload;
  try {
    payload = jwt.verify(token, secret, {
      issuer: "apm-agro",
      algorithms: ["HS256"]
    });
  } catch {
    return { revoked: true, reason: "invalid-session" };
  }

  try {
    await UserModel.updateOne(
      {
        _id: payload.sub,
        $or: [
          { sessionVersion: payload.sv ?? 0 },
          { sessionVersion: { $exists: false } }
        ]
      },
      { $inc: { sessionVersion: 1 } }
    ).maxTimeMS(5000).exec();
    return { revoked: true, reason: "revoked" };
  } catch {
    return { revoked: false, reason: "storage-unavailable" };
  }
}
