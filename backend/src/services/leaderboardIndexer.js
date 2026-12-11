import { Contract, JsonRpcProvider, getAddress } from "ethers";

import LeaderboardBet from "../models/LeaderboardBet.js";
import LeaderboardCursor from "../models/LeaderboardCursor.js";
import LeaderboardMarket from "../models/LeaderboardMarket.js";
import User from "../models/User.js";
import { buildLeaderboard } from "./leaderboardScoring.js";

const FACTORY_ABI = {
  1: ["event MarketCreated(address indexed marketAddress, string question, address indexed creator, uint256 deadline, uint256 feeBps)"],
  2: ["event MarketCreated(address indexed marketAddress, string question, address indexed creator, uint256 deadline)"]
};
const MARKET_ABI = {
  1: [
    "event BetPlaced(address indexed user, uint256 indexed choice, uint256 amount)",
    "event MarketResolved(uint8 indexed winningChoice, uint256 yesPool, uint256 noPool, bool refundMode)",
    "function YES() view returns (uint256)",
    "function NO() view returns (uint256)"
  ],
  2: [
    "event BetPlaced(address indexed user, uint256 indexed choice, uint256 indexed positionId, uint256 amount)",
    "event MarketResolved(uint8 indexed winningChoice, uint256 yesPool, uint256 noPool, bool refundMode)",
    "function YES() view returns (uint256)",
    "function NO() view returns (uint256)"
  ]
};

let syncInProgress = false;
let workerTimer = null;

