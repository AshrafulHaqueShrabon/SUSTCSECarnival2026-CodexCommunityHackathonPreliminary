// Layer 1 — Input parsing & validation. Never crashes; maps bad input to HTTP codes.

import type { AnalyzeRequest } from "./schema";

export type ValidationResult =
  | { ok: true; request: AnalyzeRequest }
  | { ok: false; status: 400 | 422; message: string };

/**
 * Validate an already-parsed JSON body. JSON.parse failures are handled by the route
 * (so it can return 400 for malformed JSON before calling this).
 */
export function validateBody(body: unknown): ValidationResult {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, message: "Request body must be a JSON object." };
  }
  const obj = body as Record<string, unknown>;

  const ticketId = obj.ticket_id;
  if (typeof ticketId !== "string" || ticketId.trim().length === 0) {
    return { ok: false, status: 400, message: "Field 'ticket_id' is required." };
  }

  if (!("complaint" in obj) || obj.complaint === undefined || obj.complaint === null) {
    return { ok: false, status: 400, message: "Field 'complaint' is required." };
  }
  if (typeof obj.complaint !== "string") {
    return { ok: false, status: 400, message: "Field 'complaint' must be a string." };
  }
  if (obj.complaint.trim().length === 0) {
    return { ok: false, status: 422, message: "Field 'complaint' must not be empty." };
  }

  // Build a clean request object. Optional fields are passed through only when usable.
  const request: AnalyzeRequest = {
    ticket_id: ticketId,
    complaint: obj.complaint,
  };

  if (typeof obj.language === "string") request.language = obj.language;
  if (typeof obj.channel === "string") request.channel = obj.channel;
  if (typeof obj.user_type === "string") request.user_type = obj.user_type;
  if (typeof obj.campaign_context === "string")
    request.campaign_context = obj.campaign_context;
  if (Array.isArray(obj.transaction_history))
    request.transaction_history = obj.transaction_history as AnalyzeRequest["transaction_history"];
  if (obj.metadata && typeof obj.metadata === "object" && !Array.isArray(obj.metadata))
    request.metadata = obj.metadata as Record<string, unknown>;

  return { ok: true, request };
}
