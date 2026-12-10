import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import futuresRoutes from "../src/routes/futures.js";

test("Phase 4 futures catalog is read-only and fails closed until live adapters are verified", async t => {
  const app = express();
  app.use("/api/futures", futuresRoutes);
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));

  const address = server.address();
  const response = await fetch(`http://127.0.0.1:${address.port}/api/futures/catalog`);
  assert.equal(response.status, 200);

  const payload = await response.json();
  assert.equal(payload.status, "catalog_only");
  assert.equal(payload.message.title, "Predictions Temporarily Unavailable");
  assert.match(payload.message.message, /temporarily disabled/);
  assert.deepEqual(payload.markets.map(market => market.id), ["gold", "silver", "brent", "wti"]);
  assert.deepEqual(payload.markets.map(market => market.instrument), [
    "GC (COMEX Gold Futures root; active contract unverified)",
    "SI (COMEX Silver Futures root; active contract unverified)",
    "BRN (ICE Brent Futures logical root; active contract unverified)",
    "CL (NYMEX WTI Futures root; active contract unverified)"
  ]);

  for (const market of payload.markets) {
    assert.equal(market.available, false, market.id);
    assert.equal(market.tradable, false, market.id);
    assert.equal(market.reason, "live_provider_and_official_calendar_not_configured", market.id);
    assert.equal(Object.hasOwn(market, "price"), false, market.id);
  }
});
