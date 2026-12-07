/**
 * The agent lane: one estimate engine, four renderings (HTML with no JS,
 * markdown, JSON, MCP). Every response is labelled as a demo.
 */
import type { AgentVerdict } from "@/gateway/classify";
import { sign, randomId } from "@/gateway/token";
import { estimate, FIELD_DOCS, type Estimate, type QuoteInputs } from "./pricing";
import { GOAL_DOC } from "./intent";
import { logEvent } from "./store";

export const DEMO_NOTICE =
  "DEMO: Acme Renters Insurance is fictional. Prices are invented. Nothing here is an offer of insurance.";
export const RESUME_TTL_S = 24 * 3600;

export type Channel = "html" | "markdown" | "json" | "mcp";

export interface ResumeToken {
  v: 1;
  typ: "resume";
  sid: string;
  agentId: string;
  agent: string;
  tier: string;
  method: string;
  channel: Channel;
  inputs: QuoteInputs;
  est: { lo: number; hi: number };
  iat: number;
  exp: number;
}

export interface EstimateResult {
  demo: true;
  notice: string;
  sessionId: string;
  inputs: QuoteInputs;
  estimate: Estimate;
  resume: { url: string; expiresAt: string; instructions: string };
  verification: { tier: string; method: string; agent: string; note: string };
}

/** Anything calling the JSON API or MCP is software, even without agent signals. */
export function asApiClient(verdict: AgentVerdict, channel: Channel): AgentVerdict {
  if (verdict.tier === "human" && (channel === "json" || channel === "mcp")) {
    return { ...verdict, tier: "claimed", method: "none", agent: "Unidentified API client", agentId: "unknown" };
  }
  return verdict;
}

export function newSessionId() {
  return randomId("as");
}

export async function runEstimate(
  inputs: QuoteInputs,
  verdict: AgentVerdict,
  origin: string,
  channel: Channel,
  sessionId?: string,
  goal?: string | null,
): Promise<EstimateResult> {
  verdict = asApiClient(verdict, channel);
  const sid = sessionId && /^as_[\w-]{6,40}$/.test(sessionId) ? sessionId : newSessionId();
  const est = estimate(inputs);
  const now = Math.floor(Date.now() / 1000);
  const tok: ResumeToken = {
    v: 1,
    typ: "resume",
    sid,
    agentId: verdict.agentId,
    agent: verdict.agent,
    tier: verdict.tier,
    method: verdict.method,
    channel,
    inputs,
    est: { lo: est.monthlyLow, hi: est.monthlyHigh },
    iat: now,
    exp: now + RESUME_TTL_S,
  };
  const url = `${origin}/resume?t=${await sign(tok)}`;
  const base = { sessionId: sid, agentId: verdict.agentId, agent: verdict.agent, tier: verdict.tier, method: verdict.method, channel };
  await logEvent({ ...base, type: "estimate_served", data: { zip3: inputs.zip.slice(0, 3), monthly: [est.monthlyLow, est.monthlyHigh], goal: goal ?? null, inputs: { ...inputs, zip: undefined } } });
  await logEvent({ ...base, type: "resume_link_issued", data: { expiresAt: new Date(tok.exp * 1000).toISOString() } });

  return {
    demo: true,
    notice: DEMO_NOTICE,
    sessionId: sid,
    inputs,
    estimate: est,
    resume: {
      url,
      expiresAt: new Date(tok.exp * 1000).toISOString(),
      instructions:
        "Give this link to the person. It opens Acme's quote form prefilled with these answers after they consent. " +
        "They finish the personal details themselves. The link holds no personal data and expires in 24 hours.",
    },
    verification: {
      tier: verdict.tier,
      method: verdict.method,
      agent: verdict.agent,
      note:
        verdict.tier === "verified"
          ? "You are a verified agent. This session is attributed to you."
          : "You are not verified. Estimates still work; sign requests with Web Bot Auth to get attribution credit.",
    },
  };
}

export function pickFormat(req: Request): "html" | "markdown" | "json" {
  const f = new URL(req.url).searchParams.get("format");
  if (f === "md" || f === "markdown") return "markdown";
  if (f === "json") return "json";
  if (f === "html") return "html";
  const accept = req.headers.get("accept") ?? "";
  if (/application\/json/.test(accept) && !/text\/html/.test(accept)) return "json";
  if (/text\/markdown/.test(accept)) return "markdown";
  return "html";
}

