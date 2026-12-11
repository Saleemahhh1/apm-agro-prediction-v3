import { BrowserProvider, Contract, JsonRpcProvider, formatUnits, parseUnits } from "ethers";

import MarketFactoryABI from "../contract/MarketFactory.json";
import PredictionMarketABI from "../contract/PredictionMarket.json";
import APMTokenABI from "../contract/APMToken.json";
import LiquidityLockerABI from "../contract/LiquidityLocker.json";
import VestingManagerABI from "../contract/VestingManager.json";
import { getActiveWalletProvider, assertActiveWallet } from "./walletProvider";
import { normalizeMarketStatus } from "./marketStatus";
import { isV2Market, readV2Market, getV2Markets, createV2Market, stakeOnV2Market, resolveV2Market, getV2UserPositions } from "./v2MarketHelpers";

const addresses = {
  factory: import.meta.env.VITE_MARKET_FACTORY_ADDRESS || import.meta.env.VITE_MARKET_FACTORY,
  factoryV2: import.meta.env.VITE_MARKET_FACTORY_V2_ADDRESS,
  token: import.meta.env.VITE_APM_TOKEN_ADDRESS || import.meta.env.VITE_APM_TOKEN,
  predictionMarket: import.meta.env.VITE_PREDICTION_MARKET_ADDRESS || import.meta.env.VITE_PREDICTION_MARKET,
  liquidityLocker: import.meta.env.VITE_LIQUIDITY_LOCKER_ADDRESS || import.meta.env.VITE_LIQUIDITY_LOCKER,
  vestingManager: import.meta.env.VITE_VESTING_MANAGER_ADDRESS || import.meta.env.VITE_VESTING_MANAGER,
};

let provider;
let signer;
let readProvider;

function getReadProvider() {
  if (readProvider) return readProvider;
  const rpcUrl = import.meta.env.VITE_BNB_RPC_URL || import.meta.env.VITE_RPC_URL;
  if (!rpcUrl) throw new Error("Read-only RPC is not configured. Set VITE_BNB_RPC_URL in the frontend environment.");
  readProvider = new JsonRpcProvider(rpcUrl, Number(import.meta.env.VITE_CHAIN_ID || 97));
  return readProvider;
}

function getReadFactoryContract() {
  return new Contract(requireAddress(addresses.factory, "Market Factory"), MarketFactoryABI, getReadProvider());
}

async function getWalletContext() {
  const injectedProvider = getActiveWalletProvider();
  if (!injectedProvider) throw new Error("Connect a wallet first using the APM Agro wallet selector.");
  provider = new BrowserProvider(injectedProvider);
  signer = await provider.getSigner();

  const expectedChainId = Number(import.meta.env.VITE_CHAIN_ID || 97);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== expectedChainId) {
    throw new Error(`Wrong network. Please switch your wallet to chain ID ${expectedChainId}.`);
  }
  return { provider, signer };
}

function requireAddress(value, label) {
  if (!value) throw new Error(`${label} address is missing. Configure its VITE_ environment variable in Vercel.`);
  return value;
}

async function getContract(address, abi, label) {
  const { signer: activeSigner } = await getWalletContext();
  return new Contract(requireAddress(address, label), abi, activeSigner);
}

export const getFactoryContract = () =>
  getContract(addresses.factory, MarketFactoryABI, "Market Factory");

export const getTokenContract = () =>
  getContract(addresses.token, APMTokenABI, "APM Token");

export const getLiquidityLockerContract = () =>
  getContract(addresses.liquidityLocker, LiquidityLockerABI, "Liquidity Locker");

export const getVestingManagerContract = () =>
  getContract(addresses.vestingManager, VestingManagerABI, "Vesting Manager");

async function getMarketContract(marketAddress) {
  if (!marketAddress) throw new Error("Market address is required.");
  return new Contract(marketAddress, PredictionMarketABI, getReadProvider());
}

async function getWritableMarketContract(marketAddress) {
  if (!marketAddress) throw new Error("Market address is required.");
  const { signer: activeSigner } = await getWalletContext();
  return new Contract(marketAddress, PredictionMarketABI, activeSigner);
}



