import { verdictFrom, publicOrigin } from "@/lib/verdict";
import { pickFormat, quoteLaneHtml, quoteLaneMarkdown, newSessionId, DEMO_NOTICE } from "@/lib/agentLane";
import { FIELD_DOCS } from "@/lib/pricing";
import { logEvent } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const verdict = verdictFrom(req);
  const origin = publicOrigin(req);
  const format = pickFormat(req);
  const sid = newSessionId();
  await logEvent({
    type: "agent_request",
    sessionId: sid,
    agentId: verdict.agentId,
    agent: verdict.agent,
    tier: verdict.tier,
    method: verdict.method,
    channel: format,
    data: { path: new URL(req.url).pathname, evidence: verdict.evidence },
  });
  const h = { "x-robots-tag": "noindex", "cache-control": "no-store" };
  if (format === "json") {
    return Response.json(
      { demo: true, notice: DEMO_NOTICE, sessionId: sid, estimateEndpoint: `${origin}/api/estimate`, mcp: `${origin}/api/mcp`, fields: FIELD_DOCS, verification: verdict },
      { headers: h },
    );
  }
  if (format === "markdown") {
    return new Response(quoteLaneMarkdown(origin, sid, verdict), { headers: { ...h, "content-type": "text/markdown; charset=utf-8" } });
  }
  return new Response(quoteLaneHtml(origin, sid, verdict), { headers: { ...h, "content-type": "text/html; charset=utf-8" } });
}
