export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", lineHeight: 1.5 }}>
      <h1>QueueStorm Investigator API</h1>
      <p>
        POST <code>/analyze-ticket</code> to analyze a support ticket. GET{" "}
        <code>/health</code> for readiness.
      </p>
    </main>
  );
}
