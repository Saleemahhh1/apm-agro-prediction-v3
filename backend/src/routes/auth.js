import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { sendEmail, isEmailConfigured } from "../services/email.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { getCountryCurrency } from "../config/countryCurrencies.js";
import { verifyWalletOwnership } from "../utils/walletVerification.js";
import { revokeSessionToken } from "../utils/sessionRevocation.js";
import { rollbackIssuedCredential } from "../utils/issuedCredentialRollback.js";

const router = Router();
const cookieName = () => process.env.COOKIE_NAME || "apm_session";
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  path: "/",
  maxAge: 7 * 24 * 60 * 60 * 1000
});
const hashToken = (value) => crypto.createHash("sha256").update(value).digest("hex");
const makeToken = () => crypto.randomBytes(32).toString("hex");
const frontend = () => (process.env.CLIENT_URL || "http://localhost:5173").split(",").map(value => value.trim()).filter(Boolean)[0];
const publicApiBase = () => {
  const value = process.env.API_PUBLIC_URL?.trim();
  if (!value) throw new Error("API_PUBLIC_URL must be configured with the public backend URL");
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error("API_PUBLIC_URL must be a valid absolute URL"); }
  if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("API_PUBLIC_URL must use HTTP or HTTPS");
  return parsed.toString().replace(/\/+$/, "");
};
const minutes = (key, fallback) => Math.max(5, Number(process.env[key]) || fallback);

function publicUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phoneNumber: user.phoneNumber,
    country: user.country,
    state: user.state,
    postalCode: user.postalCode,
    currencyCode: user.currencyCode,
    currencySymbol: user.currencySymbol,
    acceptedTermsVersion: user.acceptedTermsVersion || null,
    walletAddress: user.walletAddress || null,
    emailVerified: Boolean(user.emailVerifiedAt)
  };
}

