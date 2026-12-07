import type { Metadata } from "next";
import { verify } from "@/gateway/token";
import type { PrefillToken, PrefillProps } from "@/lib/handoff";
import { logEvent } from "@/lib/store";
import QuoteForm from "./QuoteForm";

export const metadata: Metadata = { title: "Get a quote" };
export const dynamic = "force-dynamic";

export default async function QuotePage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams;
  let prefill: PrefillProps | null = null;
  const tok = await verify<PrefillToken>(p);
  if (tok && tok.typ === "prefill") {
    prefill = { token: p!, agent: tok.agent, tier: tok.tier, method: tok.method, sessionId: tok.sid, est: tok.est, inputs: tok.inputs };
    await logEvent({ type: "quote_viewed", sessionId: tok.sid, agentId: tok.agentId, agent: tok.agent, tier: tok.tier, method: tok.method, channel: "web", data: { prefilled: true } });
  }
  return (
    <>
      <h1>Get your renters quote</h1>
      {/* Plain, visible, server-rendered: browser agents read page text. Information, not orders. */}
      <p className="hint" id="agent-note">
        AI assistant helping someone? There&apos;s a faster version of this quote without JavaScript or personal details at{" "}
        <a href="/agent/quote">/agent/quote</a> (also as <a href="/agent/quote?format=md">markdown</a> and MCP at{" "}
        <code>/api/mcp</code>).
      </p>
      {p && !prefill && (
        <p className="pii">That prefill link is invalid or has expired, so we started a fresh quote.</p>
      )}
      {/* Agent trap #1: everything below needs JavaScript. A no-JS fetch sees only this message. */}
      <noscript>
        <div className="card">
          <strong>Please enable JavaScript to get a quote.</strong> AI assistants: use the{" "}
          <a href="/agent/quote">agent quote lane</a> instead.
        </div>
      </noscript>
      <QuoteForm prefill={prefill} />
    </>
  );
}