export function readConfigs() {
  const rpcUrl = String(process.env.BNB_RPC_URL || "").trim();
  const startBlock = Number(process.env.LEADERBOARD_START_BLOCK);
  const chainId = Number(process.env.LEADERBOARD_CHAIN_ID);
  const v2Address = String(process.env.MARKET_FACTORY_V2_ADDRESS || "").trim();
  if (!rpcUrl || !Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error("Leaderboard blockchain indexing is not configured.");
  }
  if (!v2Address) throw new Error("V2 Market Factory address is required before publishing complete leaderboard rankings.");
  const common = {
    rpcUrl, chainId,
    chunkSize: Math.min(5000, Math.max(100, Number(process.env.LEADERBOARD_LOG_CHUNK_SIZE) || 1500)),
    chunksPerSync: Math.min(20, Math.max(1, Number(process.env.LEADERBOARD_CHUNKS_PER_SYNC) || 4)),
    confirmations: Math.min(20, Math.max(1, Number(process.env.LEADERBOARD_CONFIRMATIONS) || 3))
  };
  const configs = [];
  const legacyAddress = String(process.env.MARKET_FACTORY_ADDRESS || "").trim();
  if (legacyAddress) {
    if (!Number.isSafeInteger(startBlock) || startBlock < 0) throw new Error("LEADERBOARD_START_BLOCK must be valid when the legacy factory is configured.");
    configs.push({ ...common, version: 1, factoryAddress: getAddress(legacyAddress).toLowerCase(), startBlock });
  }
  {
    const v2Start = Number(process.env.LEADERBOARD_V2_START_BLOCK ?? process.env.LEADERBOARD_START_BLOCK);
    if (!Number.isSafeInteger(v2Start) || v2Start < 0) throw new Error("LEADERBOARD_V2_START_BLOCK must be a valid non-negative block number.");
    configs.push({ ...common, version: 2, factoryAddress: getAddress(v2Address).toLowerCase(), startBlock: v2Start });
  }
  if (!configs.length) throw new Error("Configure the V2 Market Factory and its leaderboard start block.");
  return configs;
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function syncChunk({ provider, config, factory, fromBlock, toBlock }) {
  const createdLogs = await factory.queryFilter(factory.filters.MarketCreated(), fromBlock, toBlock);
  await mapWithConcurrency(createdLogs, 4, async log => {
    const marketAddress = getAddress(log.args.marketAddress).toLowerCase();
    const market = new Contract(marketAddress, MARKET_ABI[config.version], provider);
    const [yesValue, noValue] = await Promise.all([market.YES(), market.NO()]);
    await LeaderboardMarket.updateOne(
      { chainId: config.chainId, factoryAddress: config.factoryAddress, marketAddress },
      { $setOnInsert: {
        chainId: config.chainId, factoryAddress: config.factoryAddress, marketAddress,
        question: String(log.args.question || "").slice(0, 500),
        creator: String(log.args.creator || "").toLowerCase(),
        createdBlock: log.blockNumber, yesValue: String(yesValue), noValue: String(noValue)
      } },
      { upsert: true }
    );
  });

  const markets = await LeaderboardMarket.find({
    chainId: config.chainId, factoryAddress: config.factoryAddress, createdBlock: { $lte: toBlock }
  }).select("marketAddress createdBlock yesValue noValue").lean();

  const eventGroups = await mapWithConcurrency(markets, 4, async marketInfo => {
    const from = Math.max(fromBlock, marketInfo.createdBlock);
    if (from > toBlock) return [];
    const market = new Contract(marketInfo.marketAddress, MARKET_ABI[config.version], provider);
    const [betLogs, resolutionLogs] = await Promise.all([
      market.queryFilter(market.filters.BetPlaced(), from, toBlock),
      market.queryFilter(market.filters.MarketResolved(), from, toBlock)
    ]);
    return [
      ...betLogs.map(log => ({ kind: "bet", log, marketInfo })),
      ...resolutionLogs.map(log => ({ kind: "resolution", log, marketInfo }))
    ];
  });

  const events = eventGroups.flat();
  const blockNumbers = [...new Set(events.map(event => event.log.blockNumber))];
  const blockTimestamps = new Map(await mapWithConcurrency(blockNumbers, 8, async blockNumber => {
    const block = await provider.getBlock(blockNumber);
    if (!block) throw new Error("Could not retrieve a BNB block timestamp for leaderboard indexing.");
    return [blockNumber, new Date(Number(block.timestamp) * 1000)];
  }));

  const betOperations = [];
  const resolutionOperations = [];
  for (const event of events) {
    const { log, marketInfo } = event;
    const timestamp = blockTimestamps.get(log.blockNumber);
    if (event.kind === "bet") {
      const rawChoice = BigInt(log.args.choice);
      const choice = rawChoice === BigInt(marketInfo.yesValue) ? "YES"
        : rawChoice === BigInt(marketInfo.noValue) ? "NO" : null;
      if (!choice || BigInt(log.args.amount) <= 0n) continue;
      // V2 emits one event per immutable position; log index makes every
      // position independently idempotent without changing scoring policy.
      const eventId = String(log.transactionHash).toLowerCase() + ":" + String(log.index ?? log.logIndex);
      betOperations.push({
        updateOne: {
          filter: { chainId: config.chainId, factoryAddress: config.factoryAddress, eventId },
          update: { $setOnInsert: {
            chainId: config.chainId, factoryAddress: config.factoryAddress, eventId,
            marketAddress: marketInfo.marketAddress,
            walletAddress: String(log.args.user).toLowerCase(), choice,
            blockNumber: log.blockNumber, blockTimestamp: timestamp
          } },
          upsert: true
        }
      });
    } else {
      const rawWinningChoice = BigInt(log.args.winningChoice);
      const winningChoice = rawWinningChoice === BigInt(marketInfo.yesValue) ? "YES"
        : rawWinningChoice === BigInt(marketInfo.noValue) ? "NO" : null;
      if (!winningChoice) continue;
      resolutionOperations.push({
        updateOne: {
          filter: { chainId: config.chainId, factoryAddress: config.factoryAddress, marketAddress: marketInfo.marketAddress },
          update: { $set: {
            winningChoice, refundMode: Boolean(log.args.refundMode),
            resolvedAt: timestamp, resolvedBlock: log.blockNumber
          } }
        }
      });
    }
  }
  if (betOperations.length) await LeaderboardBet.bulkWrite(betOperations, { ordered: false });
  if (resolutionOperations.length) await LeaderboardMarket.bulkWrite(resolutionOperations, { ordered: false });
}

async function syncFactoryConfig(provider, config, safeHead) {
  if (safeHead < config.startBlock) return;
  let cursor = await LeaderboardCursor.findOneAndUpdate(
    { chainId: config.chainId, factoryAddress: config.factoryAddress },
    { $setOnInsert: {
      chainId: config.chainId, factoryAddress: config.factoryAddress,
      lastIndexedBlock: config.startBlock - 1, status: "indexing"
    } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  const factory = new Contract(config.factoryAddress, FACTORY_ABI[config.version], provider);
  for (let index = 0; index < config.chunksPerSync && cursor.lastIndexedBlock < safeHead; index += 1) {
    const fromBlock = Math.max(config.startBlock, cursor.lastIndexedBlock + 1);
    const toBlock = Math.min(safeHead, fromBlock + config.chunkSize - 1);
    await syncChunk({ provider, config, factory, fromBlock, toBlock });
    cursor.lastIndexedBlock = toBlock;
    cursor.status = toBlock >= safeHead ? "ready" : "indexing";
    await cursor.save();
  }
}

export async function syncLeaderboardIndex() {
  if (syncInProgress) return;
  syncInProgress = true;
  let provider;
  try {
    const configs = readConfigs();
    const first = configs[0];
    provider = new JsonRpcProvider(first.rpcUrl, first.chainId);
    const network = await provider.getNetwork();
    if (Number(network.chainId) !== first.chainId) throw new Error("Leaderboard RPC network does not match configured chain ID.");
    const safeHead = await provider.getBlockNumber() - first.confirmations;
    for (const config of configs) await syncFactoryConfig(provider, config, safeHead);
  } catch (error) {
    console.error("Leaderboard indexer sync failed:", { name: error?.name || "Error", code: typeof error?.code === "string" || typeof error?.code === "number" ? error.code : null });
  } finally {
    if (provider) provider.destroy();
    syncInProgress = false;
  }
}

export function startLeaderboardIndexer() {
  if (workerTimer) return;
  try { readConfigs(); }
  catch {
    console.info("Leaderboard indexer is dormant until its BNB RPC, factory address(es), chain ID and start block are configured.");
    return;
  }
  void syncLeaderboardIndex();
  workerTimer = setInterval(() => { void syncLeaderboardIndex(); }, 15_000);
  workerTimer.unref?.();
}

export async function loadOnChainLeaderboard({ now = Date.now() } = {}) {
  const configs = readConfigs();
  const provider = new JsonRpcProvider(configs[0].rpcUrl, configs[0].chainId);
  try {
    const latestBlock = await provider.getBlockNumber();
    const safeHead = latestBlock - configs[0].confirmations;
    const allMarkets = [];
    const allStoredBets = [];
    const cursors = [];
    for (const config of configs) {
      const cursor = await LeaderboardCursor.findOne({
        chainId: config.chainId, factoryAddress: config.factoryAddress
      }).lean();
      if (!cursor || cursor.lastIndexedBlock < safeHead) {
        throw new Error(`Leaderboard factory V${config.version} is still indexing verified BNB Chain history.`);
      }
      cursors.push({ version: config.version, factoryAddress: config.factoryAddress, lastIndexedBlock: cursor.lastIndexedBlock });
      const markets = await LeaderboardMarket.find({
        chainId: config.chainId, factoryAddress: config.factoryAddress, resolvedAt: { $ne: null }
      }).select("factoryAddress marketAddress winningChoice refundMode resolvedAt").lean();
      allMarkets.push(...markets);
      const marketAddresses = markets.map(market => market.marketAddress);
      if (marketAddresses.length) {
        const bets = await LeaderboardBet.find({
          chainId: config.chainId, factoryAddress: config.factoryAddress,
          marketAddress: { $in: marketAddresses }
        }).select("eventId factoryAddress marketAddress walletAddress choice").lean();
        allStoredBets.push(...bets);
      }
    }
    const wallets = [...new Set(allStoredBets.map(bet => bet.walletAddress))];
    const profiles = wallets.length
      ? await User.find({ walletAddress: { $in: wallets }, emailVerifiedAt: { $ne: null } })
          .select("walletAddress fullName").lean()
      : [];
    const eligibleWallets = new Set(profiles.map(profile => String(profile.walletAddress).toLowerCase()));
    const marketMap = new Map(allMarkets.map(market => [market.factoryAddress + ":" + market.marketAddress, market]));
    const bets = allStoredBets.filter(bet => eligibleWallets.has(bet.walletAddress)).map(bet => {
      const market = marketMap.get(bet.factoryAddress + ":" + bet.marketAddress);
      if (!market) return null;
      return {
        wallet: bet.walletAddress, market: bet.marketAddress, choice: bet.choice,
        amount: 1, resolvedAt: new Date(market.resolvedAt).getTime(),
        winningChoice: market.winningChoice, refundMode: market.refundMode, eventId: bet.eventId
      };
    }).filter(Boolean);
    return {
      chainId: configs[0].chainId,
      factoryAddress: configs[0].factoryAddress,
      factoryAddresses: configs.map(config => ({ version: config.version, address: config.factoryAddress })),
      indexedThroughBlock: Math.min(...cursors.map(cursor => cursor.lastIndexedBlock)),
      marketCount: allMarkets.length,
      ...buildLeaderboard({ bets, profiles, now })
    };
  } finally {
    provider.destroy();
  }
}
