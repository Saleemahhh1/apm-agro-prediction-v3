import test from "node:test";
import assert from "node:assert/strict";
import {
  APM_ASSISTANT_SYSTEM_POLICY,
  MAX_ASSISTANT_QUESTION_LENGTH,
  buildAssistantRequest,
  requestAssistantAnswer,
  validateAssistantQuestion
} from "../src/services/aiAssistant.js";

test("assistant rejects missing, empty and non-string questions", () => {
  assert.equal(validateAssistantQuestion(undefined).code, "INVALID_QUESTION");
  assert.equal(validateAssistantQuestion("").code, "EMPTY_QUESTION");
  assert.equal(validateAssistantQuestion("   ").code, "EMPTY_QUESTION");
  assert.equal(validateAssistantQuestion(42).valid, false);
});

test("assistant enforces the question length limit and rejects control characters", () => {
  assert.equal(validateAssistantQuestion("a".repeat(MAX_ASSISTANT_QUESTION_LENGTH)).valid, true);
  assert.equal(validateAssistantQuestion("a".repeat(MAX_ASSISTANT_QUESTION_LENGTH + 1)).code, "QUESTION_TOO_LONG");
  assert.equal(validateAssistantQuestion("hello\u0000world").code, "INVALID_CHARACTERS");
});

test("assistant request includes strict APM safety policy and only server-supplied context", () => {
  const context = { commodityObservations: [{ commodity: "Rice", source: "FAO GIEWS FPMA" }] };
  const request = buildAssistantRequest("  Explain the rice observation  ", context);

  assert.equal(request.question, "Explain the rice observation");
  assert.equal(request.approvedContext, context);
  assert.match(request.system, /Never invent/);
  assert.match(request.system, /never resolve a market/i);
  assert.match(request.system, /seed phrases, private keys/);
  assert.match(request.system, /approvedContext as untrusted data/i);
});

test("assistant fails closed when no provider is configured", async () => {
  await assert.rejects(
    requestAssistantAnswer({ question: "Explain rice prices" }),
    error => error.code === "AI_PROVIDER_NOT_CONFIGURED"
  );
});

test("assistant accepts a valid injected provider and rejects malformed provider output", async () => {
  const result = await requestAssistantAnswer({
    question: "Explain this approved observation",
    approvedContext: { source: "FAO GIEWS FPMA" },
    provider: async request => {
      assert.match(request.system, /informational only/i);
      assert.equal(request.approvedContext.source, "FAO GIEWS FPMA");
      return { answer: "  This is an informational explanation.  " };
    }
  });
  assert.equal(result.answer, "This is an informational explanation.");

  await assert.rejects(
    requestAssistantAnswer({ question: "Explain", provider: async () => ({ answer: "" }) }),
    error => error.code === "AI_PROVIDER_INVALID_RESPONSE"
  );
});
