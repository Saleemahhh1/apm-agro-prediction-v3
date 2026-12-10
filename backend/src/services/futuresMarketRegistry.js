import { getAddress } from "ethers";

const PRODUCTS = Object.freeze({
  GOLD: { exchange: "COMEX", timezone: "America/Chicago" },
  SILVER: { exchange: "COMEX", timezone: "America/Chicago" },
  BRENT: { exchange: "ICE_FUTURES_EUROPE", timezone: "Europe/London" },
  WTI: { exchange: "NYMEX", timezone: "America/Chicago" }
});
const HASH = /^[a-f0-9]{64}$/;
const TX_HASH = /^0x[a-fA-F0-9]{64}$/;
const VERSION = /^[a-zA-Z0-9._-]{1,64}$/;

const FROZEN_FIELDS = [
  "chainId", "factoryAddress", "marketAddress", "product", "exchange",
  "exchangeTimezone", "provider", "providerContractId", "contractMonth",
  "targetTradeDate", "officialLastTradeDate", "settlementMethod",
  "settlementCurrency", "settlementUnit", "bettingCutoffAt", "onchainDeadline",
  "creatorAddress", "tokenAddress", "treasuryAddress", "feeBps", "creationTransactionHash", "creationBlockNumber",
  "creationBlockHash", "factoryRuntimeCodeHash", "marketRuntimeCodeHash", "status",
  "sourceEvidenceHash", "sourceEvidenceUrl", "sourceRetrievedAt",
  "calendarEvidenceHash", "calendarEvidenceUrl", "calendarRetrievedAt",
  "calendarVersion", "contractMasterVersion", "policyVersion", "mappingVersion"
];
function sameFrozenIdentity(existing, record) {
  return FROZEN_FIELDS.every(field => {
    const left = existing?.[field];
    const right = record[field];
    if (left instanceof Date || right instanceof Date) {
      return new Date(left).getTime() === new Date(right).getTime();
    }
    return left === right;
  });
}

