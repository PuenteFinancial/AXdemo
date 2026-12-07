/**
 * Intent signals for one request: what the caller asked for and how.
 * Never stores IP addresses or values of personal-looking fields.
 */
const PII_KEY = /name|email|phone|dob|birth|ssn|address|street|license/i;

/** Hosts of AI assistants that send people to websites. */
const AI_REFERRERS: [RegExp, string][] = [
  [/(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/, "ChatGPT"],
  [/(^|\.)perplexity\.ai$/, "Perplexity"],
  [/(^|\.)claude\.ai$/, "Claude"],
  [/(^|\.)gemini\.google\.com$/, "Gemini"],
  [/(^|\.)copilot\.microsoft\.com$/, "Copilot"],
  [/(^|\.)meta\.ai$/, "Meta AI"],
  [/(^|\.)chat\.mistral\.ai$/, "Mistral"],
  [/(^|\.)you\.com$/, "You.com"],
];
const AI_UTM = /chatgpt|openai|perplexity|claude|anthropic|gemini|copilot|meta\.ai|mistral/i;

export function sanitizeQuery(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of params) {
    if (k === "t" || k === "p") out[k] = "[token]";
    else if (PII_KEY.test(k)) out[k] = "[redacted]";
    else out[k.slice(0, 40)] = v.slice(0, 80);
  }
  return out;
}

/** Which AI assistant (if any) sent this visitor, from Referer or utm_source. */
export function aiReferralSource(headers: Headers, url: URL): string | null {
  const ref = headers.get("referer");
  if (ref) {
    try {
      const host = new URL(ref).hostname;
      for (const [re, name] of AI_REFERRERS) if (re.test(host)) return name;
    } catch {
      /* ignore */
    }
  }
  const utm = url.searchParams.get("utm_source");
  if (utm && AI_UTM.test(utm)) return utm.slice(0, 40);
  return null;
}

export function requestIntent(method: string, url: URL, headers: Headers, routedTo: string | null) {
  const accept = headers.get("accept") ?? "";
  return {
    method,
    path: url.pathname,
    query: sanitizeQuery(url.searchParams),
    routedTo, // set when the gateway rewrote the request (e.g. /quote -> /agent/quote)
    wants: /application\/json/.test(accept) ? "json" : /text\/markdown/.test(accept) ? "markdown" : /text\/html/.test(accept) ? "html" : accept ? "other" : "none",
    referrer: (() => {
      try {
        return headers.get("referer") ? new URL(headers.get("referer")!).host : null;
      } catch {
        return null;
      }
    })(),
    ua: (headers.get("user-agent") ?? "").slice(0, 160),
  };
}

export const GOAL_DOC =
  "optional: in one sentence, what is the person trying to do? (e.g. 'moving to SF in March, wants cheap coverage for a laptop and bike'). No names, contact details or addresses.";

/** Keep an agent-supplied goal short and scrub anything that looks like contact data. */
export function cleanGoal(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  return s || null;
}
