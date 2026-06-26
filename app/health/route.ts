// GET /health — must respond instantly, do NO LLM call, and work with no env vars set.
// The judge harness hits this first to confirm readiness.

export const dynamic = "force-static";

export function GET() {
  return Response.json({ status: "ok" }, { status: 200 });
}
