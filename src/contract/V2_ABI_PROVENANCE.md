# V2 ABI provenance

The frontend V2 ABI fragments in this directory were extracted from the reviewed Hardhat build artifact for the Solidity repository.

- Solidity repository: `Saleemahhh1/Apm-hardhat-contract`
- Solidity source commit: `2aa7e17aae48c35fb133a55e0253e89b46ea5e8c`
- Reviewed artifact: `apm-hardhat-reviewed-build-2aa7e17aae48c35fb133a55e0253e89b46ea5e8c`
- Artifact SHA-256: `37175a1ce8c77a4923bcdbfd7ebf7b05d6c9f3eb93bc22d90ff6a03c87fee3fc`
- Compiler: Solidity `0.8.20`
- Hardhat: `2.30.0`
- Optimizer: enabled, 200 runs
- EVM target: `paris`

The JSON files are intentionally limited to the exact reviewed ABI entries needed by the frontend. They are not hand-designed replacement interfaces. `src/utils/v2Abi.test.js` guards the V2 creation signature, position paging, per-position claims, on-chain constants and participant counters.

The V2 factory ABI intentionally has no creation-fee method or creation-fee event. New V2 market creation must not request APM approval. Existing V1 ABI files and contract routing remain separate.
