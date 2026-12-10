import test from "node:test";
import assert from "node:assert/strict";
import { keccak256, toUtf8Bytes } from "ethers";
import { createHardhatArtifactVerifier, createPinnedHardhatArtifactVerifier } from "../src/services/hardhatArtifactVerifier.js";

function fixture() {
  const sourceName = "contracts/PredictionMarket.sol";
  const contractName = "PredictionMarket";
  const sourceContent = "pragma solidity 0.8.20; contract PredictionMarket { uint256 immutable x; }";
  const settings = { optimizer: { enabled: true, runs: 200 } };
  const deployedBytecode = "0x60016000abcd";
  const immutableReferences = { "123": [{ start: 4, length: 2 }] };
  const artifact = {
    contractName,
    sourceName,
    deployedBytecode,
    deployedLinkReferences: {},
    linkReferences: {}
  };
  const buildInfo = {
    solcVersion: "0.8.20",
    input: { settings, sources: { [sourceName]: { content: sourceContent } } },
    output: {
      contracts: {
        [sourceName]: {
          [contractName]: {
            evm: {
              deployedBytecode: {
                object: deployedBytecode.slice(2),
                immutableReferences
              }
            }
          }
        }
      }
    }
  };
  return {
    artifact,
    buildInfo,
    expectedContractName: contractName,
    expectedSourceName: sourceName,
    expectedCompilerVersion: "0.8.20",
    expectedSourceContentHash: keccak256(toUtf8Bytes(sourceContent)),
    expectedSettingsHash: keccak256(toUtf8Bytes(JSON.stringify(settings))),
    expectedDeployedBytecodeHash: keccak256(deployedBytecode)
  };
}

test("verifies runtime bytecode while masking only compiler-declared immutable slots", async () => {
  const config = fixture();
  const verify = createHardhatArtifactVerifier({
    approvedArtifacts: { PREDICTION_MARKET: config }
  });
  assert.equal(await verify({
    contractKind: "PREDICTION_MARKET",
    bytecode: "0x60016000beef"
  }), true);
  assert.equal(await verify({
    contractKind: "PREDICTION_MARKET",
    bytecode: "0x60026000beef"
  }), false);
  assert.equal(await verify({
    contractKind: "UNKNOWN",
    bytecode: "0x60016000beef"
  }), false);
});

test("rejects artifact if deployed bytecode fingerprint was not pinned correctly", () => {
  const config = fixture();
  config.expectedDeployedBytecodeHash = `0x${"0".repeat(64)}`;
  assert.throws(() => createHardhatArtifactVerifier({
    approvedArtifacts: { PREDICTION_MARKET: config }
  }), /ARTIFACT_FINGERPRINT_MISMATCH/);
});

test("rejects artifact if compiler version, source content or settings differ", () => {
  const wrongCompiler = fixture();
  wrongCompiler.expectedCompilerVersion = "0.8.19";
  assert.throws(() => createHardhatArtifactVerifier({
    approvedArtifacts: { PREDICTION_MARKET: wrongCompiler }
  }), /COMPILER_VERSION_MISMATCH/);

  const wrongSource = fixture();
  wrongSource.expectedSourceContentHash = `0x${"0".repeat(64)}`;
  assert.throws(() => createHardhatArtifactVerifier({
    approvedArtifacts: { PREDICTION_MARKET: wrongSource }
  }), /SOURCE_CONTENT_FINGERPRINT_MISMATCH/);

  const wrongSettings = fixture();
  wrongSettings.expectedSettingsHash = `0x${"0".repeat(64)}`;
  assert.throws(() => createHardhatArtifactVerifier({
    approvedArtifacts: { PREDICTION_MARKET: wrongSettings }
  }), /COMPILER_SETTINGS_FINGERPRINT_MISMATCH/);
});

function pinnedFixture() {
  return {
    provenance: {
      sourceCommit: "a".repeat(40),
      artifactBundleSha256: "9".repeat(64),
      compilerVersion: "0.8.20",
      hardhatVersion: "2.30.0",
      buildInfoSha256: "b".repeat(64),
      packageLockSha256: "c".repeat(64),
      packageJsonSha256: "d".repeat(64),
      hardhatConfigSha256: "e".repeat(64)
    },
    approvedPins: {
      PREDICTION_MARKET: {
        contractName: "PredictionMarket",
        sourceName: "contract/PredictionMarket.sol",
        sourceSha256: "f".repeat(64),
        sourceContentKeccak256: `0x${"1".repeat(64)}`,
        compilerSettingsKeccak256: `0x${"2".repeat(64)}`,
        artifactSha256: "3".repeat(64),
        deployedBytecodeKeccak256: `0x${"4".repeat(64)}`,
        normalizedRuntimeKeccak256: keccak256("0x6000abcd"),
        runtimeByteLength: 4,
        immutableReferences: { "1": [{ start: 1, length: 1 }] },
        deployedLinkReferences: {}
      }
    }
  };
}

test("pinned verifier masks only reviewed immutable slots and checks all remaining runtime bytes", async () => {
  const config = pinnedFixture();
  const verify = createPinnedHardhatArtifactVerifier(config);
  assert.equal(await verify({ contractKind: "PREDICTION_MARKET", bytecode: "0x6001abcd" }), true);
  assert.equal(await verify({ contractKind: "PREDICTION_MARKET", bytecode: "0x6002abcd" }), true);
  assert.equal(await verify({ contractKind: "PREDICTION_MARKET", bytecode: "0x6101abcd" }), false);
  assert.equal(await verify({ contractKind: "PREDICTION_MARKET", bytecode: "0x6001ab" }), false);
  assert.equal(await verify({ contractKind: "UNKNOWN", bytecode: "0x6001abcd" }), false);
});

test("pinned verifier rejects malformed provenance, immutable ranges and linked libraries", () => {
  const badProvenance = pinnedFixture();
  badProvenance.provenance.sourceCommit = "bad";
  assert.throws(() => createPinnedHardhatArtifactVerifier(badProvenance), /provenance/);

  const badRange = pinnedFixture();
  badRange.approvedPins.PREDICTION_MARKET.immutableReferences = { "1": [{ start: 4, length: 1 }] };
  assert.throws(() => createPinnedHardhatArtifactVerifier(badRange), /outside deployed bytecode/);

  const linked = pinnedFixture();
  linked.approvedPins.PREDICTION_MARKET.deployedLinkReferences = { "SomeLibrary.sol": { SomeLibrary: [{ start: 0, length: 20 }] } };
  assert.throws(() => createPinnedHardhatArtifactVerifier(linked), /Linked libraries/);
});
