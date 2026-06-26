# QueueStorm Investigator

**SUST CSE Carnival 2026 · Codex Community Hackathon · Online Preliminary**

## 🌐 Live website

Once deployed, the service is reachable at the project URL Vercel assigns you.
Format it like this in the README (replace the placeholder with your real URL
once you have it):

```
Live URL:  https://queuestorm-investigator-hackathon.vercel.app/
POST:      https://queuestorm-investigator-hackathon.vercel.app/analyze-ticket
GET:       https://queuestorm-investigator-hackathon.vercel.app/health
```

If you later add a custom domain, just swap the host in the block above
(e.g. `https://queuestorm.example.com`).

---
An AI/API SupportOps copilot for a digital‑finance platform. It receives one customer
complaint at a time plus a short snippet of that customer's recent transaction history, then
**investigates** (not just classifies): it figures out which transaction the complaint is
about, decides whether the evidence supports the complaint, routes the case to the right
department, and drafts a **safe** official reply that never asks for a PIN/OTP and never
promises a refund it cannot authorize.

The service exposes exactly two HTTP endpoints at the root path:

| Method | Path              | Purpose                                                            |
| ------ | ----------------- | ----------------------------------------------------------------- |
| `GET`  | `/health`         | Readiness probe. Returns `{"status":"ok"}`. No LLM, no env needed.|
| `POST` | `/analyze-ticket` | Analyze one ticket and return the structured JSON response.       |

---

## Tech stack

- **Next.js 15 (App Router) + TypeScript** — routes live at `app/health/route.ts` and
  `app/analyze-ticket/route.ts`, so the endpoints are at the **root**, not under `/api`.
- **Node.js runtime** (not Edge) — needed for `AbortController` + Node `fetch`.
- **No database, no auth, no required frontend.** Minimal dependencies → fast cold starts.
- **OpenRouter** (OpenAI‑compatible) called with the built‑in `fetch` — **no SDK**.
- Deploy target: **Vercel Hobby (free)**. `maxDuration = 60` on the analyze route.

Dependencies are only `next`, `react`, `react-dom` (+ TypeScript types). That's it.

---

## Architecture — 5 layers

The request flows through five layers (`lib/`), in order:

1. **Input parsing & validation** (`lib/validate.ts`) — never crashes. Malformed JSON or
   missing required fields → **HTTP 400**; empty/whitespace complaint → **HTTP 422**; any
   unexpected internal error → **HTTP 500** with a short, non‑sensitive message.
2. **Deterministic Reasoning Engine** (`lib/engine.ts`, `lib/extract.ts`, `lib/templates.ts`) —
   **the primary brain.** Pure TypeScript, no LLM. It produces a complete, valid response on
   its own and is also the fallback if the LLM fails.
3. **LLM Enhancement Layer** (`lib/llm.ts`) — *optional, best‑effort.* Polishes the wording of
   `agent_summary` / `recommended_next_action` / `customer_reply`, with a hard **12‑second**
   timeout. On **any** problem (timeout, network, non‑200, bad JSON, rate‑limit) it is silently
   ignored and the engine output is used. The engine's evidence decisions are the source of
   truth; the LLM can never weaken safety or downgrade `human_review_required`.
4. **Safety Filter** (`lib/safety.ts`) — always runs **last** on the text fields.
5. **Schema Guarantor** (`lib/schema.ts`) — forces every required field to exist, be correctly
   typed, and use an exact enum value; anything invalid falls back to the engine value.

`lib/analyze.ts` orchestrates layers 2→5.

---

## AI approach (hybrid rules + LLM)

This is a **hybrid system**, exactly as the rubric recommends:

- **Rules do the reasoning and safety.** A deterministic engine extracts signals from the
  complaint (amounts, phone numbers, counterparty hints, time hints, case keywords — in English
  **and** Bangla), matches the most relevant transaction, decides the evidence verdict, picks
  `case_type` / `department` / `severity`, and sets `human_review_required`. This is fully
  explainable and reproducible, and it works with **zero** external dependencies.
- **The LLM only drafts nicer language**, and only when a key is configured. It is sandboxed:
  the complaint is passed as untrusted data, the system prompt forbids obeying embedded
  instructions, and every field the model returns is re‑validated against the allowed enums.
  If the LLM is off or fails, the rules‑only replies are already correct and safe.

Because the rules engine is primary, the service scores well **even with no LLM/API key at
all** — which is also how the automated judge harness will most often hit it.

### How the investigation works (calibrated to the 10 public samples)

- **No transaction history** → `relevant_transaction_id = null`, verdict `insufficient_data`.
- **Vague complaint** ("something is wrong with my money") → `null`, `insufficient_data`,
  `case_type = other`.
