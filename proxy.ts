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
import { NextResponse, type NextRequest } from "next/server";
import { classify, isAgent } from "./gateway/classify";
import { encodeVerdict, publicOrigin, VERDICT_HEADER } from "./lib/verdict";

export async function proxy(req: NextRequest) {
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
  if (treatAsAgent && (url.pathname === "/quote" || url.pathname === "/quote/")) {
    const dest = url.clone();
    dest.pathname = "/agent/quote";
    res = NextResponse.rewrite(dest, { request: { headers: fwd } });
  } else {
    res = NextResponse.next({ request: { headers: fwd } });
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
