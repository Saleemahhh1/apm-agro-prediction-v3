import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { requestAssistantAnswer, validateAssistantQuestion } from "../services/aiAssistant.js";

const router = Router();

// The provider is intentionally not selected or activated in this phase.
// No client-supplied URL, provider name, model, or data context is accepted.
router.get("/status", requireAuth, (_req, res) => {
  return res.json({ available: false, reason: "provider_not_configured" });
});

router.post("/chat", requireAuth, async (req, res) => {
  const validation = validateAssistantQuestion(req.body?.question);
  if (!validation.valid) {
    return res.status(400).json({ code: validation.code, message: validation.message });
  }

  try {
    // Provider integration and approved-data retrieval are separate gated steps.
    // Until a provider is chosen and reviewed, this endpoint fails closed.
    const result = await requestAssistantAnswer({
      question: validation.question,
      provider: null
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

export default router;
