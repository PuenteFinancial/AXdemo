import type { ResumeToken } from "./agentLane";

/** Issued after the person consents. Prefills the human form; carries attribution to the lead. */
export interface PrefillToken extends Omit<ResumeToken, "typ"> {
  typ: "prefill";
  consentAt: string;
}

/** What the client-side form gets: inputs + who referred, never the raw token internals. */
export interface PrefillProps {
  token: string;
  agent: string;
  tier: string;
  method: string;
  sessionId: string;
  est: { lo: number; hi: number };
  inputs: ResumeToken["inputs"];
}
