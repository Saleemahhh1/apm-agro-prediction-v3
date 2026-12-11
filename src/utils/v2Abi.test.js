import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const factoryAbi = JSON.parse(readFileSync(new URL("../contract/MarketFactoryV2.json", import.meta.url), "utf8"));
const marketAbi = JSON.parse(readFileSync(new URL("../contract/PredictionMarketV2.json", import.meta.url), "utf8"));

const findFunction = (abi, name) => abi.find(item => item.type === "function" && item.name === name);

test("reviewed V2 factory ABI creates markets with question and deadline only", () => {
  assert.deepEqual(findFunction(factoryAbi, "createMarket").inputs.map(input => input.type), ["string", "uint256"]);
  assert.equal(findFunction(factoryAbi, "token").stateMutability, "view");
  assert.equal(findFunction(factoryAbi, "marketDeployer").stateMutability, "view");
  assert.equal(findFunction(factoryAbi, "isMarket").stateMutability, "view");
  assert.equal(findFunction(factoryAbi, "CREATION_FEE"), undefined);
  assert.equal(factoryAbi.some(item => item.name === "CreationFeeCollected"), false);
});

test("reviewed V2 market ABI exposes immutable position, paging and fixed-fee claim interfaces", () => {
  assert.deepEqual(findFunction(marketAbi, "placeBet").inputs.map(input => input.type), ["uint256", "uint256"]);
  assert.deepEqual(findFunction(marketAbi, "claimPosition").inputs.map(input => input.type), ["uint256"]);
  assert.deepEqual(findFunction(marketAbi, "getUserPositionIdsPage").inputs.map(input => input.type), ["address", "uint256", "uint256"]);
  assert.deepEqual(findFunction(marketAbi, "positions").outputs.map(output => output.type), ["address", "uint8", "uint256", "bool"]);
  assert.equal(findFunction(marketAbi, "MIN_POSITION").stateMutability, "view");
  assert.equal(findFunction(marketAbi, "CLAIM_FEE").stateMutability, "view");
  assert.equal(findFunction(marketAbi, "participantCount").stateMutability, "view");
  assert.equal(findFunction(marketAbi, "yesParticipantCount").stateMutability, "view");
  assert.equal(findFunction(marketAbi, "noParticipantCount").stateMutability, "view");
  assert.equal(findFunction(marketAbi, "claim"), undefined);
});

test("reviewed V2 factory ABI exposes the MarketCreated event used for receipt verification", () => {
  const createdEvent = factoryAbi.find(item => item.type === "event" && item.name === "MarketCreated");
  assert.ok(createdEvent, "V2 factory ABI must expose MarketCreated");
  assert.deepEqual(createdEvent.inputs.map(input => [input.name, input.type, input.indexed]), [
    ["marketAddress", "address", true],
    ["question", "string", false],
    ["creator", "address", true],
    ["deadline", "uint256", false],
  ]);
});