router.post("/register", async (req, res, next) => {
  try {
    if (!isEmailConfigured()) return res.status(503).json({ message: "Account registration is temporarily unavailable because email verification has not been configured yet." });
    const { fullName, email, phoneNumber, country, state, postalCode, password, acceptedTerms, termsVersion } = req.body || {};
    if (acceptedTerms !== true || termsVersion !== "1.0") {
      return res.status(400).json({ message: "You must review and accept the current APM-Agro Terms and Conditions before registering." });
    }
    if (![fullName, email, phoneNumber, country, state, password].every(v => typeof v === "string" && v.trim()) || (postalCode != null && typeof postalCode !== "string")) {
      return res.status(400).json({ message: "Please complete all required fields." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return res.status(400).json({ message: "Enter a valid email address." });
    if (password.length < 10) return res.status(400).json({ message: "Password must contain at least 10 characters." });
    if (Buffer.byteLength(password, "utf8") > 72) return res.status(400).json({ message: "Password must not exceed 72 UTF-8 bytes." });
    if (!/^\+?[0-9()\s.-]{7,25}$/.test(phoneNumber.trim())) return res.status(400).json({ message: "Enter a valid phone number, including country code." });
    const regionalCurrency = getCountryCurrency(country);
    if (!regionalCurrency) return res.status(400).json({ message: "Please select a supported country so we can set your regional currency." });
    if (req.body?.currencyCode && req.body.currencyCode !== regionalCurrency.currencyCode) {
      return res.status(400).json({ message: "The selected currency does not match your country. Please refresh the form and try again." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ message: "An account with this email already exists. Try signing in or resetting your password." });

    const rawToken = makeToken();
    // Validate configuration before creating an account.
    const link = publicApiBase() + "/api/auth/verify-email?token=" + encodeURIComponent(rawToken);
    const user = await User.create({
      fullName: fullName.trim(), email: normalizedEmail, phoneNumber: phoneNumber.trim(),
      country: country.trim(), state: state.trim(), postalCode: String(postalCode || "").trim(),
      currencyCode: regionalCurrency.currencyCode, currencySymbol: regionalCurrency.currencySymbol,
      acceptedTermsAt: new Date(), acceptedTermsVersion: termsVersion,
      passwordHash: await bcrypt.hash(password, 12),
      emailVerificationTokenHash: hashToken(rawToken),
      emailVerificationExpiresAt: new Date(Date.now() + minutes("EMAIL_TOKEN_TTL_MINUTES", 30) * 60_000),
      emailVerificationLastSentAt: new Date()
    });

    try {
      await sendEmail({
        to: user.email,
        subject: "Confirm your APM-Agro email address",
        html: `<p>Hello ${user.fullName.replace(/[&<>"]/g, "")},</p><p>Please confirm your email address to activate your APM-Agro account.</p><p><a href="${link}">Confirm email address</a></p><p>This link expires in ${minutes("EMAIL_TOKEN_TTL_MINUTES", 30)} minutes. If you did not create this account, you can ignore this email.</p>`
      });
    } catch (emailError) {
      await User.deleteOne({ _id: user._id });
      throw emailError;
    }
    return res.status(201).json({ message: "Registration received. Check your email and open the confirmation link to activate your account." });
  } catch (error) { next(error); }
});

router.post("/resend-verification", async (req, res, next) => {
  try {
    if (!isEmailConfigured()) return res.status(503).json({ message: "Email verification is temporarily unavailable. Please try again later." });
    const email = String(req.body?.email || "").trim().toLowerCase();
    const message = "If the account exists and is not yet verified, a new confirmation link will be sent.";
    const rawToken = makeToken();
    // A database-backed cooldown serializes token issuance across app instances.
    const link = publicApiBase() + "/api/auth/verify-email?token=" + encodeURIComponent(rawToken);
    const issuedTokenHash = hashToken(rawToken);
    const now = new Date();
    const issuedUser = await User.findOneAndUpdate(
      {
        email,
        emailVerifiedAt: null,
        $or: [
          { emailVerificationLastSentAt: { $exists: false } },
          { emailVerificationLastSentAt: null },
          { emailVerificationLastSentAt: { $lte: new Date(now.getTime() - 60_000) } }
        ]
      },
      {
        $set: {
          emailVerificationTokenHash: issuedTokenHash,
          emailVerificationExpiresAt: new Date(now.getTime() + minutes("EMAIL_TOKEN_TTL_MINUTES", 30) * 60_000),
          emailVerificationLastSentAt: now
        }
      },
      { new: true, runValidators: true }
    );
    if (!issuedUser) return res.json({ message });
    try {
      await sendEmail({
        to: issuedUser.email,
        subject: "Your new APM-Agro confirmation link",
        html: `<p>Please confirm your APM-Agro email address.</p><p><a href="${link}">Confirm email address</a></p><p>This link expires in ${minutes("EMAIL_TOKEN_TTL_MINUTES", 30)} minutes.</p>`
      });
    } catch (emailError) {
      // Revoke only this request's token; retain the cooldown to prevent
      // repeated delivery failures from bypassing the database-backed limit.
      await rollbackIssuedCredential({
        UserModel: User,
        userId: issuedUser._id,
        credentialHash: issuedTokenHash,
        hashField: "emailVerificationTokenHash",
        expiryField: "emailVerificationExpiresAt"
      });
      throw emailError;
    }
    return res.json({ message });
  } catch (error) { next(error); }
});

router.get("/verify-email", async (req, res, next) => {
  try {
    const token = String(req.query.token || "");
    if (!token) return res.redirect(`${frontend()}/?emailVerification=invalid`);
    const user = await User.findOneAndUpdate(
      {
        emailVerificationTokenHash: hashToken(token),
        emailVerificationExpiresAt: { $gt: new Date() },
        emailVerifiedAt: null
      },
      {
        $set: { emailVerifiedAt: new Date() },
        $unset: { emailVerificationTokenHash: "", emailVerificationExpiresAt: "", emailVerificationLastSentAt: "" }
      },
      { new: true, runValidators: true }
    );
    if (!user) return res.redirect(`${frontend()}/?emailVerification=expired`);
    return res.redirect(`${frontend()}/?emailVerification=success`);
  } catch (error) { next(error); }
});

router.post("/login", async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) return res.status(401).json({ message: "Invalid email or password." });
    if (!user.emailVerifiedAt) return res.status(403).json({ message: "Please confirm your email address before signing in." });
    const token = jwt.sign({ sv: user.sessionVersion || 0 }, process.env.JWT_SECRET, { subject: user.id, expiresIn: "7d", issuer: "apm-agro" });
    user.lastLoginAt = new Date();
    await user.save();
    res.cookie(cookieName(), token, cookieOptions());
    return res.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

router.post("/forgot-password", async (req, res, next) => {
  try {
    if (!isEmailConfigured()) return res.status(503).json({ message: "Password recovery is temporarily unavailable because email delivery has not been configured yet." });
    const email = String(req.body?.email || "").trim().toLowerCase();
    const responseMessage = "If an account exists for that email, a password reset link will be sent.";
    const rawToken = makeToken();
    const issuedTokenHash = hashToken(rawToken);
    const now = new Date();
    const issuedUser = await User.findOneAndUpdate(
      {
        email,
        emailVerifiedAt: { $ne: null },
        $or: [
          { passwordResetLastSentAt: { $exists: false } },
          { passwordResetLastSentAt: null },
          { passwordResetLastSentAt: { $lte: new Date(now.getTime() - 60_000) } }
        ]
      },
      {
        $set: {
          passwordResetTokenHash: issuedTokenHash,
          passwordResetExpiresAt: new Date(now.getTime() + minutes("PASSWORD_RESET_TTL_MINUTES", 30) * 60_000),
          passwordResetLastSentAt: now
        }
      },
      { new: true, runValidators: true }
    );
    if (!issuedUser) return res.json({ message: responseMessage });
    const link = `${frontend()}/reset-password?token=${encodeURIComponent(rawToken)}`;
    try {
      await sendEmail({
        to: issuedUser.email,
        subject: "Reset your APM-Agro password",
        html: `<p>We received a request to reset your APM-Agro password.</p><p><a href="${link}">Reset password</a></p><p>This link expires in ${minutes("PASSWORD_RESET_TTL_MINUTES", 30)} minutes. If you did not request this, ignore this email.</p>`
      });
    } catch (emailError) {
      // Revoke only this request's token; retain the cooldown after delivery failure.
      await rollbackIssuedCredential({
        UserModel: User,
        userId: issuedUser._id,
        credentialHash: issuedTokenHash,
        hashField: "passwordResetTokenHash",
        expiryField: "passwordResetExpiresAt"
      });
      throw emailError;
    }
    return res.json({ message: responseMessage });
  } catch (error) { next(error); }
});

router.post("/reset-password", async (req, res, next) => {
  try {
    const token = String(req.body?.token || "");
    const password = String(req.body?.password || "");
    if (password.length < 10) return res.status(400).json({ message: "Password must contain at least 10 characters." });
    if (Buffer.byteLength(password, "utf8") > 72) return res.status(400).json({ message: "Password must not exceed 72 UTF-8 bytes." });
    const passwordHash = await bcrypt.hash(password, 12);
    // Consume the reset token and update the password in one atomic database
    // operation. Concurrent requests using the same link cannot both succeed.
    const user = await User.findOneAndUpdate(
      {
        passwordResetTokenHash: hashToken(token),
        passwordResetExpiresAt: { $gt: new Date() }
      },
      {
        $set: { passwordHash },
        $inc: { sessionVersion: 1 },
        $unset: { passwordResetTokenHash: "", passwordResetExpiresAt: "" }
      },
      { new: true, runValidators: true }
    );
    if (!user) return res.status(400).json({ message: "This password reset link is invalid, expired, or has already been used." });
    res.clearCookie(cookieName(), { ...cookieOptions(), maxAge: undefined });
    return res.json({ message: "Password updated. You can now sign in." });
  } catch (error) { next(error); }
});


/**
 * Change the APM account password after an email OTP check.
 * Only a hash of the OTP is stored; codes expire and are single-use.
 */
router.post("/password-change/request", requireAuth, async (req, res, next) => {
  try {
    if (!isEmailConfigured()) return res.status(503).json({ message: "Email verification is temporarily unavailable. Please try again later." });
    const now = Date.now();
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    const issuedOtpHash = hashToken(code);
    const issuedUser = await User.findOneAndUpdate(
      {
        _id: req.user.id,
        $or: [
          { passwordChangeOtpLastSentAt: { $exists: false } },
          { passwordChangeOtpLastSentAt: null },
          { passwordChangeOtpLastSentAt: { $lte: new Date(now - 60_000) } }
        ]
      },
      {
        $set: {
          passwordChangeOtpHash: issuedOtpHash,
          passwordChangeOtpExpiresAt: new Date(now + 10 * 60_000),
          passwordChangeOtpAttempts: 0,
          passwordChangeOtpLastSentAt: new Date(now)
        }
      },
      { new: true, runValidators: true }
    );
    if (!issuedUser) {
      const account = await User.exists({ _id: req.user.id });
      if (!account) return res.status(401).json({ message: "Your account is no longer available. Please sign in again." });
      return res.status(429).json({ message: "Please wait one minute before requesting another verification code." });
    }
    try {
      await sendEmail({
        to: issuedUser.email,
        subject: "Your APM-Agro password change verification code",
        html: `<p>You requested to change your APM-Agro account password.</p><p>Your verification code is <strong style="font-size:24px;letter-spacing:4px">${code}</strong>.</p><p>This code expires in 10 minutes and can be used once. If you did not request this, secure your account and ignore this email.</p>`
      });
    } catch (emailError) {
      // Revoke only this OTP and preserve its cooldown after delivery failure.
      await rollbackIssuedCredential({
        UserModel: User,
        userId: issuedUser._id,
        credentialHash: issuedOtpHash,
        hashField: "passwordChangeOtpHash",
        expiryField: "passwordChangeOtpExpiresAt",
        setFields: { passwordChangeOtpAttempts: 0 }
      });
      throw emailError;
    }
    return res.json({ message: "A six-digit verification code has been sent to your registered email address." });
  } catch (error) { next(error); }
});

router.post("/password-change/confirm", requireAuth, async (req, res, next) => {
  try {
    const code = String(req.body?.code || "").trim();
    const password = String(req.body?.newPassword || "");
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ message: "Enter the six-digit email verification code." });
    if (password.length < 10) return res.status(400).json({ message: "Password must contain at least 10 characters." });
    if (Buffer.byteLength(password, "utf8") > 72) return res.status(400).json({ message: "Password must not exceed 72 UTF-8 bytes." });
    const user = await User.findById(req.user.id).select("+passwordChangeOtpHash +passwordChangeOtpExpiresAt");
    if (!user?.passwordChangeOtpHash || !user.passwordChangeOtpExpiresAt || user.passwordChangeOtpExpiresAt <= new Date()) {
      return res.status(400).json({ message: "The verification code is missing or expired. Request a new code." });
    }
    const otpHash = user.passwordChangeOtpHash;
    const attempts = user.passwordChangeOtpAttempts || 0;
    if (attempts >= 5) {
      await User.updateOne(
        { _id: user._id, passwordChangeOtpHash: otpHash, passwordChangeOtpExpiresAt: { $gt: new Date() }, passwordChangeOtpAttempts: { $gte: 5 } },
        { $unset: { passwordChangeOtpHash: "", passwordChangeOtpExpiresAt: "", passwordChangeOtpLastSentAt: "" }, $set: { passwordChangeOtpAttempts: 0 } }
      );
      return res.status(429).json({ message: "Too many incorrect codes. Request a new verification code." });
    }
    if (hashToken(code) !== otpHash) {
      const failedAttempt = await User.findOneAndUpdate(
        { _id: user._id, passwordChangeOtpHash: otpHash, passwordChangeOtpExpiresAt: { $gt: new Date() }, passwordChangeOtpAttempts: { $lt: 5 } },
        { $inc: { passwordChangeOtpAttempts: 1 } },
        { new: true, projection: { passwordChangeOtpAttempts: 1 } }
      );
      if (!failedAttempt) {
        return res.status(429).json({ message: "The verification code expired, was replaced, or has reached its attempt limit. Request a new code." });
      }
      return res.status(400).json({ message: "The verification code is incorrect." });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    // Atomically consume the OTP, update the password, and revoke every
    // existing session. Concurrent confirmations cannot reuse the same code.
    const changedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        passwordChangeOtpHash: otpHash,
        passwordChangeOtpExpiresAt: { $gt: new Date() },
        passwordChangeOtpAttempts: { $lt: 5 }
      },
      {
        $set: { passwordHash },
        $inc: { sessionVersion: 1 },
        $unset: { passwordChangeOtpHash: "", passwordChangeOtpExpiresAt: "", passwordChangeOtpLastSentAt: "" },
      },
      { new: true, runValidators: true }
    );
    if (!changedUser) {
      return res.status(400).json({ message: "The verification code expired, was replaced, or has already been used. Request a new code." });
    }
    res.clearCookie(cookieName(), { ...cookieOptions(), maxAge: undefined });
    return res.json({ message: "Password changed successfully. Please sign in again with your new password." });
  } catch (error) { next(error); }
});


/**
 * Wallet linking is only for a signed-in, email-verified account.
 * The server issues a short-lived one-time challenge; the browser signs it
 * with the connected wallet. A public address is stored, never a secret key.
 */
router.post("/wallet-link/challenge", requireAuth, async (req, res, next) => {
  try {
    const rawNonce = makeToken();
    const message = [
      "APM-Agro Wallet Ownership Verification",
      "This signature links the wallet to your APM-Agro account.",
      "It does not authorize transactions or token transfers.",
      `Account: ${req.user.id}`,
      `Nonce: ${rawNonce}`,
      `Issued At: ${new Date().toISOString()}`
    ].join("\n");
    req.user.walletLinkNonceHash = hashToken(rawNonce);
    req.user.walletLinkNonceExpiresAt = new Date(Date.now() + 5 * 60_000);
    await req.user.save();
    return res.json({ message, expiresInSeconds: 300 });
  } catch (error) { next(error); }
});

router.post("/wallet-link/verify", requireAuth, async (req, res, next) => {
  try {
    const address = String(req.body?.address || "");
    const signature = String(req.body?.signature || "");
    const message = String(req.body?.message || "");
    const user = await User.findById(req.user.id).select("+walletLinkNonceHash +walletLinkNonceExpiresAt");
    if (!user) return res.status(401).json({ message: "Your account is no longer available. Please sign in again." });
    const verification = verifyWalletOwnership({
      address,
      signature,
      message,
      userId: user.id,
      nonceHash: user.walletLinkNonceHash,
      expiresAt: user.walletLinkNonceExpiresAt
    });
    if (!verification.ok) return res.status(400).json({ message: verification.message });
    const existing = await User.findOne({ walletAddress: address.toLowerCase(), _id: { $ne: user._id } });
    if (existing) return res.status(409).json({ message: "This wallet is already linked to another APM account." });

    // Atomically consume the one-time challenge. Concurrent or replayed requests
    // cannot both link a wallet using the same signed nonce.
    const linkedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        walletLinkNonceHash: user.walletLinkNonceHash,
        walletLinkNonceExpiresAt: { $gt: new Date() }
      },
      {
        $set: { walletAddress: address.toLowerCase() },
        $unset: { walletLinkNonceHash: "", walletLinkNonceExpiresAt: "" }
      },
      { new: true, runValidators: true }
    );
    if (!linkedUser) return res.status(400).json({ message: "This wallet verification challenge has already been used or expired. Request a new challenge." });
    return res.json({ message: "Wallet ownership verified and linked successfully.", user: publicUser(linkedUser) });
  } catch (error) {
    if (error?.code === 11000 && error?.keyPattern?.walletAddress) {
      return res.status(409).json({ message: "This wallet is already linked to another APM account." });
    }
    next(error);
  }
});