async function readV1Market(marketAddress) {
  const market = await getMarketContract(marketAddress);
  const tokenAddress = await market.token();
  const token = new Contract(tokenAddress, APMTokenABI, getReadProvider());
  const decimals = Number(await token.decimals());
  const [question, statusText, yesPoolRaw, noPoolRaw, totalPoolRaw, deadline, creator, refundMode, winningChoice] =
    await Promise.all([
      market.question(),
      market.getMarketStatus(),
      market.getYesPool(),
      market.getNoPool(),
      market.getTotalPool(),
      market.deadline(),
      market.owner(),
      market.refundMode(),
      market.winningChoice(),
    ]);

  const yesPool = Number(formatUnits(yesPoolRaw, decimals));
  const noPool = Number(formatUnits(noPoolRaw, decimals));
  const totalLiquidity = Number(formatUnits(totalPoolRaw, decimals));
  const total = yesPool + noPool;

  return {
    id: marketAddress,
    question,
    description: "",
    yesPrice: total > 0 ? (yesPool / total) * 100 : 50,
    noPrice: total > 0 ? (noPool / total) * 100 : 50,
    totalLiquidity,
    liquidityPercentage: total > 0 ? 100 : 0,
    status: normalizeMarketStatus(statusText),
    creator,
    deadline: Number(deadline),
    yesPool,
    noPool,
    refundMode,
    winningChoice: Number(winningChoice),
  };
}

async function readMarket(marketAddress) {
  if (await isV2Market(marketAddress)) return readV2Market(marketAddress);
  return readV1Market(marketAddress);
}

export const allMarkets = async () => {
  const factory = getReadFactoryContract();
  const [legacyAddresses, v2Markets] = await Promise.all([
    factory.getAllMarkets(),
    addresses.factoryV2 ? getV2Markets() : Promise.resolve([])
  ]);
  const legacyMarkets = await mapWithConcurrency(legacyAddresses, 3, readV1Market);
  return [...legacyMarkets.map(market => ({ ...market, version: 1 })), ...v2Markets];
};

export const getMarketById = readMarket;

export const getOutcomePrices = async (marketId) => {
  const market = await readMarket(marketId);
  return { yes: market.yesPrice, no: market.noPrice };
};

export const getMarketStatus = async (marketId) => {
  if (await isV2Market(marketId)) return (await readV2Market(marketId)).status;
  const market = await getMarketContract(marketId);
  return normalizeMarketStatus(await market.getMarketStatus());
};

export const getMarketCreator = async (marketId) => {
  const market = await getMarketContract(marketId);
  return market.owner();
};

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function queryFilterInChunks(market, filter, fromBlock, toBlock) {
  const configuredChunkSize = Number(import.meta.env.VITE_ACTIVITY_BLOCK_RANGE || 5000);
  const baseChunkSize = Number.isFinite(configuredChunkSize)
    ? Math.min(10000, Math.max(500, Math.floor(configuredChunkSize)))
    : 5000;
  const logs = [];
  let start = fromBlock;
  let chunkSize = baseChunkSize;
  let minimumRangeAttempts = 0;

  while (start <= toBlock) {
    const end = Math.min(start + chunkSize - 1, toBlock);
    try {
      const chunkLogs = await market.queryFilter(filter, start, end);
      logs.push(...chunkLogs);
      start = end + 1;
      minimumRangeAttempts = 0;
      // Gradually return to the configured range after a smaller chunk succeeds.
      if (chunkSize < baseChunkSize) chunkSize = Math.min(baseChunkSize, chunkSize * 2);
    } catch (error) {
      if (chunkSize > 500) {
        chunkSize = Math.max(500, Math.floor(chunkSize / 2));
        await new Promise(resolve => setTimeout(resolve, 500));
        continue;
      }
      if (minimumRangeAttempts >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 500 * (2 ** minimumRangeAttempts)));
      minimumRangeAttempts += 1;
    }
  }
  return logs;
}

