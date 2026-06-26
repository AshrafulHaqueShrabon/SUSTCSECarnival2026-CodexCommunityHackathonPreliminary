// Layer 2 (part a) — Signal extraction from the free-text complaint.
// Works on English AND Bangla (and mixed "Banglish"). No external libraries.

import type { Language } from "./schema";

export interface Signals {
  language: Language;
  amounts: number[]; // numeric amounts mentioned, normalized to ASCII digits
  phones: string[]; // normalized phone digit-strings found in the complaint
  mentionsAgent: boolean;
  mentionsMerchant: boolean;
  mentionsBiller: boolean;
  // case-detection keyword flags
  kwPhishing: boolean;
  kwDuplicate: boolean;
  kwFailed: boolean;
  kwDeducted: boolean;
  kwRefund: boolean;
  kwCashIn: boolean;
  kwSettlement: boolean;
  kwWrong: boolean;
  kwTransfer: boolean;
  kwPayment: boolean;
  kwReverse: boolean;
  // time hints (used for summaries / tie-breaking)
  mentionsToday: boolean;
  mentionsYesterday: boolean;
  mentionsMorning: boolean;
  hasSpecificReference: boolean; // any amount, phone, or txn id reference present
  txnIdMentions: string[];
}

const BENGALI_DIGITS: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

/** Convert any Bengali digits in a string to ASCII digits. */
export function normalizeDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    out += BENGALI_DIGITS[ch] ?? ch;
  }
  return out;
}

const BENGALI_RANGE = /[ঀ-৿]/;

/** Detect the complaint language. Honors an explicit request language when valid. */
export function detectLanguage(complaint: string, requested?: string): Language {
  if (requested === "en" || requested === "bn" || requested === "mixed") {
    return requested;
  }
  const hasBengali = BENGALI_RANGE.test(complaint);
  const latinLetters = (complaint.match(/[A-Za-z]/g) || []).length;
  const bengaliLetters = (complaint.match(/[ঀ-৿]/g) || []).length;
  if (hasBengali && latinLetters >= 6 && bengaliLetters >= 4) return "mixed";
  if (hasBengali) return "bn";
  return "en";
}

