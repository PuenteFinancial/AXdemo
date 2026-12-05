/**
 * Read the gateway verdict that proxy.ts attached to the request.
 * proxy.ts strips any client-sent x-ax-* headers first, so this is trustworthy
 * on every route the proxy matcher covers.
 */
import { headers } from "next/headers";
import type { AgentVerdict } from "@/gateway/classify";

export const VERDICT_HEADER = "x-ax-verdict";

export function encodeVerdict(v: AgentVerdict): string {
  return Buffer.from(JSON.stringify(v)).toString("base64url");
}

export function decodeVerdict(raw: string | null): AgentVerdict {
  if (raw) {
    try {
      return JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as AgentVerdict;
    } catch {
      /* fall through */
    }
  }
  return {
    tier: "human",
    method: "none",
    agent: "Human browser",
    agentId: "human",
    evidence: ["No gateway verdict on this request."],
    signals: { webBotAuth: "absent", poppy: "absent", ip: "n/a", ua: null },
  };
}

export function verdictFrom(req: Request): AgentVerdict {
  return decodeVerdict(req.headers.get(VERDICT_HEADER));
}

export async function currentVerdict(): Promise<AgentVerdict> {
  return decodeVerdict((await headers()).get(VERDICT_HEADER));
}

export function publicOrigin(req: Request): string {
  if (process.env.AX_PUBLIC_ORIGIN) return process.env.AX_PUBLIC_ORIGIN.replace(/\/$/, "");
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? new URL(req.url).host;
  const proto = h.get("x-forwarded-proto")?.split(",")[0] ?? new URL(req.url).protocol.replace(":", "");
  return `${proto}://${host}`;
}
