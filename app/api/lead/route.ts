/**
 * Lead submission from the human form. Receives ONLY non-PII quote inputs and
 * the prefill token (attribution). Name/email/phone fields stay in the browser.
 */
import { verify, randomId } from "@/gateway/token";
import type { PrefillToken } from "@/lib/handoff";
import { parseInputs, firmPrice } from "@/lib/pricing";
import { logEvent } from "@/lib/store";

export async function POST(req: Request) {
  let body: { inputs?: Record<string, unknown>; prefill?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = parseInputs(body.inputs ?? {});
  if (!parsed.ok) return Response.json({ error: "invalid_input", errors: parsed.errors }, { status: 400 });

  const tok = await verify<PrefillToken>(body.prefill);
  const attributed = tok && tok.typ === "prefill";
  const reference = randomId("lead");
  const monthly = firmPrice(parsed.inputs);
  await logEvent({
    type: "lead_submitted",
    sessionId: attributed ? tok.sid : "direct",
    agentId: attributed ? tok.agentId : "human",
    agent: attributed ? tok.agent : "Direct visitor",
    tier: attributed ? tok.tier : "human",
    method: attributed ? tok.method : "none",
    channel: "web",
    data: {
      reference,
      monthly,
      withinEstimate: attributed ? monthly >= tok.est.lo && monthly <= tok.est.hi : null,
      consentAt: attributed ? tok.consentAt : null,
      changedFromAgentAnswers: attributed ? JSON.stringify(tok.inputs) !== JSON.stringify(parsed.inputs) : null,
    },
  });
  return Response.json({ ok: true, reference, monthly, attributedTo: attributed ? tok.agent : null });
}
