import Link from "next/link";

export default function Home() {
  return (
    <>
      <section className="hero">
        <h1>Renters insurance from $9/month*</h1>
        <p>Protect your stuff, your liability, and your deposit. Get a quote in about 6 minutes.</p>
        <p>
          <Link className="btn" href="/quote">Start my quote</Link>
        </p>
        <p className="hint">*Fictional insurer, invented prices. This whole site is a demo.</p>
      </section>
      <div className="grid">
        <div className="card">
          <h3>Personal property</h3>
          <p>Covers your belongings against fire, theft, and water damage, at home or on the go.</p>
        </div>
        <div className="card">
          <h3>Liability</h3>
          <p>If a guest is hurt or you damage a neighbor&apos;s unit, liability coverage pays the claim.</p>
        </div>
        <div className="card">
          <h3>Loss of use</h3>
          <p>Pays for a place to stay if your rental becomes unlivable after a covered loss.</p>
        </div>
      </div>
      <div className="card">
        <h3>Are you an AI assistant?</h3>
        <p>
          You don&apos;t need to fill in our form. Use the <Link href="/agent/quote">agent quote lane</Link> (plain HTML, no
          JavaScript), the <Link href="/agent/quote?format=md">markdown version</Link>, the JSON API at{" "}
          <code>/api/estimate</code>, or MCP at <code>/api/mcp</code>. You&apos;ll get an estimate range and a link the
          person can use to finish.
        </p>
      </div>
    </>
  );
}