/** Any of the given substrings present (case-insensitive)? */
function has(haystack: string, needles: string[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

/**
 * Extract amounts. We normalize Bengali digits first, then pull integer/decimal numbers.
 * Phone numbers are stripped out beforehand so they are never mistaken for amounts.
 */
function extractAmounts(normalized: string, phones: string[]): number[] {
  let scrubbed = normalized;
  for (const p of phones) {
    // remove both the raw and +88-prefixed forms so the digits don't leak into amounts
    scrubbed = scrubbed.split(p).join(" ");
  }
  // remove any remaining long digit runs (>= 8 digits) — those are identifiers, not amounts
  scrubbed = scrubbed.replace(/\d{8,}/g, " ");
  const matches = scrubbed.match(/\d+(?:[.,]\d+)?/g) || [];
  const amounts: number[] = [];
  for (const m of matches) {
    const n = Number(m.replace(/,/g, ""));
    if (Number.isFinite(n) && n > 0) amounts.push(n);
  }
  return amounts;
}

/**
 * Extract phone-like numbers. Bangladesh mobile numbers are 11 digits starting 01,
 * optionally with +88 / 88 country prefix. We return normalized "local" 11-digit forms
 * plus the raw digit run, to make matching against counterparties robust.
 */
function extractPhones(normalized: string): string[] {
  const found = new Set<string>();
  const re = /(?:\+?88)?0?1\d{8,9}/g;
  const matches = normalized.match(re) || [];
  for (const raw of matches) {
    const digits = raw.replace(/\D/g, "");
    found.add(digits);
    // local 11-digit form (01XXXXXXXXX)
    const idx = digits.indexOf("01");
    if (idx >= 0) {
      const local = digits.slice(idx);
      if (local.length >= 11) found.add(local.slice(0, 11));
    }
  }
  return Array.from(found);
}

export function extractSignals(complaint: string, requested?: string): Signals {
  const language = detectLanguage(complaint, requested);
  const normalized = normalizeDigits(complaint);
  const lower = normalized.toLowerCase();

  const phones = extractPhones(normalized);
  const amounts = extractAmounts(normalized, phones);

  const txnIdMentions = (normalized.match(/\bTXN[-\s]?\d+/gi) || []).map((s) =>
    s.toUpperCase().replace(/\s+/g, "-")
  );

  // --- keyword flags (English + Bangla) ---
  // Phishing is detected from credential terms (OTP/CVV) or scam words, OR a
  // "someone contacted me" context combined with a request for PIN/password.
  // This avoids over-flagging generic "fraud"/"suspicious" mentions on real disputes.
  const hasOtp =
    has(lower, ["otp", "one time password", "one-time password", "verification code", "security code"]) ||
    has(normalized, ["ওটিপি"]);
  const hasCvv = has(lower, ["cvv", "card number", "full card", "card pin"]);
  const hasScamWord =
    has(lower, ["scam", "phishing", "fake call", "fraud call", "prize", "lottery", "won a prize"]) ||
    has(normalized, ["প্রতারণা", "প্রতারক", "লটারি", "পুরস্কার", "প্রাইজ"]);
  const hasPinPwdWord =
    has(lower, ["pin", "password", "passcode"]) || has(normalized, ["পিন", "পাসওয়ার্ড"]);
  const hasContactContext =
    has(lower, [
      "called me",
      "got a call",
      "someone called",
      "a call from",
      "received a call",
      "phone call",
      "sms",
      "message saying",
      "text saying",
      "claiming to be",
      "claim to be",
      "claims to be",
      "pretending",
    ]) ||
    has(normalized, ["কল দিয়েছে", "ফোন দিয়েছে", "কল করে", "এসএমএস", "ম্যাসেজ", "দাবি কর"]);
  const hasAskedContext =
    has(lower, [
      "asked for",
      "asked me",
      "asking for",
      "asking me",
      "wants my",
      "want my",
      "share my",
      "share your",
      "give my",
      "provide my",
      "tell them my",
      "tell me your",
      "demanded",
      "to enter my",
      "to enter your",
      "enter your",
    ]) || has(normalized, ["চাইছে", "চেয়েছে", "চাইল", "জানতে চ", "শেয়ার করতে বল"]);
  // Phishing requires a credential/scam term WITH a "someone contacted/asked" context.
  // A bare mention of OTP/PIN (e.g. "I didn't receive my OTP") is NOT treated as phishing.
  const kwPhishing =
    hasScamWord ||
    ((hasOtp || hasCvv || hasPinPwdWord) && (hasContactContext || hasAskedContext)) ||
    (hasContactContext && hasAskedContext);

  const kwDuplicate =
    has(lower, [
      "twice",
      "double",
      "duplicate",
      "two times",
      "2 times",
      "deducted twice",
      "charged twice",
      "again deducted",
    ]) || has(normalized, ["দুইবার", "দুবার", "ডাবল", "দুই বার"]);

  const kwFailed =
    has(lower, ["failed", "fail", "unsuccessful", "did not go through", "didn't go through"]) ||
    has(normalized, ["ব্যর্থ", "ফেইল", "হয়নি", "হয় নি"]);

  const kwDeducted =
    has(lower, ["deducted", "deduct", "cut from", "balance", "taken from", "debited"]) ||
    has(normalized, ["কেটে", "কাটা", "ব্যালেন্স", "কমে গেছে"]);

  const kwRefund =
    has(lower, [
      "refund",
      "return my money",
      "return the money",
      "money back",
      "changed my mind",
      "don't want",
      "do not want",
      "dont want",
      "cancel",
    ]) || has(normalized, ["রিফান্ড", "ফেরত", "ফিরিয়ে", "ফেরৎ"]);

  const kwCashIn =
    has(lower, ["cash in", "cash-in", "cashin", "deposit", "deposited"]) ||
    has(normalized, ["ক্যাশ ইন", "ক্যাশইন", "জমা", "ক্যাশ-ইন"]);

  const kwSettlement =
    has(lower, ["settlement", "settle", "settled", "payout", "disbursement"]) ||
    has(normalized, ["সেটেলমেন্ট", "সেটেল", "পরিশোধ"]);

  const kwWrong =
    has(lower, [
      "wrong number",
      "wrong person",
      "wrong recipient",
      "wrong account",
      "by mistake",
      "by accident",
      "mistakenly",
      "wrongly",
      "sent to wrong",
      "didn't get it",
      "did not get it",
      "didn't receive",
      "did not receive",
      "hasn't received",
      "did not get",
    ]) ||
    has(normalized, ["ভুল নম্বর", "ভুল মানুষ", "ভুল", "ভুলে", "পায়নি", "পাইনি", "পায় নি"]);

  const kwTransfer =
    has(lower, ["transfer", "transferred", "sent", "send money", "send to"]) ||
    has(normalized, ["পাঠিয়েছি", "পাঠ", "ট্রান্সফার", "পাঠালাম", "সেন্ড"]);

  const kwPayment =
    has(lower, ["payment", "paid", "pay ", "bill", "recharge", "purchase"]) ||
    has(normalized, ["পেমেন্ট", "পরিশোধ", "বিল", "রিচার্জ", "পে করেছি"]);

  const kwReverse =
    has(lower, ["reverse", "reversal", "undo", "cancel the transaction"]) ||
    has(normalized, ["রিভার্স", "বাতিল", "ফিরিয়ে"]);

  const mentionsAgent =
    has(lower, ["agent"]) || has(normalized, ["এজেন্ট"]);
  const mentionsMerchant =
    has(lower, ["merchant", "shop", "store", "seller"]) ||
    has(normalized, ["মার্চেন্ট", "দোকান", "বিক্রেতা"]);
  const mentionsBiller =
    has(lower, ["biller", "electricity", "gas bill", "water bill", "utility", "desco", "wasa", "palli", "nesco"]) ||
    has(normalized, ["বিদ্যুৎ", "বিল"]);

  const mentionsToday =
    has(lower, ["today", "just now", "a while ago"]) || has(normalized, ["আজ", "এইমাত্র"]);
  const mentionsYesterday =
    has(lower, ["yesterday"]) || has(normalized, ["গতকাল", "কাল"]);
  const mentionsMorning =
    has(lower, ["morning", "this morning"]) || has(normalized, ["সকাল", "সকালে"]);

  const hasSpecificReference =
    amounts.length > 0 || phones.length > 0 || txnIdMentions.length > 0;

  return {
    language,
    amounts,
    phones,
    mentionsAgent,
    mentionsMerchant,
    mentionsBiller,
    kwPhishing,
    kwDuplicate,
    kwFailed,
    kwDeducted,
    kwRefund,
    kwCashIn,
    kwSettlement,
    kwWrong,
    kwTransfer,
    kwPayment,
    kwReverse,
    mentionsToday,
    mentionsYesterday,
    mentionsMorning,
    hasSpecificReference,
    txnIdMentions,
  };
}
