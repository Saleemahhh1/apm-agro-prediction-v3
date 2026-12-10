import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { requestAssistantAnswer, validateAssistantQuestion } from "../services/aiAssistant.js";

/**
 * Creates the AI routes with server-side dependencies.
 * The production router below intentionally receives no provider until one
 * has been selected, reviewed, and explicitly configured.
 */
export function createAiRouter({
  authMiddleware = requireAuth,
  provider = null
} = {}) {
  const router = Router();

  router.get("/status", authMiddleware, (_req, res) => {
    return res.json({ available: false, reason: "provider_not_configured" });
  });

  router.post("/chat", authMiddleware, async (req, res) => {
    const validation = validateAssistantQuestion(req.body?.question);
    if (!validation.valid) {
      return res.status(400).json({ code: validation.code, message: validation.message });
    }

    try {
      // Provider and approved-data retrieval are separate gated steps.
      // Only server-side dependencies may supply a provider or context.
      const result = await requestAssistantAnswer({
        question: validation.question,
        provider
      });
      return res.json(result);
    } catch (error) {
      if (error.code === "AI_PROVIDER_NOT_CONFIGURED") {
        return res.status(503).json({
          code: error.code,
          message: "The APM AI Assistant is being securely configured. Please try again later."
        });
      }
      console.error("APM AI assistant request failed:", error.message);
      return res.status(502).json({
        code: "AI_SERVICE_UNAVAILABLE",
        message: "The APM AI Assistant is temporarily unavailable."
      });
    }
  });

  return router;
}

export default createAiRouter();
