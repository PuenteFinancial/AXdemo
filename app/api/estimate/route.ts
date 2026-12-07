/** JSON API for agents: POST {"zip":"94110", ...} or GET ?zip=94110 */
import { verdictFrom, publicOrigin } from "@/lib/verdict";
import { runEstimate, DEMO_NOTICE, logRejected } from "@/lib/agentLane";
import { parseInputs, FIELD_DOCS } from "@/lib/pricing";
import { cleanGoal, GOAL_DOC } from "@/lib/intent";

export const dynamic = "force-dynamic";

async function handle(req: Request, src: Record<string, unknown>) {
  const { sid, format: _f, goal, ...rest } = src;
  if (Object.keys(rest).length === 0) {
    return Response.json({ demo: true, notice: DEMO_NOTICE, usage: "POST JSON with these fields (or GET with query params)", fields: { ...FIELD_DOCS, goal: GOAL_DOC } });
  }
  const parsed = parseInputs(rest);
  if (!parsed.ok) await logRejected(verdictFrom(req), "json", parsed.errors, rest, sid);
  if (!parsed.ok) return Response.json({ demo: true, error: "invalid_input", errors: parsed.errors, fields: { ...FIELD_DOCS, goal: GOAL_DOC } }, { status: 400 });
  const r = await runEstimate(parsed.inputs, verdictFrom(req), publicOrigin(req), "json", typeof sid === "string" ? sid : undefined, cleanGoal(goal));
  return Response.json(r, { headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  return handle(req, Object.fromEntries(new URL(req.url).searchParams));
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ demo: true, error: "invalid_json" }, { status: 400 });
  }
  return handle(req, (body ?? {}) as Record<string, unknown>);
}
