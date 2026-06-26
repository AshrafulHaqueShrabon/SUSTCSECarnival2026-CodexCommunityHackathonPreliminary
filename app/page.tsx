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

const CHANNELS = ["in_app_chat", "call_center", "email", "merchant_portal", "field_agent"];
const USER_TYPES = ["customer", "merchant", "agent", "unknown"];
const LANGS = ["auto", "en", "bn", "mixed"];

const DEFAULT_HISTORY = JSON.stringify(
  SAMPLES[0]?.input.transaction_history ?? [],
  null,
  2
);

export default function Home() {
  const [ticketId, setTicketId] = useState(SAMPLES[0]?.input.ticket_id ?? "TKT-001");
  const [complaint, setComplaint] = useState(SAMPLES[0]?.input.complaint ?? "");
  const [language, setLanguage] = useState("auto");
  const [channel, setChannel] = useState("in_app_chat");
  const [userType, setUserType] = useState("customer");
  const [campaign, setCampaign] = useState(SAMPLES[0]?.input.campaign_context ?? "");
  const [historyText, setHistoryText] = useState(DEFAULT_HISTORY);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [latency, setLatency] = useState<number | null>(null);

  const loadSample = (id: string) => {
    const c = SAMPLES.find((s) => s.id === id);
    if (!c) return;
    const i = c.input;
    setTicketId(i.ticket_id);
    setComplaint(i.complaint);
    setLanguage(i.language ?? "auto");
    setChannel(i.channel ?? "in_app_chat");
    setUserType(i.user_type ?? "customer");
    setCampaign(i.campaign_context ?? "");
    setHistoryText(JSON.stringify(i.transaction_history ?? [], null, 2));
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

    let history: unknown = [];
    if (historyText.trim()) {
      try {
        history = JSON.parse(historyText);
      } catch {
        setError("Transaction history must be valid JSON (an array). Fix it and retry.");
        return;
      }
    }

    const body: Record<string, unknown> = {
      ticket_id: ticketId,
      complaint,
      transaction_history: history,
    };
    if (language !== "auto") body.language = language;
    if (channel) body.channel = channel;
    if (userType) body.user_type = userType;
    if (campaign.trim()) body.campaign_context = campaign.trim();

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
          <h2>Ticket input</h2>

          <div className="row-2">
            <div className="field">
              <label>Ticket ID</label>
              <input value={ticketId} onChange={(e) => setTicketId(e.target.value)} />
            </div>
            <div className="field">
              <label>Load a sample case</label>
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
          </div>

          <div className="field">
            <label>Complaint (English / Bangla / mixed)</label>
            <textarea
              rows={5}
              value={complaint}
              onChange={(e) => setComplaint(e.target.value)}
              placeholder="e.g. I sent 5000 taka to a wrong number around 2pm today…"
            />
          </div>

          <div className="row">
            <div className="field">
              <label>Language</label>
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Channel</label>
              <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>User type</label>
              <select value={userType} onChange={(e) => setUserType(e.target.value)}>
                {USER_TYPES.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label>Campaign context (optional)</label>
            <input
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
              placeholder="boishakh_bonanza_day_1"
            />
          </div>

          <div className="field">
            <label>Transaction history (JSON array — may be empty)</label>
            <textarea
              className="mono"
              rows={9}
              value={historyText}
              onChange={(e) => setHistoryText(e.target.value)}
            />
          </div>

          <div className="actions">
            <button className="btn-primary" onClick={analyze} disabled={loading}>
              {loading ? "Analyzing…" : "Analyze ticket"}
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setComplaint("");
                setHistoryText("[]");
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
              Fill in a ticket (or load a sample) and click <b>Analyze ticket</b>.
              <br />
              The service reads the complaint <i>and</i> the transaction history, then decides
              what is actually true — never guessing, never asking for a PIN/OTP, never promising
              a refund.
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
                  <div className="val">{result.relevant_transaction_id ?? "— (none / unclear)"}</div>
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
                <div className="card-body">{result.recommended_next_action}</div>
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
        Hybrid rules + LLM engine · safety filters enforced in code · synthetic data only.
        <br />
        The judge harness calls <code>/health</code> and <code>/analyze-ticket</code> directly —
        this page is a human-friendly demo of the same API.
      </footer>
    </div>
  );
}
