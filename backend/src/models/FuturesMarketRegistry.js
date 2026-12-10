import mongoose from "mongoose";

const futuresMarketRegistrySchema = new mongoose.Schema({
  chainId: { type: Number, required: true, immutable: true, min: 1 },
  factoryAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  marketAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  product: { type: String, enum: ["GOLD", "SILVER", "BRENT", "WTI"], required: true, immutable: true },
  exchange: { type: String, enum: ["COMEX", "ICE_FUTURES_EUROPE", "NYMEX"], required: true, immutable: true },
  exchangeTimezone: { type: String, required: true, immutable: true },
  provider: { type: String, required: true, immutable: true },
  providerContractId: { type: String, required: true, immutable: true, maxlength: 120 },
  contractMonth: { type: String, required: true, immutable: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  targetTradeDate: { type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  officialLastTradeDate: { type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  settlementMethod: { type: String, enum: ["OFFICIAL_DAILY_SETTLEMENT"], required: true, immutable: true },
  settlementCurrency: { type: String, required: true, immutable: true, match: /^[A-Z]{3}$/ },
  settlementUnit: { type: String, required: true, immutable: true, maxlength: 40 },
  bettingCutoffAt: { type: Date, required: true, immutable: true },
  onchainDeadline: { type: Number, required: true, immutable: true, min: 1 },
  creatorAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  tokenAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  treasuryAddress: { type: String, required: true, lowercase: true, trim: true, immutable: true },
  feeBps: { type: Number, required: true, immutable: true, min: 0, max: 1000 },
  creationTransactionHash: { type: String, required: true, lowercase: true, immutable: true, match: /^0x[a-f0-9]{64}$/ },
  creationBlockNumber: { type: Number, required: true, immutable: true, min: 0 },
  creationBlockHash: { type: String, required: true, lowercase: true, immutable: true, match: /^0x[a-f0-9]{64}$/ },
  factoryRuntimeCodeHash: { type: String, required: true, lowercase: true, immutable: true, match: /^0x[a-f0-9]{64}$/ },
  marketRuntimeCodeHash: { type: String, required: true, lowercase: true, immutable: true, match: /^0x[a-f0-9]{64}$/ },
  sourceEvidenceHash: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
  sourceEvidenceUrl: { type: String, required: true, immutable: true },
  sourceRetrievedAt: { type: Date, required: true, immutable: true },
  calendarEvidenceHash: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
  calendarEvidenceUrl: { type: String, required: true, immutable: true },
  calendarRetrievedAt: { type: Date, required: true, immutable: true },
  calendarVersion: { type: String, required: true, immutable: true, maxlength: 64 },
  contractMasterVersion: { type: String, required: true, immutable: true, maxlength: 64 },
  policyVersion: { type: String, required: true, immutable: true, maxlength: 64 },
  mappingVersion: { type: String, required: true, immutable: true, maxlength: 64 },
  status: { type: String, enum: ["REGISTERED_DORMANT"], default: "REGISTERED_DORMANT", immutable: true }
}, { timestamps: true, strict: "throw", versionKey: false });

futuresMarketRegistrySchema.index(
  { chainId: 1, factoryAddress: 1, marketAddress: 1 },
  { unique: true, name: "uniq_futures_market_chain_factory_market" }
);

export default mongoose.models.FuturesMarketRegistry ||
  mongoose.model("FuturesMarketRegistry", futuresMarketRegistrySchema);