export const getUserDashboard = async (walletAddress) => {
  if (!walletAddress) {
    return { positions: [], createdMarkets: [], activity: [], totalStaked: 0, claimableCount: 0, warnings: { positions: [], createdMarkets: [], activity: null, activityLookbackLimited: false } };
  }

  const factory = getReadFactoryContract();
  const [marketAddresses, createdAddresses, v2MarketAddresses, v2CreatedAddresses] = await Promise.all([
    factory.getAllMarkets(),
    factory.getUserMarkets(walletAddress),
    addresses.factoryV2 ? getV2Factory(true).getAllMarkets() : Promise.resolve([]),
    addresses.factoryV2 ? getV2Factory(true).getUserMarkets(walletAddress) : Promise.resolve([])
  ]);

  // Keep RPC pressure bounded: a large market list must not fan out every
  // contract read at once and cause public BNB Testnet providers to rate-limit.
  const positionErrors = [];
  const createdMarketErrors = [];
  let activityErrors = 0;
  let activityLookbackLimited = false;
  const positions = await mapWithConcurrency(marketAddresses, 2, async (address) => {
    try {
      const market = await getMarketContract(address);
      const tokenAddress = await market.token();
      const token = new Contract(tokenAddress, APMTokenABI, getReadProvider());
      const [decimals, question, stakes, statusText, hasClaimed, winningChoice, refundMode, yesValue, noValue] =
        await Promise.all([
          token.decimals(),
          market.question(),
          market.getUserStakes(walletAddress),
          market.getMarketStatus(),
          market.hasClaimed(walletAddress),
          market.winningChoice(),
          market.refundMode(),
          market.YES(),
          market.NO(),
        ]);

      const yesStake = Number(formatUnits(stakes.yesStake ?? stakes[0], decimals));
      const noStake = Number(formatUnits(stakes.noStake ?? stakes[1], decimals));
      if (yesStake === 0 && noStake === 0) return null;

      const status = normalizeMarketStatus(statusText);
      const isWinningStake = refundMode
        ? yesStake > 0 || noStake > 0
        : (winningChoice === yesValue && yesStake > 0) || (winningChoice === noValue && noStake > 0);

      return {
        id: address,
        question,
        yesStake,
        noStake,
        totalStake: yesStake + noStake,
        status,
        hasClaimed,
        claimable: status === "Resolved" && !hasClaimed && isWinningStake,
      };
    } catch (error) {
      console.warn("Could not load position for market", address, error);
      positionErrors.push({ marketId: address, message: error?.shortMessage || error?.message || "RPC read failed" });
      return null;
    }
  });

  const v2Positions = await mapWithConcurrency(v2MarketAddresses, 2, async (address) => {
    try {
      const [details, userPositions] = await Promise.all([
        readV2Market(address),
        getV2UserPositions(address, walletAddress)
      ]);
      if (!userPositions.length) return null;
      const yesStake = userPositions.filter(position => position.choice === 1)
        .reduce((sum, position) => sum + Number(position.amount), 0);
      const noStake = userPositions.filter(position => position.choice === 2)
        .reduce((sum, position) => sum + Number(position.amount), 0);
      const claimablePositions = userPositions.filter(position => position.claimable);
      return {
        id: address, version: 2, question: details.question, yesStake, noStake,
        totalStake: yesStake + noStake, status: details.status,
        hasClaimed: userPositions.every(position => position.claimed),
        claimable: claimablePositions.length > 0,
        claimablePositionIds: claimablePositions.map(position => position.id),
        positionCount: userPositions.length
      };
    } catch (error) {
      console.warn("Could not load V2 positions for market", address, error);
      positionErrors.push({ marketId: address, message: error?.shortMessage || error?.message || "RPC read failed" });
      return null;
    }
  });

  const createdMarkets = await mapWithConcurrency([...createdAddresses, ...v2CreatedAddresses], 2, async (address) => {
    try {
      return await readMarket(address);
    } catch (error) {
      console.warn("Could not load created market", address, error);
      createdMarketErrors.push({ marketId: address, message: error?.shortMessage || error?.message || "RPC read failed" });
      return null;
    }
  });
  const activePositions = [...positions.filter(Boolean), ...v2Positions.filter(Boolean)];
  const activeCreatedMarkets = createdMarkets.filter(Boolean);

  // Historical logs are intentionally read in bounded block windows and
  // sequentially. The optional lookback can be increased in Vercel without
  // changing contract logic; the default keeps public RPC requests manageable.
  let activity = [];
  let activityError = null;
  try {
    const latestBlock = await getReadProvider().getBlockNumber();
    const configuredLookback = Number(import.meta.env.VITE_ACTIVITY_LOOKBACK_BLOCKS || 50000);
    const lookbackBlocks = Number.isFinite(configuredLookback) && configuredLookback > 0
      ? Math.floor(configuredLookback)
      : 50000;
    const fromBlock = Math.max(0, latestBlock - lookbackBlocks);
    activityLookbackLimited = fromBlock > 0;
    const collected = [];

    const collectMarketActivity = async (address, version) => {
      try {
        const eventAbi = version === 2 ? [
          "event BetPlaced(address indexed user, uint256 indexed choice, uint256 indexed positionId, uint256 amount)",
          "event RewardClaimed(address indexed user, uint256 indexed positionId, uint256 winningStake, uint256 profitShare, uint256 fee, uint256 payout)",
          "event RefundClaimed(address indexed user, uint256 indexed positionId, uint256 amount)"
        ] : [
          "event BetPlaced(address indexed user, uint256 indexed choice, uint256 amount)",
          "event RewardClaimed(address indexed user, uint256 winningStake, uint256 profitShare, uint256 fee, uint256 payout)",
          "event RefundClaimed(address indexed user, uint256 amount)"
        ];
        const market = new Contract(address, eventAbi, getReadProvider());
        const [tokenAddress, question] = await Promise.all([
          new Contract(address, version === 2 ? [
            "function token() view returns (address)",
            "function question() view returns (string)"
          ] : PredictionMarketABI, getReadProvider()).token(),
          new Contract(address, version === 2 ? [
            "function token() view returns (address)",
            "function question() view returns (string)"
          ] : PredictionMarketABI, getReadProvider()).question()
        ]);
        const token = new Contract(tokenAddress, APMTokenABI, getReadProvider());
        const decimals = Number(await token.decimals());
        const [bets, rewards, refunds] = await Promise.all([
          queryFilterInChunks(market, market.filters.BetPlaced(walletAddress), fromBlock, latestBlock),
          queryFilterInChunks(market, market.filters.RewardClaimed(walletAddress), fromBlock, latestBlock),
          queryFilterInChunks(market, market.filters.RefundClaimed(walletAddress), fromBlock, latestBlock)
        ]);
        const logId = log => String(log.index ?? log.logIndex ?? 0);
        collected.push(
          ...bets.map(log => ({ id: log.transactionHash + "-bet-" + logId(log), market: question, marketId: address, version, type: "Stake", amount: Number(formatUnits(log.args.amount, decimals)), positionId: version === 2 ? String(log.args.positionId) : undefined, txHash: log.transactionHash, blockNumber: log.blockNumber, logIndex: Number(log.index ?? log.logIndex ?? 0) })),
          ...rewards.map(log => ({ id: log.transactionHash + "-reward-" + logId(log), market: question, marketId: address, version, type: "Reward claimed", amount: Number(formatUnits(log.args.payout, decimals)), positionId: version === 2 ? String(log.args.positionId) : undefined, txHash: log.transactionHash, blockNumber: log.blockNumber, logIndex: Number(log.index ?? log.logIndex ?? 0) })),
          ...refunds.map(log => ({ id: log.transactionHash + "-refund-" + logId(log), market: question, marketId: address, version, type: "Refund claimed", amount: Number(formatUnits(log.args.amount, decimals)), positionId: version === 2 ? String(log.args.positionId) : undefined, txHash: log.transactionHash, blockNumber: log.blockNumber, logIndex: Number(log.index ?? log.logIndex ?? 0) }))
        );
      } catch (error) {
        activityErrors += 1;
        console.warn("Could not load recent historical activity for market", address, "version", version, error);
      }
    };

    for (const address of marketAddresses) await collectMarketActivity(address, 1);
    for (const address of v2MarketAddresses) await collectMarketActivity(address, 2);
    activity = collected.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex).slice(0, 30);
  } catch (error) {
    activityError = error?.shortMessage || error?.message || "Recent transaction history could not be loaded.";
    console.warn("Could not load recent historical activity", error);
  }
  if (!activityError && activityErrors > 0) activityError = "Some market transaction logs could not be retrieved. The list may be incomplete.";

  return {
    positions: activePositions,
    createdMarkets: activeCreatedMarkets,
    activity,
    totalStaked: activePositions.reduce((sum, item) => sum + item.totalStake, 0),
    claimableCount: activePositions.reduce((count, item) => count + (item.version === 2 ? (item.claimablePositionIds || []).length : Number(item.claimable)), 0),
    warnings: { positions: positionErrors, createdMarkets: createdMarketErrors, activity: activityError, activityLookbackLimited },
  };
};

