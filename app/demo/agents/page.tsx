import type { Metadata } from "next";
import Link from "next/link";
import { listEvents, storageMode, type AxEvent } from "@/lib/store";

export const metadata: Metadata = { title: "Agent activity" };
export const dynamic = "force-dynamic";

type Row = {
  agentId: string;
  agent: string;
  tiers: Map<string, number>;
  requests: number;
  wants: Map<string, number>;
  paths: Map<string, number>;
  estimates: number;
  rejected: number;
  resumeLinks: number;
  leads: number;
  mcpCalls: number;
  lastSeen: string;
};

const inc = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const top = (m: Map<string, number>, n = 3) =>
  [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} (${v})`).join(", ") || "–";

export default async function AgentsPage() {
  const events = await listEvents();
  const byAgent = new Map<string, Row>();
  const referrals = new Map<string, number>();
  const referralLanding = new Map<string, number>();
  const rejectReasons = new Map<string, number>();
  const unknownFields = new Map<string, number>();
  const queryKeys = new Map<string, number>();
  const goals: { ts: string; agent: string; goal: string }[] = [];
  const sessionAgent = new Map<string, string>();
  for (const e of events) if (e.sessionId.startsWith("as_")) sessionAgent.set(e.sessionId, e.agentId);

  for (const e of events) {
    if (e.type === "ai_referral") {
      inc(referrals, String(e.data?.aiSource ?? "unknown"));
      inc(referralLanding, String(e.data?.path ?? "?"));
      continue;
    }
    // Human-side steps (resume opened, lead) belong to the agent that started the session.
    const id = e.agentId === "human" ? sessionAgent.get(e.sessionId) ?? null : e.agentId;
    if (!id) continue;
    let r = byAgent.get(id);
    if (!r) {
      r = { agentId: id, agent: e.agent, tiers: new Map(), requests: 0, wants: new Map(), paths: new Map(), estimates: 0, rejected: 0, resumeLinks: 0, leads: 0, mcpCalls: 0, lastSeen: e.ts };
      byAgent.set(id, r);
    }
    if (e.ts > r.lastSeen) r.lastSeen = e.ts;
    if (e.type === "request") {
      r.requests++;
      inc(r.tiers, e.tier);
      inc(r.wants, String(e.data?.wants ?? "?"));
      inc(r.paths, String(e.data?.path ?? "?"));
      for (const k of Object.keys((e.data?.query as object) ?? {})) inc(queryKeys, k);
    }
    if (e.type === "estimate_served") {
      r.estimates++;
      if (typeof e.data?.goal === "string") goals.push({ ts: e.ts, agent: e.agent, goal: e.data.goal });
    }
    if (e.type === "resume_link_issued") r.resumeLinks++;
    if (e.type === "lead_submitted") r.leads++;
    if (e.type === "mcp_call") r.mcpCalls++;
    if (e.type === "estimate_rejected") {
      r.rejected++;
      for (const m of (e.data?.errors as string[]) ?? []) inc(rejectReasons, m);
      const known = new Set(["zip", "unitType", "personalProperty", "liability", "deductible", "pets", "priorClaims", "roommates", "yearBuilt", "goal", "unit_type", "personal_property", "prior_claims", "year_built"]);
      for (const f of (e.data?.fieldsSent as string[]) ?? []) if (!known.has(f)) inc(unknownFields, f);
    }
  }
  const rows = [...byAgent.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  const requests = events.filter((e) => e.type === "request");
  const verified = requests.filter((e) => e.tier === "verified").length;
  const recent = events.slice(0, 100);

  return (
    <>
      <h1>Agent activity</h1>
      <p className="hint">
        Every request the gateway classed as an agent, plus people sent here by AI assistants. Newest{" "}
        {events.length.toLocaleString("en-US")} events. Storage: {storageMode()}. <Link href="/demo">Back to the funnel</Link> ·{" "}
        <Link href="/api/events">raw JSON</Link>
      </p>

      <div className="card grid">
        <Stat n={requests.length} label="agent requests" />
        <Stat n={rows.length} label="distinct agents" />
        <Stat n={requests.length ? Math.round((100 * verified) / requests.length) : 0} label="% verified" />
        <Stat n={[...referrals.values()].reduce((a, b) => a + b, 0)} label="people referred by AI" />
        <Stat n={rows.reduce((a, r) => a + r.rejected, 0)} label="rejected estimates" />
      </div>

      <div className="card">
        <h2>By agent</h2>
        {rows.length === 0 ? (
          <p>No agent traffic yet.</p>
        ) : (
          <table className="log">
            <thead>
              <tr><th>Agent</th><th>Requests</th><th>Trust</th><th>Asked for</th><th>Top paths</th><th>Est.</th><th>Rejected</th><th>MCP</th><th>Links</th><th>Leads</th><th>Last seen</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.agentId}>
                  <td>{r.agent}</td>
                  <td>{r.requests}</td>
                  <td>{top(r.tiers)}</td>
                  <td>{top(r.wants)}</td>
                  <td>{top(r.paths)}</td>
                  <td>{r.estimates}</td>
                  <td>{r.rejected}</td>
                  <td>{r.mcpCalls}</td>
                  <td>{r.resumeLinks}</td>
                  <td>{r.leads}</td>
                  <td className="hint">{r.lastSeen.slice(5, 16).replace("T", " ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="grid">
        <div className="card">
          <h3>Where agents get stuck</h3>
          <p className="hint">Reasons estimates were rejected</p>
          <p>{top(rejectReasons, 6)}</p>
          <p className="hint">Fields agents sent that we don&apos;t support (candidate features)</p>
          <p>{top(unknownFields, 8)}</p>
        </div>
        <div className="card">
          <h3>What agents ask for</h3>
          <p className="hint">Query parameters seen</p>
          <p>{top(queryKeys, 10)}</p>
        </div>
        <div className="card">
          <h3>People sent by AI</h3>
          <p className="hint">By assistant</p>
          <p>{top(referrals, 6)}</p>
          <p className="hint">Landing page</p>
          <p>{top(referralLanding, 5)}</p>
        </div>
      </div>

      <div className="card">
        <h2>What people asked their agents for</h2>
        <p className="hint">The optional <code>goal</code> agents send with an estimate: the closest we get to the original prompt.</p>
        {goals.length === 0 ? (
          <p>No goals yet.</p>
        ) : (
          <ul>
            {goals.slice(0, 30).map((g, i) => (
              <li key={i}>
                &ldquo;{g.goal}&rdquo; <span className="hint">· {g.agent} · {g.ts.slice(5, 16).replace("T", " ")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h2>Recent activity</h2>
        <table className="log">
          <thead>
            <tr><th>Time</th><th>Event</th><th>Who</th><th>Detail</th></tr>
          </thead>
          <tbody>
            {recent.map((e, i) => (
              <tr key={i}>
                <td className="hint">{e.ts.slice(11, 19)}</td>
                <td>{e.type.replace(/_/g, " ")}</td>
                <td>
                  {e.agent} <span className={`badge ${e.tier}`}>{e.tier}</span>
                </td>
                <td><code>{detail(e)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div>
      <div className="price" style={{ fontSize: "1.8rem" }}>{n}</div>
      <div className="hint">{label}</div>
    </div>
  );
}

function detail(e: AxEvent): string {
  const d = e.data ?? {};
  switch (e.type) {
    case "request":
    case "ai_referral": {
      const q = Object.entries((d.query as Record<string, string>) ?? {}).map(([k, v]) => `${k}=${v}`).join("&");
      return `${d.method} ${d.path}${q ? "?" + q : ""}${d.routedTo ? ` → ${d.routedTo}` : ""} · wants ${d.wants}${d.referrer ? ` · from ${d.referrer}` : ""}`;
    }
    case "estimate_rejected":
      return `${(d.errors as string[]).join("; ")} · sent [${(d.fieldsSent as string[]).join(", ")}]`;
    case "mcp_call":
      return `${d.rpc}${d.tool ? ` ${d.tool}(${(d.argKeys as string[]).join(", ")})` : ""}`;
    case "estimate_served":
      return `zip ${d.zip3}xx · $${(d.monthly as number[])?.join("–")}/mo · ${e.channel}`;
    case "lead_submitted":
      return `${d.reference} · $${d.monthly}/mo`;
    default:
      return e.sessionId;
  }
}
