/**
 * Landing + market list.
 *
 * TODO(E3.1): wallet provider, market list from the Verdict program.
 * TODO(E3.2): burner wallet so visitors can trade without installing Phantom.
 * TODO(E3.3): "create market" wizard with three templates.
 */
export default function Page() {
  return (
    <main style={{ maxWidth: 760, margin: "80px auto", padding: "0 24px" }}>
      <h1 style={{ fontSize: 40, marginBottom: 8 }}>Verdict</h1>
      <p style={{ fontSize: 18, color: "#555", lineHeight: 1.5 }}>
        Prediction markets whose outcome is settled by code, not by a key.
      </p>
      <p style={{ marginTop: 32, color: "#888" }}>
        Scaffold in progress — see <code>docs/04-development-plan.md</code>.
      </p>
    </main>
  );
}
