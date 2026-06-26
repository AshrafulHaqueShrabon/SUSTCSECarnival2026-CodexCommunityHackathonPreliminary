# RUNBOOK — QueueStorm Investigator

A copy‑paste runbook to (A) run the service locally and (B) redeploy it. No prior context
needed.

---

## A. Run locally (from a clean checkout)

Prerequisites: **Node.js 18.18+** (tested on Node 24) and npm.

```bash
# 1. install dependencies
npm install

# 2. build the production bundle
npm run build

# 3. start the server (listens on http://localhost:3000)
npm run start
```

In a second terminal, verify the two endpoints:

```bash
# health check — must print {"status":"ok"}
curl -s http://localhost:3000/health

# analyze a ticket
curl -s -X POST http://localhost:3000/analyze-ticket \
  -H "Content-Type: application/json" \
  -d '{
    "ticket_id": "TKT-001",
    "complaint": "I sent 5000 taka to a wrong number around 2pm today.",
    "transaction_history": [
      {"transaction_id":"TXN-9101","timestamp":"2026-04-14T14:08:22Z","type":"transfer","amount":5000,"counterparty":"+8801719876543","status":"completed"}
    ]
  }'
```

### Run the public sample test pack

With the server running (step 3 above) in one terminal:

```bash
npm run test:samples
```

This POSTs all 10 cases from `samples/SUST_Preli_Sample_Cases.json`, prints a PASS/FAIL table
comparing `relevant_transaction_id`, `evidence_verdict`, `case_type`, `department`, severity, and
reply safety, and writes the first response to `sample_output.json`. Expected result:
**`10/10 cases passed.`**

> Point the tests at a different base URL with `BASE_URL=https://your-app.vercel.app npm run test:samples`.

### Optional: enable the LLM polish layer

The service works without this. To turn it on locally:

```bash
cp .env.example .env.local
# then edit .env.local and set:
#   OPENROUTER_API_KEY=sk-or-...your real key...
#   OPENROUTER_MODEL=qwen/qwen3-coder:free
```

`.env.local` is gitignored and never committed. If the key is absent or invalid, the service
silently uses the rules‑only engine.

### Local development (hot reload)

```bash
npm run dev      # http://localhost:3000
```

---

## B. Redeploy on Vercel (free Hobby plan)

1. Ensure the code is on GitHub and `.gitignore` excludes `node_modules`, `.next`, and all
   `.env*` files (it does).
2. **vercel.com → Add New… → Project → Import Git Repository** → pick this repo.
3. Framework is auto‑detected as **Next.js**; keep the default Build & Output settings.
4. (Optional) **Settings → Environment Variables** → add `OPENROUTER_API_KEY` and
   `OPENROUTER_MODEL` (`qwen/qwen3-coder:free`). Skip this to deploy rules‑only.
5. **Deploy.** After it finishes, the judge endpoints are:
   - `GET  https://<your-project>.vercel.app/health`
   - `POST https://<your-project>.vercel.app/analyze-ticket`
6. Smoke‑test the live URL:
   ```bash
   curl -s https://<your-project>.vercel.app/health
   ```

### Redeploy after a code change

Push to the connected branch and Vercel auto‑builds, **or** click **Redeploy** on the latest
deployment in the Vercel dashboard.

---

## C. Troubleshooting

| Symptom                                   | Fix                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `404` on `/health` or `/analyze-ticket`   | Confirm the routes are at the **root** (`app/health`, `app/analyze-ticket`), not under `/api`. |
| Port 3000 already in use                  | Stop the other process, or run `PORT=3001 npm run start`.                  |
| `test:samples` says server not responding | Start the server first (`npm run start`) in another terminal.             |
| Timeouts when the LLM is on               | The 12 s timeout + rules fallback guarantee a response; unset `OPENROUTER_API_KEY` to disable the LLM. |
| Worried about secrets                     | No secrets are in the repo. Keys live only in `.env.local` (gitignored) or Vercel env vars. |

---

## D. Project layout

```
app/
  layout.tsx              root layout
  page.tsx                one-line landing page (so / is not a 404)
  health/route.ts         GET /health  -> {"status":"ok"}
  analyze-ticket/route.ts POST /analyze-ticket (runtime=nodejs, maxDuration=60)
lib/
  validate.ts             Layer 1 — input validation (400/422)
  engine.ts               Layer 2 — deterministic reasoning engine (primary brain)
  extract.ts              Layer 2 — signal extraction (EN + Bangla)
  templates.ts            Layer 2 — safe EN/BN reply/summary/next-action templates
  llm.ts                  Layer 3 — optional OpenRouter enhancement (12s timeout)
  safety.ts               Layer 4 — safety filter (credentials/refund/contacts)
  schema.ts               Layer 5 — types, enums, schema guarantor
  analyze.ts              orchestrates layers 2→5
samples/                  copy of the public sample cases
scripts/test-samples.mjs  the npm run test:samples harness
sample_output.json        a real response generated from sample case #1
```
