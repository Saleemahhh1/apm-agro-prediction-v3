import test from "node:test";
import assert from "node:assert/strict";
import { loadOnChainLeaderboard } from "../src/services/leaderboardIndexer.js";

test("leaderboard refuses to invent rankings when BNB indexer configuration is missing", async () => {
  const keys = ["BNB_RPC_URL", "MARKET_FACTORY_ADDRESS", "LEADERBOARD_START_BLOCK", "LEADERBOARD_CHAIN_ID"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  try {
    await assert.rejects(loadOnChainLeaderboard(), /not configured/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
