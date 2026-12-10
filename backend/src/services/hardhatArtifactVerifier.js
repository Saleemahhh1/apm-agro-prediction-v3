import { keccak256, toUtf8Bytes } from "ethers";

function bytesFromHex(value, field) {
  if (typeof value !== "string" || !/^0x(?:[0-9a-fA-F]{2})+$/.test(value)) {
    throw new TypeError(`${field} must be non-empty, even-length hex bytecode.`);
  }
  return value.slice(2).toLowerCase();
}

function hasReferences(value) {
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some(entries =>
    Array.isArray(entries) ? entries.length > 0 :
      entries && typeof entries === "object" ? hasReferences(entries) : Boolean(entries)
  );
}

function maskImmutableReferences(bytecode, references) {
  const chars = bytecode.split("");
  const ranges = [];
  for (const entries of Object.values(references || {})) {
    if (!Array.isArray(entries)) throw new TypeError("Artifact immutableReferences are malformed.");
    for (const entry of entries) {
      if (!Number.isSafeInteger(entry.start) || !Number.isSafeInteger(entry.length) ||
          entry.start < 0 || entry.length <= 0 ||
          (entry.start + entry.length) * 2 > chars.length) {
        throw new TypeError("Artifact immutable reference is outside deployed bytecode.");
      }
      ranges.push([entry.start * 2, (entry.start + entry.length) * 2]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let index = 1; index < ranges.length; index += 1) {
    if (ranges[index][0] < ranges[index - 1][1]) {
      throw new TypeError("Artifact immutable references overlap.");
    }
  }
  for (const [start, end] of ranges) {
    for (let index = start; index < end; index += 1) chars[index] = "0";
  }
  return chars.join("");
}

/**
 * Builds a strict Hardhat runtime-bytecode verifier.
 * Artifacts must be pinned by keccak256(deployedBytecode) after review against
 * the exact Solidity source commit and compiler/build settings.
 */
export function createHardhatArtifactVerifier({ approvedArtifacts } = {}) {
  if (!approvedArtifacts || typeof approvedArtifacts !== "object") {
    throw new TypeError("Reviewed Hardhat artifacts are required.");
  }
  const prepared = new Map();

  for (const [kind, config] of Object.entries(approvedArtifacts)) {
    const artifact = config?.artifact;
    const buildInfo = config?.buildInfo;
    if (!artifact || typeof artifact !== "object" ||
        typeof artifact.contractName !== "string" ||
        typeof artifact.sourceName !== "string" ||
        artifact.contractName !== config.expectedContractName ||
        artifact.sourceName !== config.expectedSourceName) {
      throw new TypeError(`Reviewed artifact metadata is missing or mismatched for ${kind}.`);
    }
    if (!buildInfo?.input?.sources?.[artifact.sourceName]?.content ||
        !buildInfo?.output?.contracts?.[artifact.sourceName]?.[artifact.contractName]?.evm?.deployedBytecode) {
      throw new TypeError(`Compiler build-info provenance is missing for ${kind}.`);
    }
    if (buildInfo.solcVersion !== config.expectedCompilerVersion) {
      throw new Error(`COMPILER_VERSION_MISMATCH:${kind}`);
    }
    const sourceHash = keccak256(toUtf8Bytes(buildInfo.input.sources[artifact.sourceName].content));
    if (sourceHash.toLowerCase() !== String(config.expectedSourceContentHash || "").toLowerCase()) {
      throw new Error(`SOURCE_CONTENT_FINGERPRINT_MISMATCH:${kind}`);
    }
    const settingsHash = keccak256(toUtf8Bytes(JSON.stringify(buildInfo.input.settings || {})));
    if (settingsHash.toLowerCase() !== String(config.expectedSettingsHash || "").toLowerCase()) {
      throw new Error(`COMPILER_SETTINGS_FINGERPRINT_MISMATCH:${kind}`);
    }
    const compiled = buildInfo.output.contracts[artifact.sourceName][artifact.contractName].evm.deployedBytecode;
    if (compiled.object.replace(/^0x/, "").toLowerCase() !== artifact.deployedBytecode.replace(/^0x/, "").toLowerCase()) {
      throw new Error(`ARTIFACT_BUILD_INFO_MISMATCH:${kind}`);
    }
    // Hardhat v2 artifacts do not expose immutableReferences at the artifact
    // root. Solidity emits them in build-info output for the exact source.
    const immutableReferences = compiled.immutableReferences || {};
    if (!immutableReferences || typeof immutableReferences !== "object" || Array.isArray(immutableReferences)) {
      throw new TypeError(`Compiler immutable references are malformed for ${kind}.`);
    }
    if (hasReferences(artifact.deployedLinkReferences) || hasReferences(artifact.linkReferences)) {
      throw new TypeError(`Linked libraries are not supported for ${kind}; provide a reviewed linker-aware verifier.`);
    }
    const template = bytesFromHex(artifact.deployedBytecode, `${kind}.deployedBytecode`);
    const pinnedHash = config.expectedDeployedBytecodeHash;
    if (typeof pinnedHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(pinnedHash) ||
        keccak256(artifact.deployedBytecode).toLowerCase() !== pinnedHash.toLowerCase()) {
      throw new Error(`ARTIFACT_FINGERPRINT_MISMATCH:${kind}`);
    }
    const normalizedTemplate = maskImmutableReferences(template, immutableReferences);
    prepared.set(kind, { normalizedTemplate, immutableReferences });
  }

  return async ({ contractKind, bytecode }) => {
    const expected = prepared.get(contractKind);
    if (!expected) return false;
    let actual;
    try {
      actual = bytesFromHex(bytecode, "deployed bytecode");
      actual = maskImmutableReferences(actual, expected.immutableReferences);
    } catch {
      return false;
    }
    return actual.length === expected.normalizedTemplate.length &&
      actual === expected.normalizedTemplate;
  };
}
