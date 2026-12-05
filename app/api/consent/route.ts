import { verify, sign } from "@/gateway/token";
import type { ResumeToken } from "@/lib/agentLane";
import type { PrefillToken } from "@/lib/handoff";
import { logEvent } from "@/lib/store";
import { publicOrigin, verdictFrom } from "@/lib/verdict";

export async function POST(req: Request) {
  const form = await req.formData();
  const t = String(form.get("t") ?? "");
  const choice = String(form.get("choice") ?? "");
  const origin = publicOrigin(req);
  const tok = await verify<ResumeToken>(t);
  if (!tok || tok.typ !== "resume") return Response.redirect(`${origin}/resume`, 303);
  if (verdictFrom(req).tier !== "human") {
    return new Response("Consent must come from the person, not an agent. Give them the resume link.", { status: 403 });
  }

  const base = { sessionId: tok.sid, agentId: tok.agentId, agent: tok.agent, tier: tok.tier, method: tok.method, channel: "web" };
  if (choice !== "yes" || form.get("agree") !== "yes") {
    await logEvent({ ...base, type: "consent_declined" });
    return Response.redirect(`${origin}/quote`, 303);
  }
  const consentAt = new Date().toISOString();
  await logEvent({ ...base, type: "consent_given", data: { consentAt } });
  const { typ: _t, ...rest } = tok;
  const prefill: PrefillToken = { ...rest, typ: "prefill", consentAt, exp: Math.floor(Date.now() / 1000) + 2 * 3600 };
  return Response.redirect(`${origin}/quote?p=${await sign(prefill)}`, 303);
}