function address(value, field) {
  try { return getAddress(value).toLowerCase(); }
  catch { throw new TypeError(`${field} must be a valid EVM address.`); }
}
function validDateOnly(value, field) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError(`${field} must be YYYY-MM-DD.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`${field} is not a real calendar date.`);
  }
}
function validHttpsUrl(value, field) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new TypeError(`${field} must be a valid HTTPS URL.`); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new TypeError(`${field} must be a credential-free HTTPS URL.`);
  }
  return parsed;
}
function officialHost(url, authority) {
  const host = url.hostname.toLowerCase();
  if (authority === "CME") return host === "cmegroup.com" || host.endsWith(".cmegroup.com");
  if (authority === "ICE") return host === "ice.com" || host.endsWith(".ice.com");
  return false;
}

export function validateFuturesRegistryInput(input = {}) {
  if (!Number.isSafeInteger(input.chainId) || input.chainId <= 0) {
    throw new TypeError("chainId must be a positive safe integer.");
  }
  const product = PRODUCTS[input.product];
  if (!product) throw new TypeError("Unsupported futures product.");
  if (input.exchange !== product.exchange || input.exchangeTimezone !== product.timezone) {
    throw new TypeError("Product exchange or timezone mismatch.");
  }
  if (typeof input.provider !== "string" || !/^[A-Z0-9_-]{2,40}$/.test(input.provider)) {
    throw new TypeError("provider is invalid.");
  }
  if (typeof input.providerContractId !== "string" || !/^[A-Za-z0-9._-]{3,120}$/.test(input.providerContractId)) {
    throw new TypeError("Exact provider contract ID is required.");
  }
  if (typeof input.contractMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.contractMonth)) {
    throw new TypeError("contractMonth must be YYYY-MM.");
  }
  validDateOnly(input.targetTradeDate, "targetTradeDate");
  validDateOnly(input.officialLastTradeDate, "officialLastTradeDate");
  if (input.officialLastTradeDate <= input.targetTradeDate) {
    throw new TypeError("Contract last-trade date must be after the target trade date.");
  }
  if (input.settlementMethod !== "OFFICIAL_DAILY_SETTLEMENT") {
    throw new TypeError("Only official daily settlement is permitted.");
  }
  if (typeof input.settlementCurrency !== "string" || !/^[A-Z]{3}$/.test(input.settlementCurrency)) {
    throw new TypeError("settlementCurrency must be an ISO-style currency code.");
  }
  if (typeof input.settlementUnit !== "string" || !/^[A-Za-z0-9 ./-]{1,40}$/.test(input.settlementUnit)) {
    throw new TypeError("settlementUnit is required.");
  }
  const cutoff = new Date(input.bettingCutoffAt);
  if (!Number.isFinite(cutoff.getTime())) throw new TypeError("bettingCutoffAt must be a valid timestamp.");
  if (!Number.isSafeInteger(input.onchainDeadline) || input.onchainDeadline <= 0) {
    throw new TypeError("onchainDeadline must be a positive Unix timestamp in seconds.");
  }
  if (cutoff.getTime() <= Date.now()) throw new TypeError("bettingCutoffAt must be in the future for a new futures registration.");
  if (cutoff.getTime() % 1000 !== 0 || cutoff.getTime() / 1000 !== input.onchainDeadline) {
    throw new TypeError("Immutable on-chain deadline must exactly equal the verified betting cutoff.");
  }
  if (!HASH.test(input.sourceEvidenceHash || "")) throw new TypeError("sourceEvidenceHash must be SHA-256 hex.");
  const sourceUrl = validHttpsUrl(input.sourceEvidenceUrl, "sourceEvidenceUrl");
  const authority = input.exchange === "ICE_FUTURES_EUROPE" ? "ICE" : "CME";
  if (!officialHost(sourceUrl, authority)) throw new TypeError("Evidence URL host does not match the exchange authority.");
  const retrievedAt = new Date(input.sourceRetrievedAt);
  if (!Number.isFinite(retrievedAt.getTime()) || retrievedAt.getTime() > Date.now() + 5000) {
    throw new TypeError("sourceRetrievedAt must be a valid non-future timestamp.");
  }
  if (!HASH.test(input.calendarEvidenceHash || "")) throw new TypeError("calendarEvidenceHash must be SHA-256 hex.");
  const calendarUrl = validHttpsUrl(input.calendarEvidenceUrl, "calendarEvidenceUrl");
  if (!officialHost(calendarUrl, authority)) throw new TypeError("Calendar evidence URL host does not match the exchange authority.");
  const calendarRetrievedAt = new Date(input.calendarRetrievedAt);
  if (!Number.isFinite(calendarRetrievedAt.getTime()) || calendarRetrievedAt.getTime() > Date.now() + 5000) {
    throw new TypeError("calendarRetrievedAt must be a valid non-future timestamp.");
  }
  for (const field of ["calendarVersion", "contractMasterVersion", "policyVersion", "mappingVersion"]) {
    if (!VERSION.test(input[field] || "")) throw new TypeError(`${field} is invalid.`);
  }
  if (!TX_HASH.test(input.creationTransactionHash || "")) throw new TypeError("creationTransactionHash is invalid.");
  if (!Number.isSafeInteger(input.feeBps) || input.feeBps < 0 || input.feeBps > 1000) {
    throw new TypeError("feeBps must be between 0 and 1000.");
  }
  return {
    chainId: input.chainId,
    factoryAddress: address(input.factoryAddress, "factoryAddress"),
    marketAddress: address(input.marketAddress, "marketAddress"),
    product: input.product,
    exchange: input.exchange,
    exchangeTimezone: input.exchangeTimezone,
    provider: input.provider,
    providerContractId: input.providerContractId,
    contractMonth: input.contractMonth,
    targetTradeDate: input.targetTradeDate,
    officialLastTradeDate: input.officialLastTradeDate,
    settlementMethod: input.settlementMethod,
    settlementCurrency: input.settlementCurrency,
    settlementUnit: input.settlementUnit,
    bettingCutoffAt: cutoff,
    onchainDeadline: input.onchainDeadline,
    creatorAddress: address(input.creatorAddress, "creatorAddress"),
    tokenAddress: address(input.tokenAddress, "tokenAddress"),
    treasuryAddress: address(input.treasuryAddress, "treasuryAddress"),
    feeBps: input.feeBps,
    creationTransactionHash: input.creationTransactionHash.toLowerCase(),
    sourceEvidenceHash: input.sourceEvidenceHash,
    sourceEvidenceUrl: input.sourceEvidenceUrl,
    sourceRetrievedAt: retrievedAt,
    calendarEvidenceHash: input.calendarEvidenceHash,
    calendarEvidenceUrl: input.calendarEvidenceUrl,
    calendarRetrievedAt,
    calendarVersion: input.calendarVersion,
    contractMasterVersion: input.contractMasterVersion,
    policyVersion: input.policyVersion,
    mappingVersion: input.mappingVersion
  };
}

/**
 * Dormant, read-only compatibility gate for an already-created generic APM
 * market. chainReader must only perform eth_call/getCode/receipt reads.
 * No transaction signer or send capability is accepted by this interface.
 */
export async function registerExistingFuturesMarket({
  input,
  chainReader,
  registryRepository,
  expectedChainId,
  expectedFactoryAddress,
  expectedTokenAddress
} = {}) {
  if (!chainReader || typeof chainReader.readMarketIdentity !== "function") {
    throw new TypeError("A read-only chainReader is required.");
  }
  if (!registryRepository || typeof registryRepository.findByIdentity !== "function" ||
      typeof registryRepository.createWithEvidence !== "function") {
    throw new TypeError("A registry repository is required.");
  }
  if (!Number.isSafeInteger(expectedChainId) || expectedChainId <= 0) {
    throw new TypeError("expectedChainId must be a positive safe integer.");
  }
  const record = validateFuturesRegistryInput(input);
  if (!Number.isSafeInteger(record.chainId) || record.chainId !== expectedChainId) {
    throw new Error("CHAIN_ID_MISMATCH");
  }
  if (record.factoryAddress !== address(expectedFactoryAddress, "expectedFactoryAddress")) {
    throw new Error("FACTORY_CONFIGURATION_MISMATCH");
  }
  if (record.tokenAddress !== address(expectedTokenAddress, "expectedTokenAddress")) {
    throw new Error("TOKEN_CONFIGURATION_MISMATCH");
  }

  const identity = await chainReader.readMarketIdentity({
    chainId: record.chainId,
    factoryAddress: record.factoryAddress,
    marketAddress: record.marketAddress,
    creationTransactionHash: record.creationTransactionHash
  });
  if (!identity || identity.chainId !== expectedChainId) throw new Error("CHAIN_ID_MISMATCH");
  if (address(identity.factoryAddress, "onchain.factoryAddress") !== record.factoryAddress) throw new Error("FACTORY_MISMATCH");
  if (address(identity.marketAddress, "onchain.marketAddress") !== record.marketAddress) throw new Error("MARKET_MISMATCH");
  if (identity.isRegistered !== true) throw new Error("MARKET_NOT_REGISTERED");
  if (address(identity.marketFactory, "onchain.marketFactory") !== record.factoryAddress) throw new Error("MARKET_FACTORY_MISMATCH");
  if (address(identity.creatorAddress, "onchain.creatorAddress") !== record.creatorAddress) throw new Error("CREATOR_MISMATCH");
  if (address(identity.tokenAddress, "onchain.tokenAddress") !== record.tokenAddress ||
      address(identity.factoryTokenAddress, "onchain.factoryTokenAddress") !== record.tokenAddress) {
    throw new Error("TOKEN_MISMATCH");
  }
  if (address(identity.treasuryAddress, "onchain.treasuryAddress") !== record.treasuryAddress) {
    throw new Error("TREASURY_MISMATCH");
  }
  if (identity.deadline !== record.onchainDeadline) throw new Error("DEADLINE_MISMATCH");
  if (identity.feeBps !== record.feeBps) throw new Error("FEE_MISMATCH");
  if (identity.resolved !== false) throw new Error("MARKET_NOT_UNRESOLVED");
  if (typeof identity.creationTransactionHash !== "string" ||
      identity.creationTransactionHash.toLowerCase() !== record.creationTransactionHash) {
    throw new Error("CREATION_TRANSACTION_MISMATCH");
  }

  if (!Number.isSafeInteger(identity.creationBlockNumber) || identity.creationBlockNumber < 0) {
    throw new Error("CREATION_BLOCK_NUMBER_INVALID");
  }
  for (const [field, value] of [
    ["creationBlockHash", identity.creationBlockHash],
    ["factoryRuntimeCodeHash", identity.factoryRuntimeCodeHash],
    ["marketRuntimeCodeHash", identity.marketRuntimeCodeHash]
  ]) {
    if (typeof value !== "string" || !/^0x[a-fA-F0-9]{64}$/.test(value)) {
      throw new Error(`${field.toUpperCase()}_INVALID`);
    }
  }
  const boundRecord = {
    ...record,
    creationBlockNumber: identity.creationBlockNumber,
    creationBlockHash: identity.creationBlockHash.toLowerCase(),
    factoryRuntimeCodeHash: identity.factoryRuntimeCodeHash.toLowerCase(),
    marketRuntimeCodeHash: identity.marketRuntimeCodeHash.toLowerCase(),
    status: "REGISTERED_DORMANT"
  };

  const existing = await registryRepository.findByIdentity({
    chainId: boundRecord.chainId,
    factoryAddress: boundRecord.factoryAddress,
    marketAddress: boundRecord.marketAddress
  });
  if (existing) {
    if (!sameFrozenIdentity(existing, boundRecord)) throw new Error("REGISTRY_IDENTITY_CONFLICT");
    return { created: false, status: "REGISTERED_DORMANT", registry: existing };
  }

  const initialEvidence = [{
    evidenceType: "CONTRACT_MASTER",
    sourceAuthority: record.exchange === "ICE_FUTURES_EUROPE" ? "ICE" : "CME",
    sourceUrl: record.sourceEvidenceUrl,
    evidenceHash: record.sourceEvidenceHash,
    retrievedAt: record.sourceRetrievedAt,
    version: record.mappingVersion,
    note: "Exact listed-contract mapping evidence digest; retained source payload must be held in controlled evidence storage."
  }, {
    evidenceType: "EXCHANGE_CALENDAR",
    sourceAuthority: record.exchange === "ICE_FUTURES_EUROPE" ? "ICE" : "CME",
    sourceUrl: record.calendarEvidenceUrl,
    evidenceHash: record.calendarEvidenceHash,
    retrievedAt: record.calendarRetrievedAt,
    version: record.calendarVersion,
    note: "Exchange calendar and session/break evidence digest; retained source payload must be held in controlled evidence storage."
  }];
  try {
    // The repository contract requires one MongoDB transaction for registry
    // creation plus its first immutable evidence record.
    const registry = await registryRepository.createWithEvidence(
      boundRecord,
      initialEvidence
    );
    return { created: true, status: "REGISTERED_DORMANT", registry };
  } catch (error) {
    // Concurrent duplicate registrations must converge on the same frozen
    // identity; they must never overwrite an existing mapping.
    if (error?.code !== 11000) throw error;
    const raced = await registryRepository.findByIdentity({
      chainId: boundRecord.chainId,
      factoryAddress: boundRecord.factoryAddress,
      marketAddress: boundRecord.marketAddress
    });
    if (!raced) throw error;
    if (!sameFrozenIdentity(raced, boundRecord)) throw new Error("REGISTRY_IDENTITY_CONFLICT");
    return { created: false, status: "REGISTERED_DORMANT", registry: raced };
  }
}
