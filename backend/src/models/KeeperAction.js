import mongoose from "mongoose";

const keeperActionSchema = new mongoose.Schema({
  actionKey: { type: String, required: true, immutable: true },
  action: { type: String, enum: ["PAUSE_MARKET"], required: true, immutable: true },
  chainId: { type: Number, required: true, immutable: true },
  factoryAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  marketAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  reasonCode: { type: String, required: true, immutable: true, maxlength: 100 },
  evidenceHash: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
  policyVersion: { type: String, required: true, immutable: true, maxlength: 64 },
  status: { type: String, enum: ["QUEUED", "LEASED", "SUBMITTED", "CONFIRMED", "FAILED", "DEAD_LETTER"], default: "QUEUED", required: true },
  attempts: { type: Number, default: 0, min: 0 },
  leaseOwner: { type: String, default: null },
  leaseUntil: { type: Date, default: null },
  nextAttemptAt: { type: Date, default: null },
  deadLetteredAt: { type: Date, default: null },
  fencingToken: { type: Number, default: 0, min: 0 },
  transactionHash: { type: String, default: null },
  submittedAt: { type: Date, default: null },
  confirmedAt: { type: Date, default: null },
  failureCode: { type: String, default: null, maxlength: 100 }
}, { timestamps: true, strict: "throw" });

keeperActionSchema.index({ actionKey: 1 }, { unique: true });
keeperActionSchema.index({ status: 1, leaseUntil: 1, createdAt: 1 });
keeperActionSchema.index({ chainId: 1, factoryAddress: 1, marketAddress: 1, createdAt: -1 });

export default mongoose.models.KeeperAction || mongoose.model("KeeperAction", keeperActionSchema);
