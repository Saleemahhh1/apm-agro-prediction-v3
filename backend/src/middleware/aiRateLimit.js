import rateLimit from "express-rate-limit";

const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_LIMIT = 12;

/**
 * Limits AI endpoint traffic by the request IP.
 * The default in-memory store is process-local; deployments with multiple
 * backend instances must configure a shared store before scaling horizontally.
 */
export function createAiRateLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  limit = DEFAULT_LIMIT
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many AI requests. Please wait before trying again." }
  });
}