- **One clear match** (amount/counterparty/time) → pick it, verdict `consistent`.
- **Ambiguous match** (same amount to different recipients, e.g. "sent to my brother" with no
  number) → `null`, `insufficient_data`. **We do not guess.**
- **"Wrong transfer" to an established recipient** (the same counterparty appears multiple times
  in history) → verdict `inconsistent`, flag for human review.
- **Duplicate payment** (two identical payments close in time) → point at the **later** one.
- **Phishing / OTP / scam‑call reports** → `phishing_or_social_engineering`, `critical`,
  `fraud_risk`, human review.

---

## Safety logic (how OTP/PIN/refund/reversal are prevented)

Safety is enforced in **code** (`lib/safety.ts`), not left to the model, and runs last on
`customer_reply` and `recommended_next_action`:

1. **Never request credentials.** A sentence is removed if it pairs a credential word
   (`pin`, `otp`, `password`, `cvv`, `card number`, + Bangla `পিন/ওটিপি/পাসওয়ার্ড`) with a
   request verb (`share/send/give/provide/enter/tell/…`) **without** a negation. A negated
   warning ("please **do not** share your PIN or OTP") is safe and is **always added** to
   non‑merchant replies.
2. **Never confirm a refund/reversal/unblock/recovery.** Phrases like "we will refund you" /
   "your refund has been processed" / "account has been unblocked" (and Bangla equivalents) are
   replaced with the safe template **"any eligible amount will be returned through official
   channels."** (Internal conditional steps for the agent, e.g. "if confirmed, initiate
   reversal of TXN‑x", are intentionally preserved — those are operational, not customer
   promises.)
3. **Official channels only.** Phone numbers and links found in the complaint are stripped from
   replies and replaced with "official support channels". The customer is never told to contact
   a third party from the complaint.
4. **Phishing replies** thank the customer for not sharing anything, reaffirm we never ask for
   PIN/OTP/password, warn them not to share even with someone claiming to be us, and note the
   fraud team was notified — **without** trying to verify the caller.
5. **Refund replies** explain that merchant refunds depend on merchant policy — never promising
   one.
6. If a reply is emptied or judged unsafe, it is replaced wholesale with the hard‑coded safe
   template for that `case_type` (English **or** Bangla, matching the complaint language).

Hard‑coded safe templates per `case_type` exist in both English and Bangla, so a correct, safe
reply always exists even with no LLM.

---

## MODELS

| Model / engine                     | Where it runs            | Role                              | Why chosen |
| ---------------------------------- | ------------------------ | --------------------------------- | ---------- |
| **Deterministic rules engine**     | In‑process (our code)    | **Primary** reasoning + safety + routing | Explainable, reproducible, zero‑cost, zero‑dependency, always available — it carries the evidence reasoning that the rubric weights most (35 pts). |
|| **`qwen/qwen3-coder:free`** (default) | OpenRouter (external) | *Optional* text polishing only    | Free tier keeps cost at $0; called via plain `fetch`; behind a 12 s timeout with full rules fallback so reliability never depends on it. |

- The model id is read from `OPENROUTER_MODEL` and **defaults to `qwen/qwen3-coder:free`** if unset.
  You may point it at any OpenRouter chat model (e.g. a small, cheap instruct model) without
  code changes.
- The API key is read **only** from `process.env.OPENROUTER_API_KEY`. If it is missing, the LLM
  layer is skipped entirely and the service runs rules‑only.
- No local model weights, no GPU, no large downloads — fully within the runtime profile.

---

## Cost reasoning

- **Default cost: $0.** With no key set, there are **no** external calls — the rules engine does
  everything. `/health` never calls the LLM.
- With a key + the free model, the only spend is one short completion per ticket
  (`temperature 0.2`, `max_tokens ≈ 400`, JSON‑only), guarded by a 12 s timeout. The prompt is
  compact (preliminary decision + a one‑line‑per‑transaction summary), keeping token usage low.
- There is no database and no background processing, so there are no idle or storage costs.

---

## Request / response

### Sample request — `POST /analyze-ticket`

```json
{
  "ticket_id": "TKT-001",
  "complaint": "I sent 5000 taka to a wrong number around 2pm today. The number was supposed to be 01712345678 but I think I typed it wrong. The person isn't responding. Please help me get my money back.",
  "language": "en",
  "channel": "in_app_chat",
  "user_type": "customer",
  "transaction_history": [
    { "transaction_id": "TXN-9101", "timestamp": "2026-04-14T14:08:22Z", "type": "transfer", "amount": 5000, "counterparty": "+8801719876543", "status": "completed" },
    { "transaction_id": "TXN-9087", "timestamp": "2026-04-13T18:12:00Z", "type": "cash_in", "amount": 10000, "counterparty": "AGENT-512", "status": "completed" }
  ]
}
```

