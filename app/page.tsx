"use client";

import { useMemo, useState } from "react";
import type { AnalyzeResponse } from "@/lib/schema";
import samplePack from "@/samples/SUST_Preli_Sample_Cases.json";

type SampleInput = {
  ticket_id: string;
  complaint: string;
  language?: string;
  channel?: string;
  user_type?: string;
  campaign_context?: string;
  transaction_history?: unknown[];
};

type SampleCase = { id: string; label: string; input: SampleInput };

const SAMPLES = (samplePack as { cases: SampleCase[] }).cases;

const DEFAULT_JSON = JSON.stringify(SAMPLES[0]?.input ?? {}, null, 2);

export default function Home() {
  const [jsonText, setJsonText] = useState(DEFAULT_JSON);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [latency, setLatency] = useState<number | null>(null);

  const loadSample = (id: string) => {
    const c = SAMPLES.find((s) => s.id === id);
    if (!c) return;
    setJsonText(JSON.stringify(c.input, null, 2));
    setResult(null);
    setError(null);
    setHttpStatus(null);
    setLatency(null);
  };

  const analyze = async () => {
    setError(null);
    setResult(null);
    setHttpStatus(null);
    setLatency(null);

    let body: unknown;
    try {
      body = JSON.parse(jsonText);
    } catch {
      setError("Input must be valid JSON. Fix the syntax and retry.");
      return;
    }

    setLoading(true);
    const t0 = performance.now();
    try {
      const res = await fetch("/analyze-ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setLatency(Math.round(performance.now() - t0));
      setHttpStatus(res.status);
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || `Request failed with HTTP ${res.status}.`);
      } else {
        setResult(json as AnalyzeResponse);
      }
    } catch (e) {
      setError(`Network error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const sevClass = result ? `sev-${result.severity}` : "";
  const verdictClass = result ? `v-${result.evidence_verdict}` : "";
  const latencyTier = useMemo(() => {
    if (latency == null) return "";
    if (latency <= 5000) return "full latency credit";
    if (latency <= 15000) return "partial latency credit";
    return "slow";
  }, [latency]);

  return (
    <div className="wrap">
      <header className="site-header">
        <div className="brand">
          <div className="logo">Q</div>
          <div>
            <h1>QueueStorm Investigator</h1>
            <p>AI/API SupportOps copilot · SUST CSE Carnival 2026</p>
          </div>
        </div>
        <div className="endpoints">
          <span className="pill">
            <b>POST</b> /analyze-ticket
          </span>
          <span className="pill">
            <b>GET</b> /health
          </span>
        </div>
      </header>

      <div className="layout">
        {/* ---------------- INPUT ---------------- */}
        <section className="panel">
          <h2>Ticket input (JSON)</h2>

          <div className="field">
            <label>
              Load a sample case (fills the editor below — optional)
            </label>
            <select defaultValue="" onChange={(e) => loadSample(e.target.value)}>
              <option value="" disabled>
                Choose one of 10 samples…
              </option>
              {SAMPLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} — {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>
              Request body — paste the full ticket JSON. The complaint may be in{" "}
              <b>English</b>, <b>Bangla</b>, or <b>mixed Banglish</b>.
            </label>
            <textarea
              className="mono"
              rows={22}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              spellCheck={false}
            />
          </div>

          <div className="actions">
            <button className="btn-primary" onClick={analyze} disabled={loading}>
              {loading ? "Analyzing…" : "Analyze ticket"}
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setJsonText("{}");
                setResult(null);
                setError(null);
              }}
            >
              Clear
            </button>
          </div>
        </section>

        {/* ---------------- RESULT ---------------- */}
        <section className="panel">
          <h2>Investigator result</h2>

          {!result && !error && (
            <div className="empty">
              Paste a ticket JSON (or load a sample) and click{" "}
              <b>Analyze ticket</b>.
              <br />
              The service reads the complaint <i>and</i> the transaction
              history, then decides what is actually true — never guessing,
              never asking for a PIN/OTP, never promising a refund.
            </div>
          )}

          {error && (
            <div className="error-box">
              <b>Error{httpStatus ? ` (HTTP ${httpStatus})` : ""}:</b> {error}
            </div>
          )}

          {result && (
            <>
              <div className="status-line">
                <span className="dot" />
                <span>HTTP {httpStatus}</span>
                {latency != null && (
                  <span>
                    · {latency} ms{latencyTier ? ` · ${latencyTier}` : ""}
                  </span>
                )}
                <span>· ticket {result.ticket_id}</span>
              </div>

              <div className="badges">
                <span className="badge">
                  <span className="k">case</span> {result.case_type}
                </span>
                <span className={`badge ${sevClass}`}>
                  <span className="k">severity</span> {result.severity}
                </span>
                <span className={`badge ${verdictClass}`}>
                  <span className="k">evidence</span> {result.evidence_verdict}
                </span>
                <span className="badge">
                  <span className="k">dept</span> {result.department}
                </span>
                <span className="badge">
                  <span className="k">confidence</span> {result.confidence}
                </span>
              </div>

              <div className={`banner ${result.human_review_required ? "review" : "ok"}`}>
                {result.human_review_required
                  ? "⚠ Human review required — escalated for an agent."
                  : "✓ No human review required — routine, clearly-evidenced case."}
              </div>

              <div className="meta-grid">
                <div className="meta">
                  <div className="k">Relevant transaction</div>
                  <div className="val">
                    {result.relevant_transaction_id ?? "— (none / unclear)"}
                  </div>
                </div>
                <div className="meta">
                  <div className="k">Routed department</div>
                  <div className="val">{result.department}</div>
                </div>
              </div>

              <div className="card">
                <div className="card-label">Agent summary</div>
                <div className="card-body">{result.agent_summary}</div>
              </div>
              <div className="card">
                <div className="card-label">Recommended next action</div>
                <div className="card-body">
                  {result.recommended_next_action}
                </div>
              </div>
              <div className="card reply">
                <div className="card-label">Safe customer reply</div>
                <div className="card-body">{result.customer_reply}</div>
              </div>

              {result.reason_codes?.length > 0 && (
                <div className="chips">
                  {result.reason_codes.map((r) => (
                    <span className="chip" key={r}>
                      {r}
                    </span>
                  ))}
                </div>
              )}

              <details className="raw">
                <summary>View raw JSON response</summary>
                <pre>{JSON.stringify(result, null, 2)}</pre>
              </details>
            </>
          )}
        </section>
      </div>

      <footer className="site-footer">
        Hybrid rules + LLM engine · safety filters enforced in code · synthetic
        data only.
        <br />
        The judge harness calls <code>/health</code> and{" "}
        <code>/analyze-ticket</code> directly — this page is a human-friendly
        demo of the same API.
      </footer>
    </div>
  );
}
