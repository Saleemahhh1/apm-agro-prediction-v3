import { BrowserProvider, Contract, JsonRpcProvider, formatUnits, parseUnits } from "ethers";
import MarketFactoryV2ABI from "../contract/MarketFactoryV2.json";
import PredictionMarketV2ABI from "../contract/PredictionMarketV2.json";
import APMTokenABI from "../contract/APMToken.json";
import { getActiveWalletProvider, assertActiveWallet } from "./walletProvider";
import { normalizeMarketStatus } from "./marketStatus";

const factoryAddress = import.meta.env.VITE_MARKET_FACTORY_V2_ADDRESS || "";
let readProvider;

function requireAddress(value, label) {
  if (!value || !/^0x[0-9a-fA-F]{40}$/.test(value) || /^0x0{40}$/i.test(value)) {
    throw new Error(`${label} address is missing or invalid. Configure VITE_MARKET_FACTORY_V2_ADDRESS in the frontend environment.`);
  }
  return value;
}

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

function getReadProvider() {
  if (readProvider) return readProvider;
  const rpcUrl = import.meta.env.VITE_BNB_RPC_URL || import.meta.env.VITE_RPC_URL;
  if (!rpcUrl) throw new Error("Read-only RPC is not configured. Set VITE_BNB_RPC_URL.");
  readProvider = new JsonRpcProvider(rpcUrl, Number(import.meta.env.VITE_CHAIN_ID || 97));
  return readProvider;
}

async function getWalletSigner() {
  const injected = getActiveWalletProvider();
  if (!injected) throw new Error("Connect a wallet first.");
  const provider = new BrowserProvider(injected);
  const network = await provider.getNetwork();
  const expected = Number(import.meta.env.VITE_CHAIN_ID || 97);
  if (Number(network.chainId) !== expected) throw new Error(`Wrong network. Switch to chain ID ${expected}.`);
  return provider.getSigner();
}

export function getV2Factory(readOnly = true) {
  const address = requireAddress(factoryAddress, "V2 Market Factory");
  return new Contract(address, MarketFactoryV2ABI, readOnly ? getReadProvider() : undefined);
}

export async function isV2Market(marketAddress) {
  if (!factoryAddress || !marketAddress) return false;
  try {
    const factory = getV2Factory(true);
    return Boolean(await factory.isMarket(marketAddress));
  } catch (error) {
    // A configured V2 registry that cannot be read must not silently route a
    // possibly-V2 address through the legacy V1 ABI.
    throw new Error(`Unable to verify market version against the V2 factory: ${error?.shortMessage || error?.message || "RPC error"}`);
  }
}

export async function readV2Market(marketAddress) {
  const market = new Contract(marketAddress, PredictionMarketV2ABI, getReadProvider());
  const tokenAddress = await market.token();
  const token = new Contract(tokenAddress, APMTokenABI, getReadProvider());
  const [decimals, question, statusText, yesRaw, noRaw, totalRaw, deadline, creator, refundMode, winningChoice, participants, yesParticipants, noParticipants, yesPositions, noPositions, paused] =
    await Promise.all([
      token.decimals(), market.question(), market.getMarketStatus(), market.getYesPool(),
      market.getNoPool(), market.getTotalPool(), market.deadline(), market.owner(),
      market.refundMode(), market.winningChoice(), market.participantCount(),
      market.yesParticipantCount(), market.noParticipantCount(), market.yesPositionCount(),
      market.noPositionCount(), market.tradingPaused()
    ]);
  const yesPool = Number(formatUnits(yesRaw, decimals));
  const noPool = Number(formatUnits(noRaw, decimals));
  const totalLiquidity = Number(formatUnits(totalRaw, decimals));
  const total = yesPool + noPool;
  return {
    id: marketAddress, version: 2, question, description: "",
    yesPrice: total ? yesPool / total * 100 : 50,
    noPrice: total ? noPool / total * 100 : 50,
    totalLiquidity, liquidityPercentage: total ? 100 : 0,
    status: normalizeMarketStatus(statusText), creator, deadline: Number(deadline),
    yesPool, noPool, refundMode, winningChoice: Number(winningChoice),
    participantCount: Number(participants), yesParticipantCount: Number(yesParticipants),
    noParticipantCount: Number(noParticipants), yesPositionCount: Number(yesPositions),
    noPositionCount: Number(noPositions), tradingPaused: Boolean(paused)
  };
}

