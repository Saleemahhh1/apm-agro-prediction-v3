import mongoose from "mongoose";
import FuturesMarketRegistry from "../models/FuturesMarketRegistry.js";
import FuturesMarketEvidence from "../models/FuturesMarketEvidence.js";

/**
 * MongoDB replica-set transaction adapter for immutable futures registration.
 * The registry and initial evidence records are committed atomically.
 * No update/delete method is intentionally exposed.
 */
export function createFuturesMarketRegistryRepository({
  connection = mongoose.connection,
  RegistryModel = FuturesMarketRegistry,
  EvidenceModel = FuturesMarketEvidence
} = {}) {
  return {
    async findByIdentity({ chainId, factoryAddress, marketAddress } = {}) {
      return RegistryModel.findOne({ chainId, factoryAddress, marketAddress }).lean();
    },

    async createWithEvidence(registryInput, evidenceInputs) {
      if (!Array.isArray(evidenceInputs) || evidenceInputs.length < 2) {
        throw new TypeError("At least contract-master and exchange-calendar evidence are required.");
      }
      const session = await connection.startSession();
      let created;
      try {
        await session.withTransaction(async () => {
          const [registry] = await RegistryModel.create([registryInput], { session });
          const evidence = evidenceInputs.map(item => ({
            ...item,
            registryId: registry._id
          }));
          await EvidenceModel.create(evidence, { session, ordered: true });
          created = registry.toObject();
        });
      } finally {
        await session.endSession();
      }
      return created;
    }
  };
}
