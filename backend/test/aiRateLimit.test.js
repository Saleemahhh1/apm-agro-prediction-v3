import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import {
  AI_RATE_LIMIT_MAX_REQUESTS,
  AI_RATE_LIMIT_WINDOW_MS,
  createAiRateLimiter
} from "../src/middleware/aiRateLimit.js";

async function withServer(middleware, run) {
  const app = express();
  app.use("/api/ai", middleware);
  app.get("/api/ai/status", (_req, res) => res.json({ available: false }));
  const server = app.listen(0);
  await once(server, "listening");
  try {
    const address = server.address();
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

test("AI rate limiter retains the configured 12 requests per 10 minutes", () => {
  assert.equal(AI_RATE_LIMIT_MAX_REQUESTS, 12);
  assert.equal(AI_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000);
});

test("AI rate limiter allows requests up to the limit and rejects the next request", async () => {
  await withServer(createAiRateLimiter({ limit: 2, windowMs: 60_000 }), async baseUrl => {
    const first = await fetch(`${baseUrl}/api/ai/status`);
    const second = await fetch(`${baseUrl}/api/ai/status`);
    const third = await fetch(`${baseUrl}/api/ai/status`);

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(third.status, 429);
    assert.deepEqual(await third.json(), {
      message: "Too many AI requests. Please wait before trying again."
    });
    assert.ok(first.headers.get("ratelimit"), "standard rate-limit headers should be present");
    assert.equal(third.headers.get("x-ratelimit-limit"), null, "legacy headers should remain disabled");
  });
});

test("independent AI limiter instances maintain independent in-process counters", async () => {
  const firstLimiter = createAiRateLimiter({ limit: 1, windowMs: 60_000 });
  const secondLimiter = createAiRateLimiter({ limit: 1, windowMs: 60_000 });

  await withServer(firstLimiter, async firstUrl => {
    assert.equal((await fetch(`${firstUrl}/api/ai/status`)).status, 200);
    assert.equal((await fetch(`${firstUrl}/api/ai/status`)).status, 429);
  });

  await withServer(secondLimiter, async secondUrl => {
    assert.equal((await fetch(`${secondUrl}/api/ai/status`)).status, 200);
  });
});
