// Layer 2 — Deterministic Reasoning Engine (THE PRIMARY BRAIN).
// Produces a complete, valid AnalyzeResponse with NO LLM. Also serves as the fallback
// whenever the LLM is unavailable or returns anything invalid.

import { extractSignals, type Signals } from "./extract";
import {
  buildNextAction,
  buildReply,
  buildSummary,
  type TextContext,
} from "./templates";
import type {
  AnalyzeRequest,
  AnalyzeResponse,
  CaseType,
  Department,
  EvidenceVerdict,
  RawTransaction,
  Severity,
  Transaction,
} from "./schema";

export interface EngineResult {
  response: AnalyzeResponse;
  textCtx: TextContext;
  signals: Signals;
  isMerchant: boolean;
  history: Transaction[];
}

// --- transaction normalization (defensive) ---------------------------------
function normalizeHistory(raw: unknown): Transaction[] {
  if (!Array.isArray(raw)) return [];
  const out: Transaction[] = [];
  for (const r of raw as RawTransaction[]) {
    if (!r || typeof r !== "object") continue;
    const idRaw = (r as RawTransaction).transaction_id;
    const id =
      typeof idRaw === "string"
        ? idRaw
        : idRaw != null
        ? String(idRaw)
        : "";
    if (!id) continue;
    const amtRaw = (r as RawTransaction).amount;
    let amount: number | null = null;
    if (typeof amtRaw === "number" && Number.isFinite(amtRaw)) amount = amtRaw;
    else if (amtRaw != null && Number.isFinite(Number(amtRaw)))
      amount = Number(amtRaw);
    const cpRaw = (r as RawTransaction).counterparty;
    out.push({
      transaction_id: id,
      timestamp:
        typeof (r as RawTransaction).timestamp === "string"
          ? ((r as RawTransaction).timestamp as string)
          : "",
      type:
        typeof (r as RawTransaction).type === "string"
          ? ((r as RawTransaction).type as string)
          : "",
      amount,
      counterparty:
        typeof cpRaw === "string" ? cpRaw : cpRaw != null ? String(cpRaw) : "",
      status:
        typeof (r as RawTransaction).status === "string"
          ? ((r as RawTransaction).status as string)
          : "",
    });
  }
  return out;
}

// --- counterparty helpers --------------------------------------------------
function localPhone(digits: string): string {
  const idx = digits.indexOf("01");
  if (idx >= 0 && digits.length - idx >= 11) return digits.slice(idx, idx + 11);
  return digits;
}

/** Normalize a counterparty for equality comparison (phone → 11-digit local form). */
function normalizeCp(cp: string): string {
  const digits = cp.replace(/\D/g, "");
  if (digits.length >= 10) return localPhone(digits);
  return cp.trim().toUpperCase();
}

function phoneMatches(phones: string[], counterparty: string): boolean {
  const target = normalizeCp(counterparty);
  return phones.some((p) => normalizeCp(p) === target && target.startsWith("01"));
}

function orgMatches(signals: Signals, counterparty: string): boolean {
  const up = counterparty.toUpperCase();
  if (signals.mentionsAgent && up.startsWith("AGENT")) return true;
  if (signals.mentionsBiller && up.startsWith("BILLER")) return true;
  if (signals.mentionsMerchant && up.startsWith("MERCHANT")) return true;
  return false;
}

function mostRecent(txns: Transaction[]): Transaction {
  return txns.reduce((best, t) => {
    const a = Date.parse(t.timestamp);
    const b = Date.parse(best.timestamp);
    if (Number.isNaN(a)) return best;
    if (Number.isNaN(b)) return t;
    return a > b ? t : best;
  }, txns[0]);
}

interface MatchResult {
  matchedTxn: Transaction | null;
  ambiguous: boolean;
}