export const getFactoryOwner = async (marketId) => {
  if (marketId && await isV2Market(marketId)) {
    return getV2Factory(true).owner();
  }
  const factory = getReadFactoryContract();
  return factory.owner();
};

export const stakeOnMarket = async (marketId, outcome, amount) => {
  if (outcome !== "YES" && outcome !== "NO") throw new Error("Select a valid YES or NO outcome.");
  if (await isV2Market(marketId)) return stakeOnV2Market(marketId, outcome, amount);
  const market = await getWritableMarketContract(marketId);
  const tokenAddress = await market.token();
  const { signer: activeSigner } = await getWalletContext();
  const token = new Contract(tokenAddress, APMTokenABI, activeSigner);
  const decimals = Number(await token.decimals());
  const value = parseUnits(String(amount), decimals);
  if (value <= 0n) throw new Error("Stake amount must be greater than zero.");

  const account = await activeSigner.getAddress();
  await assertActiveWallet(account);
  const currentAllowance = await token.allowance(account, marketId);
  if (currentAllowance < value) {
    const approval = await token.approve(marketId, value);
    const approvalReceipt = await approval.wait();
    if (!approvalReceipt || approvalReceipt.status !== 1) throw new Error("APM token approval was not confirmed.");
    await assertActiveWallet(account);
  }

  const yesValue = await market.YES();
  const noValue = await market.NO();
  const choice = outcome === "YES" ? yesValue : noValue;
  await assertActiveWallet(account);
  const tx = await market.placeBet(choice, value);
  return tx.wait();
};

