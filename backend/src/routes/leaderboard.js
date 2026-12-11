import { Router } from "express";
import rateLimit from "express-rate-limit";
import { loadOnChainLeaderboard } from "../services/leaderboardIndexer.js";

const router = Router();
const CACHE_TTL_MS = 60_000;
let cache = { key: null, value: null, expiresAt: 0 };
const limiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Leaderboard is receiving too many requests. Please try again shortly." }
});

router.get("/", limiter, async (_req, res) => {
  const key = [
    process.env.BNB_RPC_URL || "",
    process.env.MARKET_FACTORY_ADDRESS || "",
    process.env.MARKET_FACTORY_V2_ADDRESS || "",
    process.env.LEADERBOARD_V2_START_BLOCK || "",
    process.env.LEADERBOARD_START_BLOCK || "",
    process.env.LEADERBOARD_CHAIN_ID || "",
    process.env.LEADERBOARD_LOG_CHUNK_SIZE || "",
    process.env.LEADERBOARD_CHUNKS_PER_SYNC || "",
    process.env.LEADERBOARD_CONFIRMATIONS || ""
  ].join("|");
  if (cache.key === key && cache.value && cache.expiresAt > Date.now()) {
    return res.json({ ...cache.value, cached: true });
  }
  try {
    const result = await loadOnChainLeaderboard();
    cache = { key, value: result, expiresAt: Date.now() + CACHE_TTL_MS };
    return res.json({ ...result, cached: false });
  } catch (error) {
    console.error("Leaderboard indexer unavailable:", { name: error?.name || "Error", code: typeof error?.code === "string" || typeof error?.code === "number" ? error.code : null });
    return res.status(503).json({
      status: "unavailable",
      message: "Verified leaderboard data is temporarily unavailable. No estimated or fabricated rankings are shown."
    });
  }
});

export default router;