export async function getV2Markets() {
  const factory = getV2Factory(true);
  const addresses = await factory.getAllMarkets();
  return mapWithConcurrency(addresses, 3, readV2Market);
}

export async function createV2Market({ question, deadline }) {
  if (!question || !question.trim()) throw new Error("Enter a market question.");
  const deadlineValue = BigInt(deadline);
  if (deadlineValue <= BigInt(Math.floor(Date.now() / 1000))) throw new Error("The market deadline must be in the future.");
  const signer = await getWalletSigner();
  const factory = new Contract(requireAddress(factoryAddress, "V2 Market Factory"), MarketFactoryV2ABI, signer);
  const [factoryToken, deployer] = await Promise.all([factory.token(), factory.marketDeployer()]);
  if (!factoryToken || /^0x0{40}$/i.test(factoryToken)) throw new Error("V2 factory has no valid APM token configured.");
  const configuredToken = import.meta.env.VITE_APM_TOKEN_ADDRESS || import.meta.env.VITE_APM_TOKEN;
  if (configuredToken && factoryToken.toLowerCase() !== configuredToken.toLowerCase()) {
    throw new Error("Configured APM token does not match the token permanently configured in the V2 factory.");
  }
  if (!deployer || /^0x0{40}$/i.test(deployer) || await getReadProvider().getCode(deployer) === "0x") {
    throw new Error("V2 factory deployer is not configured with deployed contract code. Market creation is disabled.");
  }
  // V2 createMarket(question, deadline) has no creation fee and needs no token approval.
  await factory.createMarket.staticCall(question.trim(), deadlineValue);
  await assertActiveWallet(await signer.getAddress());
  const tx = await factory.createMarket(question.trim(), deadlineValue);
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error("V2 market creation transaction was not confirmed.");

  const factoryAddressOnChain = await factory.getAddress();
  const createdEvents = receipt.logs
    .filter(log => String(log.address).toLowerCase() === factoryAddressOnChain.toLowerCase())
    .map(log => {
      try { return factory.interface.parseLog(log); } catch { return null; }
    })
    .filter(event => event?.name === "MarketCreated");
  if (createdEvents.length !== 1) throw new Error("Market creation receipt did not contain exactly one event from the configured V2 factory.");

  const created = createdEvents[0].args;
  const marketAddress = String(created.marketAddress);
  const creator = await signer.getAddress();
  if (!/^0x[0-9a-fA-F]{40}$/.test(marketAddress) || /^0x0{40}$/i.test(marketAddress)) {
    throw new Error("V2 factory emitted an invalid market address.");
  }
  if (String(created.question) !== question.trim() || String(created.creator).toLowerCase() !== creator.toLowerCase() || BigInt(created.deadline) !== deadlineValue) {
    throw new Error("V2 MarketCreated event does not match the requested market details and creator.");
  }
  if (!(await factory.isMarket(marketAddress)) || await getReadProvider().getCode(marketAddress) === "0x") {
    throw new Error("New market is not deployed and registered in the configured V2 factory.");
  }

  const deployedMarket = new Contract(marketAddress, PredictionMarketV2ABI, getReadProvider());
  const [deployedFactory, deployedToken, deployedOwner, deployedDeadline, deployedQuestion] = await Promise.all([
    deployedMarket.factory(), deployedMarket.token(), deployedMarket.owner(), deployedMarket.deadline(), deployedMarket.question()
  ]);
  if (
    String(deployedFactory).toLowerCase() !== factoryAddressOnChain.toLowerCase() ||
    String(deployedToken).toLowerCase() !== String(factoryToken).toLowerCase() ||
    String(deployedOwner).toLowerCase() !== creator.toLowerCase() ||
    BigInt(deployedDeadline) !== deadlineValue ||
    String(deployedQuestion) !== question.trim()
  ) {
    throw new Error("New V2 market identity does not match the factory, token, creator, question, and deadline.");
  }
  return { ...receipt, marketAddress };
}