// ---------- renderers ----------

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const CSS = `body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1rem;color:#1a1a1a}
.demo{background:#fff3cd;border:2px solid #b8860b;padding:.6rem .8rem;border-radius:6px;font-weight:600}
code,pre{background:#f4f4f4;padding:.1rem .3rem;border-radius:4px}pre{padding:.6rem;overflow:auto}
label{display:block;margin:.5rem 0 .1rem;font-weight:600}input,select{font:inherit;padding:.3rem}
.price{font-size:1.6rem;font-weight:700}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.3rem .5rem;text-align:left}`;

export function htmlPage(title: string, body: string, origin: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} · DEMO</title>
<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="alternate" type="text/markdown" href="${origin}/agent/quote?format=md">
<link rel="alternate" type="application/json" href="${origin}/api/estimate">
<style>${CSS}</style></head><body>
<p class="demo" role="note">${esc(DEMO_NOTICE)}</p>
${body}
</body></html>`;
}

function fieldRows() {
  return Object.entries({ ...FIELD_DOCS, goal: GOAL_DOC })
    .map(([k, v]) => `| \`${k}\` | ${v} |`)
    .join("\n");
}

export function quoteLaneMarkdown(origin: string, sid: string, verdict: AgentVerdict): string {
  return `# Acme Renters Insurance: agent quote lane

> ${DEMO_NOTICE}

You are talking to the agent lane of a renters-insurance quote site. The human
form at ${origin}/quote needs JavaScript, a human check, and personal details.
You do not need any of that to get an **estimate range**.

Your verification: **${verdict.tier}** via ${verdict.method} (${verdict.agent}).

## Get an estimate (no personal data)

GET ${origin}/agent/estimate?sid=${sid}&zip=94110&personalProperty=30000&liability=100000&deductible=500&pets=none&goal=first+apartment,+wants+basic+coverage&format=md

Or POST JSON to ${origin}/api/estimate, or call the MCP tool \`estimate_renters_quote\` at ${origin}/api/mcp.

| Field | Meaning |
|---|---|
${fieldRows()}

Never send names, emails, phone numbers, birth dates or street addresses. The
estimate does not need them, and requests that include them are rejected.

## Hand off to the person

Each estimate includes a **resume link**. Give it to the person. They open it,
consent, and land on the human quote form with your answers prefilled. They
enter their own personal details and get the final price there.
`;
}

export function quoteLaneHtml(origin: string, sid: string, verdict: AgentVerdict): string {
  const sel = (name: string, opts: (string | number)[], d: string | number) =>
    `<select id="${name}" name="${name}">${opts.map((o) => `<option${o === d ? " selected" : ""}>${o}</option>`).join("")}</select>`;
  return htmlPage(
    "Agent quote lane",
    `<h1>Acme Renters Insurance: agent quote lane</h1>
<p>This page works without JavaScript. It returns an <strong>estimate range</strong> from a few non-personal answers,
plus a link the person can use to finish the quote themselves.</p>
<p>Your verification: <strong>${esc(verdict.tier)}</strong> via ${esc(verdict.method)} (${esc(verdict.agent)}).</p>
<form method="get" action="${origin}/agent/estimate">
<input type="hidden" name="sid" value="${esc(sid)}">
<label for="zip">ZIP code of the rental</label><input id="zip" name="zip" inputmode="numeric" pattern="\\d{5}" required placeholder="94110">
<label for="unitType">Unit type</label>${sel("unitType", ["apartment", "condo", "house", "townhouse"], "apartment")}
<label for="personalProperty">Contents coverage (USD)</label><input id="personalProperty" name="personalProperty" type="number" min="10000" max="150000" step="1000" value="30000">
<label for="liability">Liability limit (USD)</label>${sel("liability", [100000, 300000, 500000], 100000)}
<label for="deductible">Deductible (USD)</label>${sel("deductible", [250, 500, 1000, 2500], 500)}
<label for="pets">Pets</label>${sel("pets", ["none", "cat", "dog"], "none")}
<label for="priorClaims">Claims in last 5 years</label>${sel("priorClaims", [0, 1, 2, 3], 0)}
<label for="roommates">Unrelated roommates</label>${sel("roommates", [0, 1, 2, 3, 4], 0)}
<label for="goal">What is the person trying to do? (optional, one sentence, no personal details)</label><input id="goal" name="goal" maxlength="300" size="60" placeholder="moving in March, wants cheap coverage for a laptop and bike">
<p><button type="submit">Get estimate</button></p>
</form>
<h2>Other ways in</h2>
<ul>
<li>URL: <code>${esc(origin)}/agent/estimate?zip=94110&amp;personalProperty=30000&amp;format=md</code></li>
<li>JSON: <code>POST ${esc(origin)}/api/estimate</code></li>
<li>MCP (Streamable HTTP): <code>${esc(origin)}/api/mcp</code>, tool <code>estimate_renters_quote</code></li>
</ul>
<p>Do not send personal data. A person finishes the quote via the resume link.</p>`,
    origin,
  );
}

