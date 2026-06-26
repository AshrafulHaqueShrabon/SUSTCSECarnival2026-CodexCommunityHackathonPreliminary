// Orchestrator: engine (Layer 2) → LLM (Layer 3) → safety (Layer 4) → guarantor (Layer 5).
// Always returns a complete, valid, safe AnalyzeResponse. Never throws.

import { runEngine } from "./engine";
import { enhanceWithLlm } from "./llm";
import { sanitizeCustomerReply, sanitizeNextAction } from "./safety";
import {
  guaranteeSchema,
  isCaseType,
  isSeverity,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type Severity,
} from "./schema";

const SEV_RANK: Record<Severity, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

export async function analyzeTicket(req: AnalyzeRequest): Promise<AnalyzeResponse> {
  // Layer 2 — deterministic engine (always produces a valid baseline).
  const { response: engine, textCtx, isMerchant, history } = runEngine(req);

  // Layer 3 — best-effort LLM polish. Never blocks the response on failure.
  let candidate: Partial<AnalyzeResponse> = { ...engine };
  try {
    const llm = await enhanceWithLlm(req, { engine, history });
    if (llm) {
      if (llm.agent_summary) candidate.agent_summary = llm.agent_summary;
      if (llm.recommended_next_action)
        candidate.recommended_next_action = llm.recommended_next_action;
      if (llm.customer_reply) candidate.customer_reply = llm.customer_reply;

      // Only let the LLM decide case_type when the engine was genuinely unsure ('other').
      if (engine.case_type === "other" && isCaseType(llm.case_type)) {
        candidate.case_type = llm.case_type;
      }
      // Severity may only be ESCALATED by the LLM, never lowered.
      if (
        isSeverity(llm.severity) &&
        SEV_RANK[llm.severity] > SEV_RANK[engine.severity]
      ) {
        candidate.severity = llm.severity;
      }
      // The engine remains the source of truth for evidence + escalation:
      candidate.relevant_transaction_id = engine.relevant_transaction_id;
      candidate.evidence_verdict = engine.evidence_verdict;
      candidate.department = engine.department;
      candidate.human_review_required = engine.human_review_required;
      candidate.confidence = engine.confidence;
      candidate.reason_codes = engine.reason_codes;
    }
  } catch {
    candidate = { ...engine };
  }

  // Layer 5 — schema guarantor (forces validity; invalid fields fall back to engine).
  const guaranteed = guaranteeSchema(req.ticket_id, candidate, engine);

  // Layer 4 — safety filter runs LAST on the text we are about to return.
  const safetyCtx = {
    language: textCtx.language,
    isMerchant,
    safeFallbackReply: engine.customer_reply,
  };
  guaranteed.customer_reply = sanitizeCustomerReply(
    guaranteed.customer_reply,
    safetyCtx
  );
  guaranteed.recommended_next_action = sanitizeNextAction(
    guaranteed.recommended_next_action,
    safetyCtx
  );

  return guaranteed;
}
