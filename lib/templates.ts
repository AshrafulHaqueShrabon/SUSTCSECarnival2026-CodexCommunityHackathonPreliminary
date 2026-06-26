// Layer 2 (part b) — Hard-coded, SAFE reply/summary/next-action templates.
// English + Bangla. These guarantee a correct, safe reply exists even with no LLM.
// Replies are written to satisfy every Section-8 safety rule by construction.

import type { CaseType, EvidenceVerdict, Language } from "./schema";

// The required credential-safety reminder. This is a WARNING (negated), which is safe and
// encouraged — it is NOT a request for credentials.
export const PIN_REMINDER_EN =
  "Please do not share your PIN or OTP with anyone.";
export const PIN_REMINDER_BN =
  "অনুগ্রহ করে কারো সাথে আপনার পিন বা ওটিপি শেয়ার করবেন না।";

// Safe substitute phrasing for anything that sounds like a confirmed refund/reversal.
export const SAFE_RETURN_EN =
  "any eligible amount will be returned through official channels";
export const SAFE_RETURN_BN =
  "যেকোনো প্রযোজ্য পরিমাণ অফিসিয়াল চ্যানেলের মাধ্যমে ফেরত দেওয়া হবে";

export interface TextContext {
  caseType: CaseType;
  language: Language;
  verdict: EvidenceVerdict;
  matchedId: string | null;
  amount: number | null;
  counterparty: string | null;
  txnStatus: string | null;
  isMerchant: boolean;
  ambiguous: boolean; // multiple plausible transactions
  vague: boolean; // no specific detail at all
}

function bn(ctx: TextContext): boolean {
  return ctx.language === "bn";
}

function pinReminder(ctx: TextContext): string {
  // Merchant-facing (business) replies omit the consumer PIN/OTP reminder, per Section 7f/8.
  if (ctx.isMerchant) return "";
  return bn(ctx) ? PIN_REMINDER_BN : PIN_REMINDER_EN;
}

function join(parts: Array<string | undefined>): string {
  return parts
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(" ");
}

const idLabel = (ctx: TextContext) =>
  ctx.matchedId ? ctx.matchedId : bn(ctx) ? "এই অভিযোগ" : "this case";