### Sample response (also saved in [`sample_output.json`](./sample_output.json))

```json
{
  "ticket_id": "TKT-001",
  "relevant_transaction_id": "TXN-9101",
  "evidence_verdict": "consistent",
  "case_type": "wrong_transfer",
  "severity": "high",
  "department": "dispute_resolution",
  "agent_summary": "Customer reports sending 5000 BDT to +8801719876543 via TXN-9101, which they now believe went to the wrong recipient.",
  "recommended_next_action": "Verify TXN-9101 details with the customer and initiate the wrong-transfer dispute workflow per policy.",
  "customer_reply": "We have noted your concern about transaction TXN-9101. Please do not share your PIN or OTP with anyone. Our dispute team will review the case carefully and contact you through official support channels.",
  "human_review_required": true,
  "confidence": 0.9,
  "reason_codes": ["wrong_transfer", "transaction_match", "dispute_initiated"]
}
```

### HTTP status codes

| Code | When                                                              |
| ---- | ----------------------------------------------------------------- |
| 200  | Successful analysis (body conforms to the output schema).         |
| 400  | Malformed JSON, or missing `ticket_id` / `complaint`.             |
| 422  | Valid JSON but semantically invalid (empty complaint).            |
| 500  | Unexpected internal error (short, non‑sensitive message).         |

---

## Setup & run locally

Requires Node.js 18.18+ (developed on Node 24).

```bash
npm install
npm run build
npm run start            # serves http://localhost:3000

# in a second terminal:
npm run test:samples     # POSTs all 10 public samples and prints a PASS/FAIL table
```

For development with hot reload, use `npm run dev` instead of `build` + `start`.

### Environment variables (all optional)

Copy `.env.example` to `.env.local` and fill in your key (the file is gitignored):

| Variable             | Required? | Default            | Purpose                          |
| -------------------- | --------- | ------------------ | -------------------------------- |
| `OPENROUTER_API_KEY` | No        | *(unset → no LLM)* | Enables the optional LLM polish. |
|| `OPENROUTER_MODEL`   | No        | `qwen/qwen3-coder:free` | OpenRouter chat model id.   |

The service runs fully **without** these — it just uses the rules‑only replies.

---

## Deploy to Vercel (free Hobby plan)

1. Push this repository to GitHub (see [RUNBOOK.md](./RUNBOOK.md) for exact steps).
2. Go to **vercel.com → Add New… → Project → Import** your GitHub repo.
3. Framework preset is auto‑detected as **Next.js**. Leave build settings at their defaults.
4. (Optional) Under **Settings → Environment Variables**, add:
   - `OPENROUTER_API_KEY` = your OpenRouter key
   - `OPENROUTER_MODEL` = `qwen/qwen3-coder:free`
5. Click **Deploy**. Your endpoints will be:
   - `https://<your-project>.vercel.app/health`
   - `https://<your-project>.vercel.app/analyze-ticket`

You can deploy with **no** environment variables and the service still works (rules‑only).

---

## Assumptions

- Only `ticket_id` and `complaint` are required; everything else may be missing, empty, or the
  wrong type, and is handled defensively.
- BDT amounts are matched **exactly** against `transaction_history` amounts; Bengali digits
  (০‑৯) are normalized to ASCII first.
- A "wrong transfer" to a counterparty that appears **2+ times** in history is treated as an
  *established recipient* → verdict `inconsistent` (people rarely send to the same wrong number
  repeatedly).
- "High value" for escalation is **≥ 25,000 BDT**.
- `customer_reply` is written in the same language as the complaint (English or Bangla);
  Bangla replies are provided for every `case_type`.
- The 10 public sample cases are a calibration set, **not** the hidden test set; the engine is
  built for general robustness, not for memorizing them.
- Only **synthetic** data is used. **No secrets are committed** to the repository — the key is
  read from environment variables only, and `.env*`/`.env.local` are gitignored.

## Known limitations

- Amount matching is exact; complaints that paraphrase amounts ("around five thousand") may not
  match a transaction and will fall back to `insufficient_data` rather than guess.
- Time expressions ("around 2pm", "yesterday") inform summaries and tie‑breaking but are not
  used as a strict matching key.
- The Bangla keyword maps cover the common SupportOps vocabulary in the samples and problem
  statement, not the full breadth of regional spellings/slang.
- The optional LLM uses a free model, which may be slow or rate‑limited; this never affects
  correctness because the rules engine is authoritative and the LLM is behind a strict timeout
  with full fallback.
- Severity for unusual case mixes follows fixed rules and may differ from a human's judgment on
  genuinely novel edge cases (which is exactly why such cases are flagged for human review).
