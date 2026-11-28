import { Contract, JsonRpcProvider, getAddress } from "ethers";

import { buildLeaderboard } from "./leaderboardScoring.js";

const FACTORY_ABI = [
  "event MarketCreated(address indexed marketAddress, string question, address indexed creator, uint256 deadline, uint256 feeBps)"
];
const MARKET_ABI = [
  "event BetPlaced(address indexed user, uint256 indexed choice, uint256 amount)",
  "event MarketResolved(uint8 indexed winningChoice, uint256 yesPool, uint256 noPool, bool refundMode)",
  "function YES() view returns (uint256)",
  "function NO() view returns (uint256)"
];

function requiredConfig() {
  const rpcUrl = String(process.env.BNB_RPC_URL || "").trim();
  const factoryAddress = String(process.env.MARKET_FACTORY_ADDRESS || "").trim();
  const startBlock = Number(process.env.LEADERBOARD_START_BLOCK);
  const chainId = Number(process.env.LEADERBOARD_CHAIN_ID);
  if (!rpcUrl || !factoryAddress || !Number.isSafeInteger(startBlock) || startBlock < 0 ||
      !Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error("Leaderboard blockchain indexing is not configured.");
  }
  return {
    rpcUrl,
    factoryAddress: getAddress(factoryAddress),
    startBlock,
    chainId,
    chunkSize: Math.min(5000, Math.max(100, Number(process.env.LEADERBOARD_LOG_CHUNK_SIZE) || 1500)),
    maxScanBlocks: Math.max(1000, Number(process.env.LEADERBOARD_MAX_SCAN_BLOCKS) || 200000)
  };
}

async function queryInChunks(contract, filter, fromBlock, toBlock, chunkSize) {
  const logs = [];
  for (let start = fromBlock; start <= toBlock; start += chunkSize) {
    const end = Math.min(toBlock, start + chunkSize - 1);
    const page = await contract.queryFilter(filter, start, end);
    logs.push(...page);
  }
  return logs;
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

export async function loadOnChainLeaderboard({ now = Date.now() } = {}) {
  const config = requiredConfig();
  const provider = new JsonRpcProvider(config.rpcUrl, config.chainId);
  try {
    const network = await provider.getNetwork();
    if (Number(network.chainId) !== config.chainId) {
      throw new Error("Leaderboard RPC network does not match the configured chain ID.");
    }
    const latestBlock = await provider.getBlockNumber();
    if (config.startBlock > latestBlock) throw new Error("Leaderboard start block is ahead of the RPC head.");
    if (latestBlock - config.startBlock > config.maxScanBlocks) {
      throw new Error("Leaderboard initial scan exceeds the configured safe block range.");
    }

    const factory = new Contract(config.factoryAddress, FACTORY_ABI, provider);
    const createdLogs = await queryInChunks(
      factory,
      factory.filters.MarketCreated(),
      config.startBlock,
      latestBlock,
      config.chunkSize
    );

    const marketRows = await mapWithConcurrency(createdLogs, 4, async created => {
      const address = getAddress(created.args.marketAddress);
      const market = new Contract(address, MARKET_ABI, provider);
      const [yesValue, noValue, betLogs, resolutionLogs] = await Promise.all([
        market.YES(),
        market.NO(),
        queryInChunks(market, market.filters.BetPlaced(), created.blockNumber, latestBlock, config.chunkSize),
        queryInChunks(market, market.filters.MarketResolved(), created.blockNumber, latestBlock, config.chunkSize)
      ]);
      if (!resolutionLogs.length) return [];
      const resolution = resolutionLogs[resolutionLogs.length - 1];
      const winningValue = BigInt(resolution.args.winningChoice);
      const winningChoice = winningValue === BigInt(yesValue) ? "YES"
        : winningValue === BigInt(noValue) ? "NO" : null;
      if (!winningChoice) return [];
      const refundMode = Boolean(resolution.args.refundMode);
      const resolutionBlock = await provider.getBlock(resolution.blockNumber);
      if (!resolutionBlock) throw new Error("Could not retrieve a market resolution block timestamp.");
      const resolvedAt = Number(resolutionBlock.timestamp) * 1000;

      return betLogs.map(log => {
        const rawChoice = BigInt(log.args.choice);
        const choice = rawChoice === BigInt(yesValue) ? "YES"
          : rawChoice === BigInt(noValue) ? "NO" : null;
        if (!choice) return null;
        return {
          wallet: String(log.args.user).toLowerCase(),
          market: address.toLowerCase(),
          choice,
          amount: BigInt(log.args.amount) > 0n ? 1 : 0,
          resolvedAt,
          winningChoice,
          refundMode,
          eventId: String(log.transactionHash).toLowerCase() + ":" + String(log.index ?? log.logIndex)
        };
      }).filter(Boolean);
    });

    const bets = marketRows.flat();
    const wallets = [...new Set(bets.map(bet => bet.wallet))];
    const User = (await import("../models/User.js")).default;
    const profiles = wallets.length
      ? await User.find({ walletAddress: { $in: wallets }, emailVerifiedAt: { $ne: null } })
          .select("walletAddress fullName").lean()
      : [];
    const eligibleWallets = new Set(profiles.map(profile => String(profile.walletAddress).toLowerCase()));
    const eligibleBets = bets.filter(bet => eligibleWallets.has(bet.wallet));
    return {
      chainId: config.chainId,
      factoryAddress: config.factoryAddress,
      indexedThroughBlock: latestBlock,
      marketCount: createdLogs.length,
      ...buildLeaderboard({ bets: eligibleBets, profiles, now })
    };
  } finally {
    provider.destroy();
  }
}
