import rateLimit from "express-rate-limit";

export const AI_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const AI_RATE_LIMIT_MAX_REQUESTS = 12;

/**
 * Limits AI endpoint traffic by the request IP.
 * The default in-memory store is process-local; deployments with multiple
 * backend instances must configure a shared store before scaling horizontally.
 */
export function createAiRateLimiter({
  windowMs = AI_RATE_LIMIT_WINDOW_MS,
  limit = AI_RATE_LIMIT_MAX_REQUESTS
} = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many AI requests. Please wait before trying again." }
  });
}