/**
 * Wallet-based APM account recovery.
 * This restores access to the APM account linked to the wallet; it does not
 * recover the wallet's private key or move/control any blockchain assets.
 */
router.post("/wallet-login/challenge", async (req, res, next) => {
  try {
    const address = String(req.body?.address || "");
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return res.status(400).json({ message: "Connect a valid wallet address and try again." });
    const user = await User.findOne({ walletAddress: address.toLowerCase() });
    if (!user) return res.status(404).json({ message: "No APM account is linked to this wallet. Try email sign-in or use your original linked wallet." });
    const rawNonce = makeToken();
    const message = [
      "APM-Agro Wallet Ownership Verification",
      "This signature signs you in to the APM-Agro account linked to this wallet.",
      "It does not authorize transactions or token transfers.",
      `Account: ${user.id}`,
      `Nonce: ${rawNonce}`,
      `Issued At: ${new Date().toISOString()}`
    ].join("\n");
    user.walletLoginNonceHash = hashToken(rawNonce);
    user.walletLoginNonceExpiresAt = new Date(Date.now() + 5 * 60_000);
    await user.save();
    return res.json({ message, expiresInSeconds: 300 });
  } catch (error) { next(error); }
});

router.post("/wallet-login/verify", async (req, res, next) => {
  try {
    const address = String(req.body?.address || "");
    const signature = String(req.body?.signature || "");
    const message = String(req.body?.message || "");
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return res.status(400).json({ message: "Invalid wallet address." });
    const user = await User.findOne({ walletAddress: address.toLowerCase() }).select("+walletLoginNonceHash +walletLoginNonceExpiresAt");
    if (!user) return res.status(401).json({ message: "Wallet recovery could not be verified. Use another recovery method." });
    const verification = verifyWalletOwnership({
      address, signature, message, userId: user.id,
      nonceHash: user.walletLoginNonceHash, expiresAt: user.walletLoginNonceExpiresAt
    });
    if (!verification.ok) return res.status(400).json({ message: verification.message });

    // Consume the challenge, revoke older sessions, and record login in one
    // atomic operation. A failed follow-up save cannot strand the consumed nonce.
    const recoveredUser = await User.findOneAndUpdate(
      { _id: user._id, walletLoginNonceHash: user.walletLoginNonceHash, walletLoginNonceExpiresAt: { $gt: new Date() } },
      {
        $unset: { walletLoginNonceHash: "", walletLoginNonceExpiresAt: "" },
        $inc: { sessionVersion: 1 },
        $set: { lastLoginAt: new Date() }
      },
      { new: true, runValidators: true }
    );
    if (!recoveredUser) return res.status(400).json({ message: "This wallet recovery request has expired or was already used. Request a new one." });
    const token = jwt.sign(
      { sv: recoveredUser.sessionVersion || 0 },
      process.env.JWT_SECRET,
      { subject: recoveredUser.id, expiresIn: "7d", issuer: "apm-agro" }
    );
    res.cookie(cookieName(), token, cookieOptions());
    return res.json({ message: "Your APM account has been recovered successfully.", user: publicUser(recoveredUser) });
  } catch (error) { next(error); }
});

