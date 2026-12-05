import type { Metadata } from "next";
import Link from "next/link";
import { verify } from "@/gateway/token";
import type { ResumeToken } from "@/lib/agentLane";
import { logEvent } from "@/lib/store";
import { currentVerdict } from "@/lib/verdict";

export const metadata: Metadata = { title: "Continue your quote" };
export const dynamic = "force-dynamic";

export default async function ResumePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await searchParams;
  const tok = await verify<ResumeToken>(t);
  if (!tok || tok.typ !== "resume") {
    return (
      <div className="card">
        <h1>This link has expired</h1>
        <p>Resume links last 24 hours. You can still start a quote yourself.</p>
        <Link className="btn" href="/quote">Start a quote</Link>
      </div>
    );
  }
  // Consent must come from the person, not the agent. Agents get told to pass the link on.
  const v = await currentVerdict();
  if (v.tier !== "human") {
    return (
      <div className="card">
        <h1>This link is for the person you are helping</h1>
        <p>
          Please give this link to the person. They need to open it themselves to consent and finish the quote. AI agents
          cannot consent on a person&apos;s behalf here. (Gateway saw: {v.agent}, {v.tier}.)
        </p>
      </div>
    );
  }
  await logEvent({ type: "resume_opened", sessionId: tok.sid, agentId: tok.agentId, agent: tok.agent, tier: tok.tier, method: tok.method, channel: "web" });
  const i = tok.inputs;
  return (
    <div className="card" style={{ maxWidth: "40rem" }}>
      <h1>Continue the quote your assistant started</h1>
      <p>
        <strong>{tok.agent}</strong>{" "}
        <span className={`badge ${tok.tier}`}>{tok.tier === "verified" ? `verified via ${tok.method}` : "not verified"}</span>{" "}
        got you an estimate of <strong>${tok.est.lo}–${tok.est.hi}/month</strong> using these answers:
      </p>
      <ul>
        <li>ZIP {i.zip}, {i.unitType}{i.yearBuilt ? `, built ${i.yearBuilt}` : ""}</li>
        <li>${i.personalProperty.toLocaleString("en-US")} contents, ${i.liability.toLocaleString("en-US")} liability, ${i.deductible} deductible</li>
        <li>Pets: {i.pets}; roommates: {i.roommates}; claims in 5 years: {i.priorClaims}</li>
      </ul>
      <p className="hint">Your assistant did not share your name, contact details, or address. You&apos;ll add those yourself (on this demo, use fake ones).</p>
      <form method="post" action="/api/consent">
        <input type="hidden" name="t" value={t} />
        <label style={{ fontWeight: 400 }}>
          <input type="checkbox" name="agree" value="yes" required /> I want Acme to use these answers to prefill my quote, and I
          understand Acme will record that {tok.agent} referred me.
        </label>
        <div className="row">
          <button className="btn" type="submit" name="choice" value="yes">Continue to my quote</button>
        </div>
      </form>
      <form method="post" action="/api/consent" style={{ marginTop: ".6rem" }}>
        <input type="hidden" name="t" value={t} />
        <button className="btn secondary" type="submit" name="choice" value="no">No thanks, start fresh</button>
      </form>
    </div>
  );
}