// --- 7b. transaction matching ----------------------------------------------
function matchTransaction(signals: Signals, history: Transaction[]): MatchResult {
  if (history.length === 0) return { matchedTxn: null, ambiguous: false };

  // 1) explicit TXN-id mention in the complaint wins
  if (signals.txnIdMentions.length > 0) {
    const wanted = new Set(signals.txnIdMentions.map((s) => s.toUpperCase()));
    const direct = history.find((t) =>
      wanted.has(t.transaction_id.toUpperCase())
    );
    if (direct) return { matchedTxn: direct, ambiguous: false };
  }

  const byAmount = history.filter(
    (t) => t.amount != null && signals.amounts.includes(t.amount)
  );
  const byPhone = signals.phones.length
    ? history.filter((t) => phoneMatches(signals.phones, t.counterparty))
    : [];
  const byOrg = history.filter((t) => orgMatches(signals, t.counterparty));

  let candidates: Transaction[];
  if (byPhone.length) {
    const both = byPhone.filter((t) => byAmount.includes(t));
    candidates = both.length ? both : byPhone;
  } else if (byAmount.length) {
    candidates = byAmount;
  } else if (byOrg.length) {
    candidates = byOrg;
  } else {
    candidates = [];
  }

  if (candidates.length === 0) return { matchedTxn: null, ambiguous: false };
  if (candidates.length === 1)
    return { matchedTxn: candidates[0], ambiguous: false };

  // multiple candidates — disambiguate by counterparty
  const distinct = new Set(candidates.map((c) => normalizeCp(c.counterparty)));
  if (distinct.size === 1) {
    return { matchedTxn: mostRecent(candidates), ambiguous: false };
  }
  // genuinely ambiguous: same signal points at different recipients → do NOT guess
  return { matchedTxn: null, ambiguous: true };
}

// --- 7d. case_type ----------------------------------------------------------
function determineCaseType(signals: Signals, userType?: string): CaseType {
  if (signals.kwPhishing) return "phishing_or_social_engineering";
  if (signals.kwDuplicate) return "duplicate_payment";
  if (signals.kwFailed && (signals.kwDeducted || signals.kwPayment || signals.kwRefund))
    return "payment_failed";
  if (
    signals.kwRefund &&
    !signals.kwWrong &&
    !signals.kwFailed &&
    !signals.kwDuplicate &&
    !signals.kwReverse
  )
    return "refund_request";
  if (signals.kwCashIn && (signals.mentionsAgent || userType === "agent"))
    return "agent_cash_in_issue";
  if (signals.kwSettlement && (signals.mentionsMerchant || userType === "merchant"))
    return "merchant_settlement_delay";
  if (signals.kwWrong || signals.kwReverse) return "wrong_transfer";
  return "other";
}

function counterpartyFrequency(history: Transaction[], cp: string): number {
  const target = normalizeCp(cp);
  return history.filter((t) => normalizeCp(t.counterparty) === target).length;
}

// --- 7c. evidence verdict ---------------------------------------------------
function determineVerdict(
  caseType: CaseType,
  matched: Transaction | null,
  history: Transaction[]
): EvidenceVerdict {
  if (caseType === "phishing_or_social_engineering") return "insufficient_data";
  if (!matched) return "insufficient_data";
  if (
    caseType === "wrong_transfer" &&
    counterpartyFrequency(history, matched.counterparty) >= 2
  ) {
    return "inconsistent";
  }
  return "consistent";
}

// --- 7e. severity -----------------------------------------------------------
const SEV_RANK: Record<Severity, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

function determineSeverity(
  caseType: CaseType,
  verdict: EvidenceVerdict,
  matched: Transaction | null,
  amount: number | null
): Severity {
  if (caseType === "phishing_or_social_engineering") return "critical";
  let sev: Severity;
  switch (caseType) {
    case "wrong_transfer":
      sev = verdict === "consistent" && matched ? "high" : "medium";
      break;
    case "payment_failed":
      sev = "high";
      break;
    case "duplicate_payment":
      sev = matched ? "high" : "medium";
      break;
    case "agent_cash_in_issue":
      sev = matched ? "high" : "medium";
      break;
    case "merchant_settlement_delay":
      sev = "medium";
      break;
    case "refund_request":
      sev = verdict === "inconsistent" ? "medium" : "low";
      break;
    case "other":
    default:
      sev = "low";
      break;
  }
  // high-value escalation
  if (amount != null && amount >= 25000 && SEV_RANK[sev] < SEV_RANK.high) {
    sev = "high";
  }
  return sev;
}

// --- 5/7. department --------------------------------------------------------
function determineDepartment(
  caseType: CaseType,
  verdict: EvidenceVerdict
): Department {
  switch (caseType) {
    case "wrong_transfer":
      return "dispute_resolution";
    case "payment_failed":
      return "payments_ops";
    case "duplicate_payment":
      return "payments_ops";
    case "refund_request":
      return verdict === "inconsistent" ? "dispute_resolution" : "customer_support";
    case "merchant_settlement_delay":
      return "merchant_operations";
    case "agent_cash_in_issue":
      return "agent_operations";
    case "phishing_or_social_engineering":
      return "fraud_risk";
    case "other":
    default:
      return "customer_support";
  }
}