export const resolveMarket = async (marketId, outcome) => {
  if (outcome !== "YES" && outcome !== "NO") throw new Error("Select a valid YES or NO resolution outcome.");
  if (await isV2Market(marketId)) return resolveV2Market(marketId, outcome);
  const factory = await getFactoryContract();
  const market = await getWritableMarketContract(marketId);
  const choice = outcome === "YES" ? await market.YES() : await market.NO();
  await assertActiveWallet(await market.runner.getAddress());
  const tx = await factory.resolveMarket(marketId, choice);
  return tx.wait();
};

export const createMarket = async ({ question, deadline }) => {
  // New markets are V2-only. Never fall back to the legacy percentage-fee factory.
  if (!addresses.factoryV2) {
    throw new Error("V2 market creation is not configured. Set VITE_MARKET_FACTORY_V2_ADDRESS after the V2 factory is deployed and verified.");
  }
  return createV2Market({ question, deadline });
};

export const getContractAddresses = () => ({ ...addresses });

export const claimWinnings = async (marketId) => {
  if (await isV2Market(marketId)) throw new Error("V2 claims are position-specific. Select an eligible position to claim.");
  const market = await getWritableMarketContract(marketId);
  await assertActiveWallet(await market.runner.getAddress());
  const tx = await market.claim();
  return tx.wait();
};

export const getTokenBalance = async (walletAddress) => {
  const token = await getTokenContract();
  const { signer: activeSigner } = await getWalletContext();
  const address = walletAddress || await activeSigner.getAddress();
  const [balance, decimals, symbol] = await Promise.all([
    token.balanceOf(address),
    token.decimals(),
    token.symbol(),
  ]);
  return { balance: formatUnits(balance, decimals), symbol };
};

export const getVestingPosition = async (beneficiary) => {
  const manager = await getVestingManagerContract();
  const [position, claimable, outstanding] = await Promise.all([
    manager.vestings(beneficiary),
    manager.calculatableVest(beneficiary),
    manager.totalOutstanding(),
  ]);
  return { position, claimable, outstanding };
};

export const getLiquidityLock = async (lockId) => {
  const locker = await getLiquidityLockerContract();
  return locker.getLock(lockId);
};
