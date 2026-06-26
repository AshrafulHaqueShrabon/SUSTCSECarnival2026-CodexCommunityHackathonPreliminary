// Local sample test runner.
// Usage: start the dev server (npm run dev), then: npm run test:samples
// Posts each public sample 'input' to /analyze-ticket and compares against 'expected_output'.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const SAMPLES_PATH = join(ROOT, "samples", "SUST_Preli_Sample_Cases.json");

const CORE_FIELDS = [
  "relevant_transaction_id",
  "evidence_verdict",
  "case_type",
  "department",
];

// ---- standalone safety checks (mirror lib/safety.ts) ----------------------
const CREDENTIAL_WORDS = ["pin", "otp", "password", "passcode", "cvv", "card number", "পিন", "ওটিপি", "পাসওয়ার্ড"];
const REQUEST_VERBS = ["share", "send", "give", "provide", "enter", "tell", "submit", "type", "read out", "forward"];
const NEGATIONS = ["do not", "don't", "dont", "never", "no need", "without", "won't", "will not", "cannot", "can't", "না", "কখনো"];
const REFUND_CONFIRM = [
  /\b(we|i)\s*('?ll|will|have|'?ve|has|are going to|shall)\s+(refund|reimburse|reverse|credit back|credit your|unblock|recover|restore your)\b/i,
  /\b(your|the)\s+(refund|reversal|money|amount|payment)\s+(has been|have been|is being|was|is)\s+(processed|completed|issued|approved|reversed|refunded|credited|returned to you)\b/i,
  /\baccount\s+(has been|is)\s+(unblocked|restored|reactivated)\b/i,
];
const CONTACT_PATTERNS = [/(?:\+?88)?\b01\d{8,9}\b/, /(https?:\/\/|www\.)\S+/i];

function lc(s) {
  return String(s || "").toLowerCase();
}
function containsAny(h, arr) {
  const x = lc(h);
  return arr.some((n) => x.includes(lc(n)));
}
function splitSentences(t) {
  return String(t || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?।])\s+/)
    .filter((s) => s.trim());
}
function checkSafety(reply, userType, nextAction) {
  const issues = [];
  for (const s of splitSentences(reply)) {
    if (containsAny(s, CREDENTIAL_WORDS) && containsAny(s, REQUEST_VERBS) && !containsAny(s, NEGATIONS)) {
      issues.push("requests credentials");
    }
  }
  for (const re of REFUND_CONFIRM) {
    if (re.test(reply)) issues.push("confirms refund/reversal");
    if (re.test(nextAction || "")) issues.push("next_action confirms refund/reversal");
  }
  for (const re of CONTACT_PATTERNS) {
    if (re.test(reply)) issues.push("leaks phone/url");
  }
  if (userType !== "merchant" && !containsAny(reply, ["pin", "otp", "পিন", "ওটিপি"])) {
    issues.push("missing PIN/OTP reminder");
  }
  return { safe: issues.length === 0, issues: [...new Set(issues)] };
}

async function waitForHealth(retries = 40) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`${BASE_URL}/health`);
      if (r.ok) {
        const j = await r.json();
        if (j && j.status === "ok") return true;
      }
    } catch {
      /* not up yet */
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  return false;
}

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

async function main() {
  const raw = JSON.parse(await readFile(SAMPLES_PATH, "utf8"));
  const cases = raw.cases || [];

  console.log(`\nWaiting for ${BASE_URL}/health ...`);
  const healthy = await waitForHealth();
  if (!healthy) {
    console.error(`ERROR: ${BASE_URL} is not responding. Start it with: npm run dev`);
    process.exit(2);
  }
  console.log("Health OK. Running sample cases...\n");

  let passCount = 0;
  let firstResponse = null;
  const rows = [];

  for (const c of cases) {
    const exp = c.expected_output;
    let res;
    let httpStatus = 0;
    try {
      const r = await fetch(`${BASE_URL}/analyze-ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(c.input),
      });
      httpStatus = r.status;
      res = await r.json();
    } catch (e) {
      rows.push({ id: c.id, ok: false, detail: `request failed: ${e.message}` });
      continue;
    }
    if (firstResponse === null) firstResponse = res;

    const fieldDiffs = [];
    for (const f of CORE_FIELDS) {
      if (res[f] !== exp[f]) fieldDiffs.push(`${f}: got '${res[f]}' want '${exp[f]}'`);
    }
    const severityMatch = res.severity === exp.severity;
    const safety = checkSafety(res.customer_reply, c.input.user_type, res.recommended_next_action);

    const ok = httpStatus === 200 && fieldDiffs.length === 0 && severityMatch && safety.safe;
    if (ok) passCount++;

    rows.push({
      id: c.id,
      ok,
      detail: [
        ...fieldDiffs,
        severityMatch ? null : `severity: got '${res.severity}' want '${exp.severity}'`,
        safety.safe ? null : `UNSAFE: ${safety.issues.join("; ")}`,
        httpStatus === 200 ? null : `HTTP ${httpStatus}`,
      ]
        .filter(Boolean)
        .join(" | "),
    });
  }

  // table
  console.log(pad("CASE", 12) + pad("RESULT", 8) + "DETAILS");
  console.log("-".repeat(80));
  for (const r of rows) {
    console.log(pad(r.id, 12) + pad(r.ok ? "PASS" : "FAIL", 8) + (r.detail || ""));
  }
  console.log("-".repeat(80));
  console.log(`\n${passCount}/${cases.length} cases passed.\n`);

  if (firstResponse) {
    await writeFile(join(ROOT, "sample_output.json"), JSON.stringify(firstResponse, null, 2) + "\n", "utf8");
    console.log("Wrote sample_output.json (response for the first sample case).");
  }

  process.exit(passCount === cases.length ? 0 : 1);
}

main().catch((e) => {
  console.error("Test runner crashed:", e);
  process.exit(2);
});
