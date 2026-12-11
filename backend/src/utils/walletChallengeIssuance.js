import { randomBytes, createHash } from "node:crypto";

const hashNonce = value => createHash("sha256").update(value).digest("hex");
const makeNonce = () => randomBytes(32).toString("hex");

function buildChallenge({ accountId, nonce, purpose, now }) {
  const description = purpose === "link"
    ? "This signature links the wallet to your APM-Agro account."
    : "This signature signs you in to the APM-Agro account linked to this wallet.";
  return [
    "APM-Agro Wallet Ownership Verification",
    description,
    "It does not authorize transactions or token transfers.",
    `Account: ${accountId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${now.toISOString()}`
  ].join("\n");
}

export async function issueWalletLinkChallenge({ UserModel, userId, now = new Date(), nonce = makeNonce() }) {
  if (!UserModel || !userId) throw new TypeError("A user model and user id are required");
  const expiresAt = new Date(now.getTime() + 5 * 60_000);
  const user = await UserModel.findOneAndUpdate(
    { _id: userId },
    { $set: { walletLinkNonceHash: hashNonce(nonce), walletLinkNonceExpiresAt: expiresAt } },
    { returnDocument: "after", projection: { _id: 1 } }
  );
  if (!user) return null;
  return { message: buildChallenge({ accountId: String(user._id), nonce, purpose: "link", now }), expiresInSeconds: 300 };
}

export async function issueWalletLoginChallenge({ UserModel, user, now = new Date(), nonce = makeNonce() }) {
  if (!UserModel || !user?._id || !user?.walletAddress) throw new TypeError("A user model and linked wallet account are required");
  const expiresAt = new Date(now.getTime() + 5 * 60_000);
  const updated = await UserModel.findOneAndUpdate(
    { _id: user._id, walletAddress: user.walletAddress },
    { $set: { walletLoginNonceHash: hashNonce(nonce), walletLoginNonceExpiresAt: expiresAt } },
    { returnDocument: "after", projection: { _id: 1 } }
  );
  if (!updated) return null;
  return { message: buildChallenge({ accountId: String(updated._id), nonce, purpose: "login", now }), expiresInSeconds: 300 };
}
