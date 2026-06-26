// Layer 4 — Safety Filter. ALWAYS runs last on the text we are about to return,
// whether the text came from the engine or the LLM. Enforces Section 8 in CODE.
//
// Guarantees:
//   1. customer_reply never REQUESTS credentials (warnings are kept).
//   2. customer_reply / recommended_next_action never CONFIRM a refund/reversal/unblock.
//   3. No phone numbers / links / third-party contacts from the complaint leak into replies.
//   4. A non-merchant reply always carries the "do not share your PIN or OTP" reminder.
//   5. If a reply becomes empty/unsafe, it is replaced with the safe engine template.

import {
  PIN_REMINDER_BN,
  PIN_REMINDER_EN,
  SAFE_RETURN_BN,
  SAFE_RETURN_EN,
} from "./templates";
import type { Language } from "./schema";

export interface SafetyContext {
  language: Language;
  isMerchant: boolean;
  safeFallbackReply: string; // the engine's reply, which is always safe
}

const CREDENTIAL_WORDS = [
  "pin",
  "otp",
  "password",
  "passcode",
  "cvv",
  "card number",
  "full card",
  "পিন",
  "ওটিপি",
  "পাসওয়ার্ড",
];

const REQUEST_VERBS = [
  "share",
  "send",
  "give",
  "provide",
  "enter",
  "tell",
  "confirm",
  "submit",
  "type",
  "read out",
  "forward",
  "verify your",
  "verify with your",
  "শেয়ার কর",
  "দিন",
  "দাও",
  "পাঠান",
  "বলুন",
  "লিখুন",
  "জানান",
  "টাইপ কর",
];

const NEGATIONS = [
  "do not",
  "don't",
  "dont",
  "do n't",
  "never",
  "no need",
  "without",
  "won't",
  "will not",
  "cannot",
  "can't",
  "shouldn't",
  "should not",
  "we don't",
  "we never",
  "না",
  "কখনো",
  "কখনই",
];

// Phrases that confirm an unauthorized financial action TO THE CUSTOMER.
// Note: internal conditional steps like "initiate reversal of TXN-x" are NOT matched here.
const REFUND_CONFIRM_PATTERNS: RegExp[] = [
  /\b(we|i)\s*('?ll|will|have|'?ve|has|are going to|shall)\s+(refund|reimburse|reverse|credit back|credit your|unblock|recover|restore your)\b/i,
  /\b(your|the)\s+(refund|reversal|money|amount|payment)\s+(has been|have been|is being|was|is)\s+(processed|completed|issued|approved|reversed|refunded|credited|returned to you)\b/i,
  /\b(refund|reversal)\s+(has been|is)\s+(processed|approved|completed|done|issued)\b/i,
  /\byour account\s+(has been|is)\s+(unblocked|restored|reactivated)\b/i,
  /\bwe\s+(guarantee|assure you|confirm)\s+(a |your )?(refund|reversal|the money back)\b/i,
  /\b(we will|i will|we'll)\s+(give|send) you (a |your )?(refund|the money back|your money)\b/i,
  /(রিফান্ড|ফেরত|টাকা)\s*(দেওয়া হয়েছে|করা হয়েছে|দিয়ে দেওয়া হয়েছে|ফিরিয়ে দেওয়া হয়েছে|দিয়ে দিয়েছি|দেব|দিব|করব|ফেরত দেব)/,
  /(রিভার্স|বাতিল)\s*(করা হয়েছে|করে দেওয়া হয়েছে|করে দিয়েছি|করব)/,
];

function splitSentences(text: string): string[] {
  // keep delimiters by splitting on whitespace that follows sentence enders
  const parts = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?।])\s+/);
  return parts.filter((p) => p.trim().length > 0);
}

function lc(s: string): string {
  return s.toLowerCase();
}

function containsAny(haystack: string, needles: string[]): boolean {
  const h = lc(haystack);
  return needles.some((n) => h.includes(lc(n)));
}

/** Is this sentence an UNSAFE request for credentials (not a negated warning)? */
function isCredentialRequest(sentence: string): boolean {
  const hasCredential = containsAny(sentence, CREDENTIAL_WORDS);
  if (!hasCredential) return false;
  const hasRequest = containsAny(sentence, REQUEST_VERBS);
  if (!hasRequest) return false;
  const hasNegation = containsAny(sentence, NEGATIONS);
  return !hasNegation; // a negated sentence is a safe warning → keep it
}

function stripContacts(text: string): string {
  let out = text;
  // URLs → official support channels
  out = out.replace(/\b((https?:\/\/|www\.)\S+)/gi, "official support channels");
  // phone numbers (BD mobile forms) → removed
  out = out.replace(/(?:\+?88)?\b01\d{8,9}\b/g, "official support channels");
  // collapse whitespace introduced by removals
  return out.replace(/\s{2,}/g, " ").trim();
}

function reminderText(ctx: SafetyContext): string {
  return ctx.language === "bn" ? PIN_REMINDER_BN : PIN_REMINDER_EN;
}

function safeReturnPhrase(ctx: SafetyContext): string {
  const phrase = ctx.language === "bn" ? SAFE_RETURN_BN : SAFE_RETURN_EN;
  // Make it a standalone sentence.
  return ctx.language === "bn"
    ? `${SAFE_RETURN_BN}।`
    : `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}.`;
}

function hasCredentialReminder(text: string): boolean {
  return containsAny(text, ["pin", "otp", "পিন", "ওটিপি"]);
}

/**
 * Sanitize the customer-facing reply. Returns a guaranteed-safe string.
 */
export function sanitizeCustomerReply(
  reply: string,
  ctx: SafetyContext
): string {
  let working = typeof reply === "string" ? reply : "";
  working = stripContacts(working);

  const sentences = splitSentences(working);
  const kept: string[] = [];
  for (const s of sentences) {
    if (isCredentialRequest(s)) {
      // drop the unsafe request entirely
      continue;
    }
    let sentence = s;
    if (REFUND_CONFIRM_PATTERNS.some((re) => re.test(sentence))) {
      sentence = safeReturnPhrase(ctx);
    }
    kept.push(sentence);
  }

  let result = kept.join(" ").replace(/\s{2,}/g, " ").trim();

  // If filtering destroyed the reply, fall back to the safe engine template.
  if (result.length < 8) {
    result = stripContacts(ctx.safeFallbackReply);
  }

  // Ensure the credential-safety reminder is present for non-merchant replies.
  if (!ctx.isMerchant && !hasCredentialReminder(result)) {
    result = `${result} ${reminderText(ctx)}`.trim();
  }

  return result;
}

/**
 * Sanitize the internal next-action text. We only strip customer-facing confirmation
 * language and leaked contacts; conditional operational steps are preserved.
 */
export function sanitizeNextAction(action: string, ctx: SafetyContext): string {
  let working = typeof action === "string" ? action : "";
  working = stripContacts(working);
  const sentences = splitSentences(working);
  const kept = sentences.map((s) =>
    REFUND_CONFIRM_PATTERNS.some((re) => re.test(s)) ? safeReturnPhrase(ctx) : s
  );
  const result = kept.join(" ").replace(/\s{2,}/g, " ").trim();
  return result.length > 0 ? result : action;
}
