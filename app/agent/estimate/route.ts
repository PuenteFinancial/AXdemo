import { verdictFrom, publicOrigin } from "@/lib/verdict";
import { pickFormat, runEstimate, estimateHtml, estimateMarkdown, errorBody, logRejected } from "@/lib/agentLane";
import { parseInputs } from "@/lib/pricing";
import { cleanGoal } from "@/lib/intent";

export const dynamic = "force-dynamic";

async function handle(req: Request, src: Record<string, unknown>) {
  const origin = publicOrigin(req);
  const format = pickFormat(req);
  const { format: _f, sid, goal, ...rest } = src as Record<string, unknown> & { format?: unknown; sid?: unknown; goal?: unknown };
  const parsed = parseInputs(rest);
  if (!parsed.ok) {
    await logRejected(verdictFrom(req), format, parsed.errors, rest, sid);
    const e = errorBody(format, parsed.errors, origin);
    return new Response(e.body, { status: 400, headers: { "content-type": e.type } });
  }
  const r = await runEstimate(parsed.inputs, verdictFrom(req), origin, format, typeof sid === "string" ? sid : undefined, cleanGoal(goal));
  const h = { "cache-control": "no-store", "x-robots-tag": "noindex" };
  if (format === "json") return Response.json(r, { headers: h });
  if (format === "markdown") return new Response(estimateMarkdown(r), { headers: { ...h, "content-type": "text/markdown; charset=utf-8" } });
  return new Response(estimateHtml(r, origin), { headers: { ...h, "content-type": "text/html; charset=utf-8" } });
}

export async function GET(req: Request) {
  return handle(req, Object.fromEntries(new URL(req.url).searchParams));
}

export async function POST(req: Request) {
  const ct = req.headers.get("content-type") ?? "";
  const body = ct.includes("json") ? await req.json() : Object.fromEntries(await req.formData());
  return handle(req, body as Record<string, unknown>);
}