// --- 7e. human review -------------------------------------------------------
function determineHumanReview(
  caseType: CaseType,
  verdict: EvidenceVerdict,
  matched: Transaction | null,
  amount: number | null
): boolean {
  if (caseType === "phishing_or_social_engineering") return true;
  if (verdict === "inconsistent") return true;
  if (caseType === "wrong_transfer" && matched) return true;
  if (caseType === "duplicate_payment" && matched) return true;
  if (caseType === "agent_cash_in_issue" && matched) return true;
  if (amount != null && amount >= 25000 && matched) return true;
  return false;
}

function determineConfidence(
  caseType: CaseType,
  verdict: EvidenceVerdict,
  vague: boolean,
  ambiguous: boolean
): number {
  if (caseType === "phishing_or_social_engineering") return 0.95;
  if (vague) return 0.6;
  if (ambiguous) return 0.65;
  if (verdict === "inconsistent") return 0.75;
  switch (caseType) {
    case "duplicate_payment":
      return 0.93;
    case "merchant_settlement_delay":
      return 0.92;
    case "payment_failed":
      return 0.9;
    case "wrong_transfer":
      return 0.9;
    case "agent_cash_in_issue":
      return 0.88;
    case "refund_request":
      return 0.85;
    default:
      return 0.7;
  }
}

function determineReasonCodes(
  caseType: CaseType,
  verdict: EvidenceVerdict,
  vague: boolean,
  ambiguous: boolean
): string[] {
  if (caseType === "phishing_or_social_engineering")
    return ["phishing", "credential_protection", "critical_escalation"];
  if (vague) return ["vague_complaint", "needs_clarification"];
  if (ambiguous) return ["ambiguous_match", "needs_clarification"];
  switch (caseType) {
    case "wrong_transfer":
      return verdict === "inconsistent"
        ? ["wrong_transfer_claim", "established_recipient_pattern", "evidence_inconsistent"]
        : ["wrong_transfer", "transaction_match", "dispute_initiated"];
    case "payment_failed":
      return ["payment_failed", "potential_balance_deduction"];
    case "duplicate_payment":
      return ["duplicate_payment", "biller_verification_required"];
    case "refund_request":
      return ["refund_request", "merchant_policy_dependent"];
    case "agent_cash_in_issue":
      return ["agent_cash_in", "pending_transaction", "agent_ops"];
    case "merchant_settlement_delay":
      return ["merchant_settlement", "delay", "pending"];
    case "other":
    default:
      return ["needs_clarification"];
  }
}

/**
 * Run the full deterministic engine. Always returns a complete, valid response.
 */
export function runEngine(req: AnalyzeRequest): EngineResult {
  const signals = extractSignals(req.complaint, req.language);
  const history = normalizeHistory(req.transaction_history);

  const caseType = determineCaseType(signals, req.user_type);

  // Phishing is a safety report; never tie it to a specific transaction here.
  const match: MatchResult =
    caseType === "phishing_or_social_engineering"
      ? { matchedTxn: null, ambiguous: false }
      : matchTransaction(signals, history);

  const matched = match.matchedTxn;
  const ambiguous = match.ambiguous;
  const vague =
    !signals.hasSpecificReference &&
    caseType === "other" &&
    !ambiguous;

  const verdict = determineVerdict(caseType, matched, history);
  const amount = matched?.amount ?? (signals.amounts.length ? signals.amounts[0] : null);
  const severity = determineSeverity(caseType, verdict, matched, amount);
  const department = determineDepartment(caseType, verdict);
  const humanReview = determineHumanReview(caseType, verdict, matched, amount);
  const confidence = determineConfidence(caseType, verdict, vague, ambiguous);
  const reasonCodes = determineReasonCodes(caseType, verdict, vague, ambiguous);

  const isMerchant =
    req.user_type === "merchant" || caseType === "merchant_settlement_delay";

  const textCtx: TextContext = {
    caseType,
    language: signals.language,
    verdict,
    matchedId: matched?.transaction_id ?? null,
    amount,
    counterparty: matched?.counterparty ?? null,
    txnStatus: matched?.status ?? null,
    isMerchant,
    ambiguous,
    vague,
  };

  const response: AnalyzeResponse = {
    ticket_id: req.ticket_id,
    relevant_transaction_id: matched?.transaction_id ?? null,
    evidence_verdict: verdict,
    case_type: caseType,
    severity,
    department,
    agent_summary: buildSummary(textCtx),
    recommended_next_action: buildNextAction(textCtx),
    customer_reply: buildReply(textCtx),
    human_review_required: humanReview,
    confidence,
    reason_codes: reasonCodes,
  };

  return { response, textCtx, signals, isMerchant, history };
}
