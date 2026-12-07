import type { Metadata } from "next";
import Link from "next/link";
import { listEvents, storageMode, type AxEvent } from "@/lib/store";
import { currentVerdict } from "@/lib/verdict";

export const metadata: Metadata = { title: "How this demo works" };
export const dynamic = "force-dynamic";

const FUNNEL: AxEvent["type"][] = ["estimate_served", "resume_link_issued", "resume_opened", "consent_given", "lead_submitted"];

export default async function DemoPage() {
  const [events, you] = await Promise.all([listEvents(), currentVerdict()]);
  const sessions = new Map<string, AxEvent[]>();
  for (const e of events) {
    if (e.sessionId === "mcp" || e.sessionId === "direct") continue;
    (sessions.get(e.sessionId) ?? sessions.set(e.sessionId, []).get(e.sessionId)!).push(e);
  }
  const rows = [...sessions.entries()]
    .map(([sid, evs]) => ({ sid, evs: evs.slice().reverse(), types: new Set(evs.map((e) => e.type)) }))
    .filter((s) => s.types.has("estimate_served"));
  const count = (t: AxEvent["type"]) => rows.filter((r) => r.types.has(t)).length;

  return (
    <>
      <h1>How this demo works</h1>
      <div className="card">
        <p>
          <strong>Acme Renters Insurance is fake.</strong> It stands in for a typical insurer whose quote form stops AI
          assistants: JavaScript-only pages, a long form, a human check, and a price that only appears in the browser.
        </p>
        <p>
          In front of it sits an <strong>agent gateway</strong> (Vercel Routing Middleware, <code>proxy.ts</code>). It works out
          who is asking, then sends AI agents to a lane they can actually use:
        </p>
        <ol>
          <li>
            <strong>Verify the agent</strong>: Web Bot Auth signatures, the operator&apos;s published IP ranges, OAuth/Poppy
            tokens, and the User-Agent as a weak hint.
          </li>
          <li>
            <strong>Serve an agent lane</strong>: plain HTML with no JavaScript, markdown, JSON, and MCP. It returns an estimate
            range from non-personal answers.
          </li>
          <li>
            <strong>Hand off to the person</strong>: a signed resume link. The person consents, and lands on the human form
            prefilled.
          </li>
          <li>
            <strong>Attribute</strong>: every step is logged against the agent session, through to the lead.
          </li>
        </ol>
        <p>
          Try it: <Link href="/quote?ax=agent">see /quote as an agent</Link> ·{" "}
          <Link href="/agent/quote?format=md">markdown lane</Link> · <Link href="/quote?ax=human">see /quote as a human</Link>
        </p>
      </div>

      <div className="card">
        <h2>The gateway&apos;s view of you</h2>
        <p>
          <span className={`badge ${you.tier}`}>{you.tier}</span> {you.agent} · method <code>{you.method}</code>
        </p>
        <ul>{you.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
      </div>

      <div className="card">
        <h2>Agent sessions to leads</h2>
        <div className="grid">
          {FUNNEL.map((t) => (
            <div key={t}>
              <div className="price" style={{ fontSize: "1.8rem" }}>{count(t)}</div>
              <div className="hint">{t.replace(/_/g, " ")}</div>
            </div>
          ))}
        </div>
        <p className="hint">
          Storage: {storageMode() === "memory" ? "in memory (resets on restart; on Vercel each instance keeps its own)" : "Upstash Redis"}.{" "}
          Raw events: <Link href="/api/events">/api/events</Link> · Everything agents did:{" "}
          <Link href="/demo/agents">agent activity</Link>
        </p>
        {rows.length === 0 ? (
          <p>No agent sessions yet. Run <code>npm run agent-sim</code> or fetch <code>/agent/quote</code> with an agent.</p>
        ) : (
          <table className="log">
            <thead>
              <tr><th>Session</th><th>Agent</th><th>Trust</th><th>Steps</th></tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map((r) => (
                <tr key={r.sid}>
                  <td><code>{r.sid}</code></td>
                  <td>{r.evs[0].agent}</td>
                  <td><span className={`badge ${r.evs[0].tier}`}>{r.evs[0].tier}</span> {r.evs[0].method}</td>
                  <td>
                    {r.evs.map((e, i) => (
                      <div key={i}>
                        <span className="hint">{e.ts.slice(11, 19)}</span> {e.type.replace(/_/g, " ")}
                        {e.channel ? ` (${e.channel})` : ""}
                        {e.type === "lead_submitted" && e.data ? ` · $${String(e.data.monthly)}/mo · ${String(e.data.reference)}` : ""}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
