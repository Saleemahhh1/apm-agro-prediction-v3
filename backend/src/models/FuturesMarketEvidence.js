import mongoose from "mongoose";

const futuresMarketEvidenceSchema = new mongoose.Schema({
  registryId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true, index: true },
  evidenceType: { type: String, enum: ["CONTRACT_MASTER", "EXCHANGE_CALENDAR", "SETTLEMENT_POLICY", "ONCHAIN_CREATION"], required: true, immutable: true },
  sourceAuthority: { type: String, enum: ["CME", "ICE", "APM_ONCHAIN"], required: true, immutable: true },
  sourceUrl: { type: String, required: true, immutable: true },
  evidenceHash: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
  retrievedAt: { type: Date, required: true, immutable: true },
  version: { type: String, required: true, immutable: true, maxlength: 64 },
  note: { type: String, default: "", immutable: true, maxlength: 500 }
}, { timestamps: true, strict: "throw", versionKey: false });

futuresMarketEvidenceSchema.index({ registryId: 1, evidenceType: 1, evidenceHash: 1 }, { unique: true });

export default mongoose.models.FuturesMarketEvidence ||
  mongoose.model("FuturesMarketEvidence", futuresMarketEvidenceSchema);
