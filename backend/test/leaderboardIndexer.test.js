import test from "node:test";
import assert from "node:assert/strict";
import { loadOnChainLeaderboard, readConfigs } from "../src/services/leaderboardIndexer.js";

test("leaderboard refuses to invent rankings when BNB indexer configuration is missing", async () => {
  const keys = ["BNB_RPC_URL", "MARKET_FACTORY_ADDRESS", "MARKET_FACTORY_V2_ADDRESS", "LEADERBOARD_START_BLOCK", "LEADERBOARD_V2_START_BLOCK", "LEADERBOARD_CHAIN_ID"];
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


test("leaderboard requires the V2 factory so legacy-only rankings are never presented as complete", async () => {
  const keys = ["BNB_RPC_URL", "MARKET_FACTORY_ADDRESS", "MARKET_FACTORY_V2_ADDRESS", "LEADERBOARD_START_BLOCK", "LEADERBOARD_V2_START_BLOCK", "LEADERBOARD_CHAIN_ID"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.BNB_RPC_URL = "https://rpc.example.invalid";
  process.env.MARKET_FACTORY_ADDRESS = "0x1111111111111111111111111111111111111111";
  delete process.env.MARKET_FACTORY_V2_ADDRESS;
  process.env.LEADERBOARD_START_BLOCK = "1";
  process.env.LEADERBOARD_CHAIN_ID = "97";
  try {
    await assert.rejects(loadOnChainLeaderboard(), /V2 Market Factory/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});


test("leaderboard indexes V1 legacy history and V2 positions with separate factory cursors", () => {
  const keys = ["BNB_RPC_URL", "MARKET_FACTORY_ADDRESS", "MARKET_FACTORY_V2_ADDRESS", "LEADERBOARD_START_BLOCK", "LEADERBOARD_V2_START_BLOCK", "LEADERBOARD_CHAIN_ID"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, {
    BNB_RPC_URL: "https://rpc.example.invalid",
    MARKET_FACTORY_ADDRESS: "0x1111111111111111111111111111111111111111",
    MARKET_FACTORY_V2_ADDRESS: "0x2222222222222222222222222222222222222222",
    LEADERBOARD_START_BLOCK: "100",
    LEADERBOARD_V2_START_BLOCK: "250",
    LEADERBOARD_CHAIN_ID: "97"
  });
  try {
    const configs = readConfigs();
    assert.deepEqual(configs.map(config => config.version), [1, 2]);
    assert.deepEqual(configs.map(config => config.startBlock), [100, 250]);
    assert.notEqual(configs[0].factoryAddress, configs[1].factoryAddress);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
