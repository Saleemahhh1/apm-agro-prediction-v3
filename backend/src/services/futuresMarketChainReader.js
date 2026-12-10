import { Contract, Interface, getAddress, keccak256 } from "ethers";
import { REVIEWED_HARDHAT_ARTIFACT_PINS, REVIEWED_SOLIDITY_PROVENANCE } from "../config/reviewedHardhatArtifactPins.js";
import { createPinnedHardhatArtifactVerifier } from "./hardhatArtifactVerifier.js";

const FACTORY_ABI = [
  "function isMarket(address) view returns (bool)",
  "function token() view returns (address)"
];
const MARKET_ABI = [
  "function factory() view returns (address)",
  "function owner() view returns (address)",
  "function token() view returns (address)",
  "function treasury() view returns (address)",
  "function deadline() view returns (uint256)",
  "function feeBps() view returns (uint256)",
  "function resolved() view returns (bool)"
];
const FACTORY_EVENTS = new Interface([
  "event MarketCreated(address indexed marketAddress,string question,address indexed creator,uint256 deadline,uint256 feeBps)"
]);

/**
 * Read-only ethers adapter. Requires a provider only; never accepts a signer
 * and never constructs or broadcasts a transaction.
 */
export function createFuturesMarketChainReader({
  provider,
  minimumConfirmations = 12,
  verifyContractCode
} = {}) {
  if (!provider || typeof provider.getNetwork !== "function" ||
      typeof provider.getCode !== "function" ||
      typeof provider.getTransactionReceipt !== "function") {
    throw new TypeError("A read-only ethers provider is required.");
  }
  if (typeof verifyContractCode !== "function") {
    throw new TypeError("An immutable-aware deployed-bytecode verifier is required.");
  }
  if (!Number.isSafeInteger(minimumConfirmations) || minimumConfirmations < 1) {
    throw new TypeError("minimumConfirmations must be a positive safe integer.");
  }

  return {
    async readMarketIdentity({ chainId, factoryAddress, marketAddress, creationTransactionHash }) {
      const normalizedFactory = getAddress(factoryAddress);
      const normalizedMarket = getAddress(marketAddress);
      const network = await provider.getNetwork();
      if (BigInt(network.chainId) !== BigInt(chainId) || !Number.isSafeInteger(Number(network.chainId))) {
        throw new Error("CHAIN_ID_MISMATCH");
      }

      const [factoryCode, marketCode] = await Promise.all([
        provider.getCode(normalizedFactory),
        provider.getCode(normalizedMarket)
      ]);
      if (factoryCode === "0x" || marketCode === "0x") {
        throw new Error("CONTRACT_CODE_MISSING");
      }
      const [factoryCodeValid, marketCodeValid] = await Promise.all([
        verifyContractCode({ contractKind: "MARKET_FACTORY", address: normalizedFactory, bytecode: factoryCode }),
        verifyContractCode({ contractKind: "PREDICTION_MARKET", address: normalizedMarket, bytecode: marketCode })
      ]);
      if (factoryCodeValid !== true || marketCodeValid !== true) {
        throw new Error("DEPLOYED_BYTECODE_UNVERIFIED");
      }

      const factory = new Contract(normalizedFactory, FACTORY_ABI, provider);
      const market = new Contract(normalizedMarket, MARKET_ABI, provider);
      const [isRegistered, factoryToken, marketFactory, creator, marketToken, marketTreasury, deadline, feeBps, resolved] =
        await Promise.all([
          factory.isMarket(normalizedMarket),
          factory.token(),
          market.factory(),
          market.owner(),
          market.token(),
          market.treasury(),
          market.deadline(),
          market.feeBps(),
          market.resolved()
        ]);

      const receipt = await provider.getTransactionReceipt(creationTransactionHash);
      if (!receipt || receipt.status !== 1 || receipt.to?.toLowerCase() !== normalizedFactory.toLowerCase() ||
          receipt.hash?.toLowerCase() !== creationTransactionHash.toLowerCase()) {
        throw new Error("CREATION_RECEIPT_INVALID");
      }
      const currentBlock = await provider.getBlockNumber();
      if (currentBlock - receipt.blockNumber + 1 < minimumConfirmations) {
        throw new Error("CREATION_RECEIPT_NOT_FINAL");
      }
      const canonicalBlock = await provider.getBlock(receipt.blockNumber);
      if (!canonicalBlock || canonicalBlock.hash?.toLowerCase() !== receipt.blockHash?.toLowerCase()) {
        throw new Error("CREATION_RECEIPT_REORGED");
      }

      const matchingEvents = [];
      for (const log of receipt.logs || []) {
        if (log.address?.toLowerCase() !== normalizedFactory.toLowerCase()) continue;
        try {
          const parsed = FACTORY_EVENTS.parseLog(log);
          if (parsed?.name === "MarketCreated" &&
              getAddress(parsed.args.marketAddress) === normalizedMarket) {
            matchingEvents.push(parsed);
          }
        } catch {
          // Ignore unrelated factory logs; exactly one matching creation event is required.
        }
      }
      if (matchingEvents.length !== 1) throw new Error("MARKET_CREATED_EVENT_MISSING_OR_AMBIGUOUS");
      const event = matchingEvents[0];
      const eventCreator = getAddress(event.args.creator);
      if (eventCreator !== getAddress(creator)) {
        throw new Error("CREATOR_RECEIPT_MISMATCH");
      }
      if (BigInt(event.args.deadline) !== BigInt(deadline) ||
          BigInt(event.args.feeBps) !== BigInt(feeBps)) {
        throw new Error("CREATION_EVENT_CONFIGURATION_MISMATCH");
      }

      if (getAddress(factoryToken) !== getAddress(marketToken)) throw new Error("FACTORY_MARKET_TOKEN_MISMATCH");
      if (BigInt(deadline) > BigInt(Number.MAX_SAFE_INTEGER) || BigInt(feeBps) > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error("ONCHAIN_INTEGER_OUT_OF_RANGE");
      }

      return {
        chainId: Number(network.chainId),
        factoryAddress: getAddress(normalizedFactory).toLowerCase(),
        marketAddress: getAddress(normalizedMarket).toLowerCase(),
        isRegistered: isRegistered === true,
        marketFactory: getAddress(marketFactory).toLowerCase(),
        creatorAddress: getAddress(creator).toLowerCase(),
        tokenAddress: getAddress(marketToken).toLowerCase(),
        treasuryAddress: getAddress(marketTreasury).toLowerCase(),
        factoryTokenAddress: getAddress(factoryToken).toLowerCase(),
        deadline: Number(deadline),
        feeBps: Number(feeBps),
        resolved: resolved === true,
        creationTransactionHash: receipt.hash.toLowerCase(),
        creationBlockNumber: receipt.blockNumber,
        creationBlockHash: receipt.blockHash.toLowerCase(),
        factoryRuntimeCodeHash: keccak256(factoryCode).toLowerCase(),
        marketRuntimeCodeHash: keccak256(marketCode).toLowerCase(),
        confirmations: currentBlock - receipt.blockNumber + 1
      };
    }
  };
}

/**
 * Production-safe constructor for the currently reviewed Solidity build.
 * Callers cannot accidentally inject a permissive verifier or choose a
 * different artifact pin set through this helper.
 */
export function createReviewedFuturesMarketChainReader({
  provider,
  minimumConfirmations = 12
} = {}) {
  const verifyContractCode = createPinnedHardhatArtifactVerifier({
    approvedPins: REVIEWED_HARDHAT_ARTIFACT_PINS,
    provenance: REVIEWED_SOLIDITY_PROVENANCE
  });
  return createFuturesMarketChainReader({
    provider,
    minimumConfirmations,
    verifyContractCode
  });
}