router.delete("/account", requireAuth, async (req, res, next) => {
  try {
    const confirmation = String(req.body?.confirmation || "");
    const password = String(req.body?.password || "");
    if (confirmation !== "DELETE MY APM ACCOUNT") {
      return res.status(400).json({ message: "Type DELETE MY APM ACCOUNT exactly to confirm deletion." });
    }
    if (!password || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ message: "Enter your current account password to continue." });
    }
    const user = await User.findById(req.user.id).select("+passwordHash");
    if (!user) return res.status(404).json({ message: "APM account not found." });
    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) return res.status(401).json({ message: "The current password is incorrect. No account data was deleted." });
    // Match the verified password hash so a concurrent password change
    // cannot be followed by deletion authorized with the previous password.
    const deletion = await User.deleteOne({ _id: user._id, passwordHash: user.passwordHash });
    if (!deletion.deletedCount) {
      return res.status(409).json({ message: "Your account credentials changed during this request. Sign in again and retry account deletion." });
    }
    res.clearCookie(cookieName(), { ...cookieOptions(), maxAge: undefined });
    return res.json({ message: "Your APM account data has been deleted. Your blockchain wallet and on-chain assets are not deleted or recoverable by APM." });
  } catch (error) { next(error); }
});

router.delete("/wallet-link", requireAuth, async (req, res, next) => {
  try {
    const password = String(req.body?.password || "");
    if (!password || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ message: "Enter your current APM account password to unlink this wallet." });
    }
    const user = await User.findById(req.user.id).select("+passwordHash");
    if (!user) return res.status(401).json({ message: "Your account is no longer available. Please sign in again." });
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: "The current APM account password is incorrect. The wallet remains linked." });
    }
    // Compare-and-update prevents a password reset racing with this action.
    const unlinkedUser = await User.findOneAndUpdate(
      { _id: user._id, passwordHash: user.passwordHash },
      {
        $unset: {
          walletAddress: "",
          walletLinkNonceHash: "",
          walletLinkNonceExpiresAt: "",
          walletLoginNonceHash: "",
          walletLoginNonceExpiresAt: ""
        }
      },
      { new: true, runValidators: true }
    );
    if (!unlinkedUser) {
      return res.status(409).json({ message: "Your account credentials changed during this request. Sign in again and retry wallet unlinking." });
    }
    return res.json({ message: "Wallet unlinked from this APM account.", user: publicUser(unlinkedUser) });
  } catch (error) { next(error); }
});