export async function stakeOnV2Market(marketAddress, outcome, amount) {
  if (outcome !== "YES" && outcome !== "NO") throw new Error("Select a valid YES or NO outcome.");
  const signer = await getWalletSigner();
  const market = new Contract(marketAddress, PredictionMarketV2ABI, signer);
  const tokenAddress = await market.token();
  const token = new Contract(tokenAddress, APMTokenABI, signer);
  const decimals = Number(await token.decimals());
  const value = parseUnits(String(amount), decimals);
  const minimum = await market.MIN_POSITION();
  if (value < minimum) throw new Error(`Each V2 position must be at least ${formatUnits(minimum, decimals)} APM.`);
  if (await market.resolved()) throw new Error("This market is already resolved.");
  if (await market.tradingPaused()) throw new Error("Trading is currently paused for this market.");
  const choice = outcome === "YES" ? await market.YES() : await market.NO();
  const account = await signer.getAddress();
  await assertActiveWallet(account);
  const allowance = await token.allowance(account, marketAddress);
  if (allowance < value) {
    const approval = await token.approve(marketAddress, value);
    const approvalReceipt = await approval.wait();
    if (!approvalReceipt || approvalReceipt.status !== 1) throw new Error("APM token approval was not confirmed.");
    await assertActiveWallet(account);
  }
  await assertActiveWallet(account);
  const tx = await market.placeBet(choice, value);
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error("V2 position transaction was not confirmed.");
  return receipt;
}

export async function getV2UserPositions(marketAddress, walletAddress) {
  if (!walletAddress) return [];
  const market = new Contract(marketAddress, PredictionMarketV2ABI, getReadProvider());
  const [tokenAddress, resolved, refundMode, winningChoice, pageSizeRaw] = await Promise.all([
    market.token(), market.resolved(), market.refundMode(), market.winningChoice(), market.MAX_POSITION_PAGE_SIZE()
  ]);
  const token = new Contract(tokenAddress, APMTokenABI, getReadProvider());
  const decimals = Number(await token.decimals());
  const pageSize = Math.min(100, Number(pageSizeRaw));
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error("V2 contract returned an invalid position page size.");
  const ids = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await market.getUserPositionIdsPage(walletAddress, offset, pageSize);
    ids.push(...page);
    if (page.length < pageSize) break;
  }
  const wallet = walletAddress.toLowerCase();
  const positions = await mapWithConcurrency(ids, 4, async id => {
    const [owner, choice, amount, claimed] = await market.positions(id);
    if (String(owner).toLowerCase() !== wallet) throw new Error("V2 position ownership mismatch. Claiming is blocked.");
    const isWinning = refundMode || Number(choice) === Number(winningChoice);
    return {
      id: String(id), owner, choice: Number(choice), amount: formatUnits(amount, decimals),
      amountRaw: amount, claimed: Boolean(claimed),
      claimable: Boolean(resolved && isWinning && !claimed),
      refundMode: Boolean(refundMode), claimFee: refundMode ? "0" : "10"
    };
  });
  return positions;
}

export async function claimV2Position(marketAddress, positionId, expectedWallet) {
  const signer = await getWalletSigner();
  const account = await signer.getAddress();
  if (!expectedWallet || account.toLowerCase() !== expectedWallet.toLowerCase()) {
    throw new Error("Connected wallet changed. Reconnect the original position owner before claiming.");
  }
  const market = new Contract(marketAddress, PredictionMarketV2ABI, signer);
  const [position, resolved, refundMode, winningChoice] = await Promise.all([
    market.positions(positionId), market.resolved(), market.refundMode(), market.winningChoice()
  ]);
  if (String(position.owner).toLowerCase() !== account.toLowerCase()) throw new Error("This wallet does not own the selected position.");
  if (!resolved) throw new Error("This market has not been resolved.");
  if (position.claimed) throw new Error("This position has already been claimed.");
  if (!refundMode && Number(position.choice) !== Number(winningChoice)) throw new Error("This position did not win.");
  await assertActiveWallet(account);
  const tx = await market.claimPosition(positionId);
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error("Position claim was not confirmed.");
  return receipt;
}

export async function resolveV2Market(marketAddress, outcome) {
  if (outcome !== "YES" && outcome !== "NO") throw new Error("Select a valid YES or NO resolution outcome.");
  const signer = await getWalletSigner();
  const factory = new Contract(requireAddress(factoryAddress, "V2 Market Factory"), MarketFactoryV2ABI, signer);
  const market = new Contract(marketAddress, PredictionMarketV2ABI, getReadProvider());
  if (String(await market.factory()).toLowerCase() !== String(await factory.getAddress()).toLowerCase()) {
    throw new Error("Market is not registered to the configured V2 factory.");
  }
  await assertActiveWallet(await signer.getAddress());
  const choice = outcome === "YES" ? 1 : 2;
  const tx = await factory.resolveMarket(marketAddress, choice);
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error("V2 resolution transaction was not confirmed.");
  return receipt;
}
