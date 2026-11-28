import mongoose from "mongoose";

const leaderboardCursorSchema = new mongoose.Schema({
  chainId: { type: Number, required: true },
  factoryAddress: { type: String, required: true, lowercase: true, trim: true },
  lastIndexedBlock: { type: Number, required: true },
  status: { type: String, enum: ["indexing", "ready"], default: "indexing" },
  lastErrorAt: { type: Date, default: null }
}, { timestamps: true });

leaderboardCursorSchema.index({ chainId: 1, factoryAddress: 1 }, { unique: true });
export default mongoose.model("LeaderboardCursor", leaderboardCursorSchema);