router.get("/me", requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

// APM watchlists are scoped to the authenticated account and never exposed publicly.
router.get("/watchlist", requireAuth, (req, res) => {
  return res.json({ items: Array.isArray(req.user.watchlist) ? req.user.watchlist : [] });
});

router.put("/watchlist", requireAuth, async (req, res, next) => {
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length > 100 || items.some(item => typeof item !== "string" || !item.trim() || item.trim().length > 120)) {
      return res.status(400).json({ message: "Watchlist must contain up to 100 non-empty item names, each no longer than 120 characters." });
    }
    const normalized = [...new Map(items.map(item => [item.trim().toLowerCase(), item.trim()])).values()];
    req.user.watchlist = normalized;
    await req.user.save();
    return res.json({ items: normalized, message: "Watchlist saved to your APM account." });
  } catch (error) { next(error); }
});
router.post("/logout", async (req, res) => {
  const token = req.cookies?.[cookieName()];
  const result = await revokeSessionToken({
    token,
    secret: process.env.JWT_SECRET,
    UserModel: User
  });

  // Always clear this browser's cookie, but never claim that a valid session
  // was revoked if the database could not confirm the session-version update.
  res.clearCookie(cookieName(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/"
  });

  if (!result.revoked) {
    return res.status(503).json({
      message: "You have been signed out on this device, but server-side session revocation could not be confirmed. Please retry when the service is available."
    });
  }

  return res.json({ message: "Signed out successfully." });
});

export default router;
