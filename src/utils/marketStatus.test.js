import test from "node:test";
import assert from "node:assert/strict";
import { normalizeMarketStatus } from "./marketStatus.js";

test("normalizes the four statuses emitted by the PredictionMarket contract", () => {
  assert.equal(normalizeMarketStatus("Open"), "Open");
  assert.equal(normalizeMarketStatus("AwaitingResolution"), "Closed");
  assert.equal(normalizeMarketStatus("Resolved"), "Resolved");
  assert.equal(normalizeMarketStatus("Refund"), "Resolved");
});

test("normalizes known closed and resolved variants without opening them", () => {
  assert.equal(normalizeMarketStatus("Closed"), "Closed");
  assert.equal(normalizeMarketStatus("Expired"), "Closed");
  assert.equal(normalizeMarketStatus("Awaiting Resolution"), "Closed");
  assert.equal(normalizeMarketStatus("awaiting_resolution"), "Closed");
  assert.equal(normalizeMarketStatus("MarketResolved"), "Resolved");
});

test("fails closed for unknown, empty, and missing contract statuses", () => {
  assert.equal(normalizeMarketStatus("Paused"), "Unknown");
  assert.equal(normalizeMarketStatus(""), "Unknown");
  assert.equal(normalizeMarketStatus(null), "Unknown");
  assert.equal(normalizeMarketStatus(undefined), "Unknown");
});
