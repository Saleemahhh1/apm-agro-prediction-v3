import mongoose from "mongoose";

const leaderboardMarketSchema = new mongoose.Schema({
  chainId: { type: Number, required: true, index: true },
  factoryAddress: { type: String, required: true, lowercase: true, trim: true },
  marketAddress: { type: String, required: true, lowercase: true, trim: true },
  question: { type: String, default: "", maxlength: 500 },
  creator: { type: String, default: "", lowercase: true, trim: true },
  createdBlock: { type: Number, required: true },
  yesValue: { type: String, required: true },
  noValue: { type: String, required: true },
  winningChoice: { type: String, enum: ["YES", "NO", null], default: null },
  refundMode: { type: Boolean, default: false },
  resolvedAt: { type: Date, default: null },
  resolvedBlock: { type: Number, default: null }
}, { timestamps: true });

leaderboardMarketSchema.index({ chainId: 1, factoryAddress: 1, marketAddress: 1 }, { unique: true });
export default mongoose.model("LeaderboardMarket", leaderboardMarketSchema);
