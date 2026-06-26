// POST /analyze-ticket — the main endpoint.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // Hobby plan allows up to 60s; default is only 10s

import { analyzeTicket } from "@/lib/analyze";
import { validateBody } from "@/lib/validate";

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  // 1) Parse JSON defensively — malformed JSON → 400.
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Malformed JSON in request body.", 400);
  }

  // 2) Validate required fields — missing → 400, empty complaint → 422.
  const validation = validateBody(body);
  if (!validation.ok) {
    return jsonError(validation.message, validation.status);
  }

  // 3) Analyze. Any unexpected internal error → 500 (non-sensitive message).
  try {
    const result = await analyzeTicket(validation.request);
    return Response.json(result, {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return jsonError("Internal error while analyzing the ticket.", 500);
  }
}
