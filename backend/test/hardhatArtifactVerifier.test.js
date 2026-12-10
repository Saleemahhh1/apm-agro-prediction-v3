import test from "node:test";
import assert from "node:assert/strict";
import { keccak256, toUtf8Bytes } from "ethers";
import { createHardhatArtifactVerifier } from "../src/services/hardhatArtifactVerifier.js";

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
    immutableReferences,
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