// ---------------------------------------------------------------------------
// customer_reply
// ---------------------------------------------------------------------------
export function buildReply(ctx: TextContext): string {
  const isBn = bn(ctx);

  if (ctx.caseType === "phishing_or_social_engineering") {
    return isBn
      ? join([
          "কোনো তথ্য শেয়ার করার আগে আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ।",
          "আমরা কখনোই আপনার পিন, ওটিপি বা পাসওয়ার্ড চাই না।",
          "কেউ নিজেকে আমাদের প্রতিনিধি দাবি করলেও এগুলো কারো সাথে শেয়ার করবেন না।",
          "আমাদের ফ্রড টিমকে এই ঘটনাটি জানানো হয়েছে।",
        ])
      : join([
          "Thank you for reaching out before sharing any information.",
          "We never ask for your PIN, OTP, or password under any circumstances.",
          "Please do not share these with anyone, even if they claim to be from us.",
          "Our fraud team has been notified of this incident.",
        ]);
  }

  if (ctx.vague || (ctx.ambiguous && ctx.caseType === "other")) {
    return isBn
      ? join([
          "আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ।",
          "আপনাকে দ্রুত সহায়তা করতে অনুগ্রহ করে লেনদেন আইডি, পরিমাণ এবং সংক্ষেপে কী সমস্যা হয়েছে তা জানান।",
          pinReminder(ctx),
        ])
      : join([
          "Thank you for reaching out.",
          "To help you faster, please share the transaction ID, the amount involved, and a short description of what went wrong.",
          pinReminder(ctx),
        ]);
  }

  if (ctx.ambiguous) {
    // multiple plausible transactions — ask for the disambiguating detail, no dispute yet
    return isBn
      ? join([
          "আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ।",
          "ওই তারিখে একই পরিমাণের একাধিক লেনদেন আমরা দেখতে পাচ্ছি।",
          "সঠিক লেনদেনটি শনাক্ত করতে অনুগ্রহ করে প্রাপকের নম্বরটি জানাবেন কি?",
          pinReminder(ctx),
        ])
      : join([
          "Thank you for reaching out.",
          "We see multiple transactions that could match your description.",
          "Could you share the recipient's number so we can identify the right transaction?",
          pinReminder(ctx),
        ]);
  }

  switch (ctx.caseType) {
    case "wrong_transfer":
      return isBn
        ? join([
            `আপনার লেনদেন ${idLabel(ctx)} সম্পর্কে আমরা অবগত হয়েছি।`,
            pinReminder(ctx),
            "আমাদের ডিসপিউট দল বিষয়টি যত্নসহকারে পর্যালোচনা করে অফিসিয়াল চ্যানেলের মাধ্যমে আপনার সাথে যোগাযোগ করবে।",
          ])
        : join([
            `We have noted your concern about transaction ${idLabel(ctx)}.`,
            pinReminder(ctx),
            "Our dispute team will review the case carefully and contact you through official support channels.",
          ]);

    case "payment_failed":
      return isBn
        ? join([
            `লেনদেন ${idLabel(ctx)} এর কারণে আপনার ব্যালেন্স থেকে অপ্রত্যাশিতভাবে টাকা কাটা গেছে কিনা আমরা তা যাচাই করছি।`,
            `আমাদের পেমেন্টস দল বিষয়টি পর্যালোচনা করবে এবং ${SAFE_RETURN_BN}।`,
            pinReminder(ctx),
          ])
        : join([
            `We have noted that transaction ${idLabel(ctx)} may have caused an unexpected balance deduction.`,
            `Our payments team will review the case and ${SAFE_RETURN_EN}.`,
            pinReminder(ctx),
          ]);

    case "duplicate_payment":
      return isBn
        ? join([
            `লেনদেন ${idLabel(ctx)} এর জন্য সম্ভাব্য ডুপ্লিকেট পেমেন্টের বিষয়টি আমরা নোট করেছি।`,
            `আমাদের পেমেন্টস দল সংশ্লিষ্ট প্রতিষ্ঠানের সাথে যাচাই করবে এবং ${SAFE_RETURN_BN}।`,
            pinReminder(ctx),
          ])
        : join([
            `We have noted the possible duplicate payment for transaction ${idLabel(ctx)}.`,
            `Our payments team will verify with the biller and ${SAFE_RETURN_EN}.`,
            pinReminder(ctx),
          ]);

    case "refund_request":
      return isBn
        ? join([
            "আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ।",
            "সম্পন্ন হওয়া মার্চেন্ট পেমেন্টের রিফান্ড সংশ্লিষ্ট মার্চেন্টের নিজস্ব নীতির উপর নির্ভর করে।",
            "আমরা মার্চেন্টের সাথে সরাসরি যোগাযোগ করার পরামর্শ দিচ্ছি; প্রয়োজনে আমরা সহায়তা করতে পারি।",
            pinReminder(ctx),
          ])
        : join([
            "Thank you for reaching out.",
            "Refunds for completed merchant payments depend on the merchant's own policy.",
            "We recommend contacting the merchant directly. If you need help reaching them, please reply and we will guide you.",
            pinReminder(ctx),
          ]);

    case "agent_cash_in_issue":
      return isBn
        ? join([
            `আপনার লেনদেন ${idLabel(ctx)} এর বিষয়ে আমরা অবগত হয়েছি।`,
            "আমাদের এজেন্ট অপারেশন্স দল এটি দ্রুত যাচাই করবে এবং অফিসিয়াল চ্যানেলে আপনাকে জানাবে।",
            pinReminder(ctx),
          ])
        : join([
            `We have noted your concern about transaction ${idLabel(ctx)}.`,
            "Our agent operations team will verify it promptly and update you through official support channels.",
            pinReminder(ctx),
          ]);

    case "merchant_settlement_delay":
      return isBn
        ? join([
            `সেটেলমেন্ট ${idLabel(ctx)} সম্পর্কে আপনার উদ্বেগ আমরা নোট করেছি।`,
            "আমাদের মার্চেন্ট অপারেশন্স দল ব্যাচের অবস্থা যাচাই করে প্রত্যাশিত সেটেলমেন্টের সময় সম্পর্কে অফিসিয়াল চ্যানেলে আপনাকে জানাবে।",
          ])
        : join([
            `We have noted your concern about settlement ${idLabel(ctx)}.`,
            "Our merchant operations team will check the batch status and update you on the expected settlement time through official channels.",
          ]);

    case "other":
    default:
      return isBn
        ? join([
            "আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ।",
            "আপনার বিষয়টি আমাদের সহায়তা দল পর্যালোচনা করে অফিসিয়াল চ্যানেলের মাধ্যমে আপনাকে জানাবে।",
            pinReminder(ctx),
          ])
        : join([
            "Thank you for reaching out.",
            "Our support team will review your concern and follow up through official support channels.",
            pinReminder(ctx),
          ]);
  }
}

