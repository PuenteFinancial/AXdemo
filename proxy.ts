/**
 * The agent gateway, running as Vercel Routing Middleware (Next.js 16 `proxy.ts`).
 *
 * For every request it:
 *   1. strips any client-sent x-ax-* headers (so the app can trust them)
 *   2. classifies the caller (gateway/classify.ts): verified agent, claimed agent, or human
 *   3. routes agents asking for the human quote form to the no-JS agent lane
 *   4. tells the app the verdict via the x-ax-verdict request header
 *
 * All decision logic lives in gateway/, which uses only Web APIs, so it can
 * move to a Cloudflare Worker in front of a real insurer's site unchanged.
 * Only this file is Next.js-specific.
 */
import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";
import { classify, isAgent } from "./gateway/classify";
import { encodeVerdict, publicOrigin, VERDICT_HEADER } from "./lib/verdict";
import { logEvent } from "./lib/store";
import { requestIntent, aiReferralSource } from "./lib/intent";

export async function proxy(req: NextRequest, event: NextFetchEvent) {
  const fwd = new Headers(req.headers);
  for (const k of [...fwd.keys()]) if (k.startsWith("x-ax-")) fwd.delete(k);

  const verdict = await classify({
    method: req.method,
    url: req.url,
    headers: req.headers,
    audience: publicOrigin(req),
  });
  fwd.set(VERDICT_HEADER, encodeVerdict(verdict));

  const url = req.nextUrl;
  const force = url.searchParams.get("ax"); // ?ax=agent / ?ax=human to preview either lane
  const wantsMarkdown = /text\/markdown/.test(req.headers.get("accept") ?? "");
  const treatAsAgent = force === "agent" || (force !== "human" && (isAgent(verdict) || wantsMarkdown));

  let res: NextResponse;
  let routedTo: string | null = null;
  if (treatAsAgent && (url.pathname === "/quote" || url.pathname === "/quote/")) {
    const dest = url.clone();
    dest.pathname = routedTo = "/agent/quote";
    res = NextResponse.rewrite(dest, { request: { headers: fwd } });
  } else {
    res = NextResponse.next({ request: { headers: fwd } });
  }

  // Log every agent request, and every person an AI assistant sent here.
  // Runs after the response is sent (waitUntil), so it adds no latency.
  const aiSource = aiReferralSource(req.headers, url);
  if (isAgent(verdict) || aiSource) {
    const v = isAgent(verdict) ? verdict : null;
    event.waitUntil(
      logEvent({
        type: v ? "request" : "ai_referral",
        sessionId: url.searchParams.get("sid") ?? "-",
        agentId: v ? verdict.agentId : `referral:${aiSource}`,
        agent: v ? verdict.agent : `Person referred by ${aiSource}`,
        tier: verdict.tier,
        method: verdict.method,
        data: { ...requestIntent(req.method, url, req.headers, routedTo), aiSource, evidence: verdict.evidence },
      }),
    );
  }

  // Visible in devtools / curl -i, handy for the demo.
  res.headers.set("x-ax-tier", verdict.tier);
  res.headers.set("x-ax-method", verdict.method);
  res.headers.append("vary", "User-Agent, Accept, Signature, Authorization");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