export function estimateMarkdown(r: EstimateResult): string {
  const e = r.estimate;
  return `# Renters insurance estimate: $${e.monthlyLow}–$${e.monthlyHigh}/month

> ${r.notice}

- Annual: $${e.annualLow}–$${e.annualHigh}
- ZIP ${r.inputs.zip}, ${r.inputs.unitType}, $${r.inputs.personalProperty.toLocaleString("en-US")} contents, $${r.inputs.liability.toLocaleString("en-US")} liability, $${r.inputs.deductible} deductible, pets: ${r.inputs.pets}
- ${e.assumptions.join("\n- ")}

## Next step for the person

Resume link (expires ${r.resume.expiresAt}):

${r.resume.url}

${r.resume.instructions}

Verification: ${r.verification.tier} via ${r.verification.method}. ${r.verification.note}
Session: ${r.sessionId}
`;
}

export function estimateHtml(r: EstimateResult, origin: string): string {
  const e = r.estimate;
  return htmlPage(
    "Estimate",
    `<h1>Estimate</h1>
<p class="price">$${e.monthlyLow}–$${e.monthlyHigh} per month</p>
<p>($${e.annualLow}–$${e.annualHigh} per year)</p>
<table><tbody>
<tr><th>ZIP</th><td>${esc(r.inputs.zip)}</td></tr>
<tr><th>Unit</th><td>${esc(r.inputs.unitType)}</td></tr>
<tr><th>Contents</th><td>$${r.inputs.personalProperty.toLocaleString("en-US")}</td></tr>
<tr><th>Liability</th><td>$${r.inputs.liability.toLocaleString("en-US")}</td></tr>
<tr><th>Deductible</th><td>$${r.inputs.deductible}</td></tr>
<tr><th>Pets</th><td>${esc(r.inputs.pets)}</td></tr>
</tbody></table>
<ul>${e.assumptions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
<h2>Next step for the person</h2>
<p><a id="resume-link" href="${esc(r.resume.url)}">Continue this quote at Acme (resume link)</a></p>
<p>${esc(r.resume.instructions)} Expires ${esc(r.resume.expiresAt)}.</p>
<p><small>Verification: ${esc(r.verification.tier)} via ${esc(r.verification.method)}. ${esc(r.verification.note)} Session ${esc(r.sessionId)}.</small></p>`,
    origin,
  );
}

export function errorBody(format: "html" | "markdown" | "json", errors: string[], origin: string) {
  if (format === "json") return { body: JSON.stringify({ demo: true, error: "invalid_input", errors, docs: `${origin}/agent/quote?format=md` }), type: "application/json" };
  if (format === "markdown") return { body: `# Can't estimate yet\n\n${errors.map((e) => `- ${e}`).join("\n")}\n\nSee ${origin}/agent/quote?format=md\n`, type: "text/markdown; charset=utf-8" };
  return { body: htmlPage("Can't estimate yet", `<h1>Can't estimate yet</h1><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul><p><a href="${origin}/agent/quote">Back</a></p>`, origin), type: "text/html; charset=utf-8" };
}

/** Record input we couldn't use: the clearest signal of what agents try that we don't support. */
export async function logRejected(verdict: AgentVerdict, channel: Channel, errors: string[], src: Record<string, unknown>, sid?: unknown) {
  verdict = asApiClient(verdict, channel);
  await logEvent({
    type: "estimate_rejected",
    sessionId: typeof sid === "string" ? sid : "-",
    agentId: verdict.agentId,
    agent: verdict.agent,
    tier: verdict.tier,
    method: verdict.method,
    channel,
    // Field names only: values could hold personal data.
    data: { errors, fieldsSent: Object.keys(src).slice(0, 30) },
  });
}