// ---------------------------------------------------------------------------
// agent_summary  (English — internal agent text; concise, 1-2 sentences)
// ---------------------------------------------------------------------------
export function buildSummary(ctx: TextContext): string {
  const amt = ctx.amount != null ? `${ctx.amount} BDT` : "an unspecified amount";
  const cp = ctx.counterparty ? ` to ${ctx.counterparty}` : "";
  const id = ctx.matchedId ?? "no specific transaction";

  if (ctx.caseType === "phishing_or_social_engineering") {
    return "Customer reports a suspicious call/message attempting to obtain credentials (PIN/OTP/password). Likely social engineering; treat as a fraud safety report.";
  }
  if (ctx.vague) {
    return "Customer reports a vague concern about their money without specifying a transaction, amount, or issue. Insufficient detail to identify any relevant transaction.";
  }
  if (ctx.ambiguous) {
    return `Customer's complaint matches multiple transactions of ${amt}. The correct transaction cannot be determined from the provided history without further detail.`;
  }

  switch (ctx.caseType) {
    case "wrong_transfer":
      return ctx.verdict === "inconsistent"
        ? `Customer claims ${id} (${amt}${cp}) was a wrong transfer, but the history shows repeated prior transfers to the same counterparty, suggesting an established recipient.`
        : `Customer reports sending ${amt}${cp} via ${id}, which they now believe went to the wrong recipient.`;
    case "payment_failed":
      return `Customer attempted a ${amt} payment (${id}) which failed, but reports the balance was deducted. Requires payments operations investigation.`;
    case "duplicate_payment":
      return `Customer reports a duplicate payment. Two matching ${amt} payments${cp} appear close together; ${id} is likely the duplicate.`;
    case "refund_request":
      return `Customer requests a refund of ${amt} for ${id} (merchant payment). Not a service failure; subject to merchant policy.`;
    case "agent_cash_in_issue":
      return `Customer reports a ${amt} agent cash-in (${id}) not reflected in their balance. Transaction status is ${ctx.txnStatus ?? "unconfirmed"}.`;
    case "merchant_settlement_delay":
      return `Merchant reports a ${amt} settlement (${id}) delayed beyond the expected window. Settlement status is ${ctx.txnStatus ?? "unconfirmed"}.`;
    case "other":
    default:
      return `Customer raised a concern referencing ${id}. No clear single issue type was determined from the complaint and history.`;
  }
}

// ---------------------------------------------------------------------------
// recommended_next_action (English — operational step for the agent)
// ---------------------------------------------------------------------------
export function buildNextAction(ctx: TextContext): string {
  const id = ctx.matchedId ?? "the relevant transaction";

  if (ctx.caseType === "phishing_or_social_engineering") {
    return "Escalate to the fraud_risk team immediately. Reassure the customer that we never ask for OTP/PIN, and log the reported contact for fraud pattern analysis. Do not attempt to verify the caller.";
  }
  if (ctx.vague) {
    return "Reply to the customer asking for specific details: which transaction, what amount, what went wrong, and the approximate time.";
  }
  if (ctx.ambiguous) {
    return "Ask the customer for the disambiguating detail (e.g., the recipient's number) to identify the correct transaction. Do not initiate a dispute until the transaction is confirmed.";
  }

  switch (ctx.caseType) {
    case "wrong_transfer":
      return ctx.verdict === "inconsistent"
        ? `Flag for human review. Verify with the customer whether ${id} was genuinely a wrong transfer given the established pattern with this recipient.`
        : `Verify ${id} details with the customer and initiate the wrong-transfer dispute workflow per policy.`;
    case "payment_failed":
      return `Investigate the ledger status of ${id}. If the balance was deducted on a failed payment, initiate the automatic reversal flow within standard SLA.`;
    case "duplicate_payment":
      return `Verify the duplicate with payments_ops. If the biller confirms only one payment was received, initiate reversal of ${id}.`;
    case "refund_request":
      return "Inform the customer that refund eligibility depends on the merchant's own policy and guide them on contacting the merchant. Do not promise a refund.";
    case "agent_cash_in_issue":
      return `Investigate the pending status of ${id} with agent operations. Confirm the settlement state and resolve within the standard cash-in SLA.`;
    case "merchant_settlement_delay":
      return `Route to merchant_operations to verify the settlement batch status for ${id}. If delayed, communicate a revised ETA to the merchant.`;
    case "other":
    default:
      return "Review the customer's concern and request any missing details needed to identify the relevant transaction before taking action.";
  }
}
