import mongoose from "mongoose";

const leaderboardBetSchema = new mongoose.Schema({
  chainId: { type: Number, required: true, index: true },
  factoryAddress: { type: String, required: true, lowercase: true, trim: true },
  eventId: { type: String, required: true },
  marketAddress: { type: String, required: true, lowercase: true, trim: true },
  walletAddress: { type: String, required: true, lowercase: true, trim: true },
  choice: { type: String, enum: ["YES", "NO"], required: true },
  blockNumber: { type: Number, required: true },
  blockTimestamp: { type: Date, required: true }
}, { timestamps: true });

leaderboardBetSchema.index({ chainId: 1, factoryAddress: 1, eventId: 1 }, { unique: true });
leaderboardBetSchema.index({ chainId: 1, factoryAddress: 1, marketAddress: 1 });
leaderboardBetSchema.index({ chainId: 1, factoryAddress: 1, walletAddress: 1 });
export default mongoose.model("LeaderboardBet", leaderboardBetSchema);
