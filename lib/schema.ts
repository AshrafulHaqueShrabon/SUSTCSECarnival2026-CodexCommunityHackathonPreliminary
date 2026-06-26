// Layer 5 — Schema Guarantor + shared types and enums.
// Every required field is forced to exist, be correctly typed, and use an allowed enum value.
// If anything is off, it is replaced with the deterministic engine's value.

export const CASE_TYPES = [
  "wrong_transfer",
  "payment_failed",
  "refund_request",
  "duplicate_payment",
  "merchant_settlement_delay",
  "agent_cash_in_issue",
  "phishing_or_social_engineering",
  "other",
] as const;
export type CaseType = (typeof CASE_TYPES)[number];

export const DEPARTMENTS = [
  "customer_support",
  "dispute_resolution",
  "payments_ops",
  "merchant_operations",
  "agent_operations",
  "fraud_risk",
] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const EVIDENCE_VERDICTS = [
  "consistent",
  "inconsistent",
  "insufficient_data",
] as const;
export type EvidenceVerdict = (typeof EVIDENCE_VERDICTS)[number];

export const SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const LANGUAGES = ["en", "bn", "mixed"] as const;
export type Language = (typeof LANGUAGES)[number];

export const TRANSACTION_TYPES = [
  "transfer",
  "payment",
  "cash_in",
  "cash_out",
  "settlement",
  "refund",
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_STATUSES = [
  "completed",
  "failed",
  "pending",
  "reversed",
] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

// A transaction as it may appear in the request. Treated defensively: any field may be
// missing or the wrong type, so everything is optional/unknown here.
export interface RawTransaction {
  transaction_id?: unknown;
  timestamp?: unknown;
  type?: unknown;
  amount?: unknown;
  counterparty?: unknown;
  status?: unknown;
}

// A normalized transaction used by the engine. Always safe to read.
export interface Transaction {
  transaction_id: string;
  timestamp: string;
  type: string;
  amount: number | null;
  counterparty: string;
  status: string;
}

export interface AnalyzeRequest {
  ticket_id: string;
  complaint: string;
  language?: string;
  channel?: string;
  user_type?: string;
  campaign_context?: string;
  transaction_history?: RawTransaction[];
  metadata?: Record<string, unknown>;
}

// The complete, valid response object.
export interface AnalyzeResponse {
  ticket_id: string;
  relevant_transaction_id: string | null;
  evidence_verdict: EvidenceVerdict;
  case_type: CaseType;
  severity: Severity;
  department: Department;
  agent_summary: string;
  recommended_next_action: string;
  customer_reply: string;
  human_review_required: boolean;
  confidence: number;
  reason_codes: string[];
}

export function isCaseType(v: unknown): v is CaseType {
  return typeof v === "string" && (CASE_TYPES as readonly string[]).includes(v);
}
export function isDepartment(v: unknown): v is Department {
  return typeof v === "string" && (DEPARTMENTS as readonly string[]).includes(v);
}
export function isEvidenceVerdict(v: unknown): v is EvidenceVerdict {
  return (
    typeof v === "string" && (EVIDENCE_VERDICTS as readonly string[]).includes(v)
  );
}
export function isSeverity(v: unknown): v is Severity {
  return typeof v === "string" && (SEVERITIES as readonly string[]).includes(v);
}

function clampConfidence(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function asReasonCodes(v: unknown, fallback: string[]): string[] {
  if (Array.isArray(v)) {
    const cleaned = v
      .filter((x) => typeof x === "string")
      .map((x) => (x as string).trim())
      .filter((x) => x.length > 0)
      .slice(0, 3);
    if (cleaned.length > 0) return cleaned;
  }
  return fallback.slice(0, 3);
}

function asNonEmptyString(v: unknown, fallback: string): string {
  if (typeof v === "string" && v.trim().length > 0) return v.trim();
  return fallback;
}

/**
 * Layer 5 — Schema Guarantor.
 * Takes a candidate object (which may come from the LLM) and the trusted engine output,
 * and returns a guaranteed-valid AnalyzeResponse. Any invalid/missing field falls back to
 * the engine value. Enum fields are re-checked against the allowed lists.
 */
export function guaranteeSchema(
  ticketId: string,
  candidate: Partial<AnalyzeResponse>,
  engine: AnalyzeResponse
): AnalyzeResponse {
  const relevant =
    candidate.relevant_transaction_id === null
      ? null
      : typeof candidate.relevant_transaction_id === "string" &&
        candidate.relevant_transaction_id.trim().length > 0
      ? candidate.relevant_transaction_id.trim()
      : engine.relevant_transaction_id;

  return {
    ticket_id: ticketId, // always copied from the request
    relevant_transaction_id: relevant ?? null,
    evidence_verdict: isEvidenceVerdict(candidate.evidence_verdict)
      ? candidate.evidence_verdict
      : engine.evidence_verdict,
    case_type: isCaseType(candidate.case_type)
      ? candidate.case_type
      : engine.case_type,
    severity: isSeverity(candidate.severity)
      ? candidate.severity
      : engine.severity,
    department: isDepartment(candidate.department)
      ? candidate.department
      : engine.department,
    agent_summary: asNonEmptyString(candidate.agent_summary, engine.agent_summary),
    recommended_next_action: asNonEmptyString(
      candidate.recommended_next_action,
      engine.recommended_next_action
    ),
    customer_reply: asNonEmptyString(
      candidate.customer_reply,
      engine.customer_reply
    ),
    human_review_required:
      typeof candidate.human_review_required === "boolean"
        ? candidate.human_review_required
        : engine.human_review_required,
    confidence: clampConfidence(candidate.confidence, engine.confidence),
    reason_codes: asReasonCodes(candidate.reason_codes, engine.reason_codes),
  };
}
