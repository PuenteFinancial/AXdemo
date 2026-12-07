/**
 * Attribution log: every step of an agent session, from first agent request
 * through estimate, resume link, consent, and lead.
 *
 * Storage: in memory by default (fine for `npm run dev`; on Vercel each
 * serverless instance has its own memory, so events can scatter). Set
 * UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (Vercel Marketplace →
 * Upstash Redis) to persist across instances. Every event is also written
 * to the function log as one JSON line.
 *
 * Events never contain personal data.
 */
export type EventType =
  | "request" // any request from an agent (claimed or verified), logged by the gateway
  | "ai_referral" // a person who arrived from an AI assistant (referrer / utm_source)
  | "estimate_rejected" // agent sent input we couldn't use
  | "mcp_call" // any MCP method or tool call
  | "agent_request"
  | "estimate_served"
  | "resume_link_issued"
  | "resume_opened"
  | "consent_given"
  | "consent_declined"
  | "quote_viewed"
  | "lead_submitted";

export interface AxEvent {
  ts: string;
  type: EventType;
  sessionId: string; // agent session id (as_...) or "direct"
  agentId: string;
  agent: string;
  tier: string;
  method: string;
  channel?: string; // html | markdown | json | mcp | web
  data?: Record<string, unknown>;
}

const KEY = "ax:events";
const MAX = 5000; // newest kept; production would use a real analytics store

type Mem = { events: AxEvent[] };
const g = globalThis as unknown as { __axStore?: Mem };
const mem: Mem = (g.__axStore ??= { events: [] });

function upstash() {
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

async function redis(cmd: (string | number)[]) {
  const u = upstash()!;
  const res = await fetch(u.url, {
    method: "POST",
    headers: { authorization: `Bearer ${u.token}`, "content-type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  return ((await res.json()) as { result: unknown }).result;
}

export async function logEvent(e: Omit<AxEvent, "ts">): Promise<void> {
  const ev: AxEvent = { ts: new Date().toISOString(), ...e };
  console.log(JSON.stringify({ ax_event: ev }));
  mem.events.unshift(ev);
  if (mem.events.length > MAX) mem.events.length = MAX;
  if (upstash()) {
    try {
      await redis(["LPUSH", KEY, JSON.stringify(ev)]);
      await redis(["LTRIM", KEY, 0, MAX - 1]);
    } catch (err) {
      console.error("[ax] upstash write failed", err);
    }
  }
}

export async function listEvents(): Promise<AxEvent[]> {
  if (upstash()) {
    try {
      const rows = (await redis(["LRANGE", KEY, 0, MAX - 1])) as string[];
      return rows.map((r) => JSON.parse(r) as AxEvent);
    } catch (err) {
      console.error("[ax] upstash read failed", err);
    }
  }
  return mem.events;
}

export function storageMode(): "upstash" | "memory" {
  return upstash() ? "upstash" : "memory";
}
