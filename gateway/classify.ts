/**
 * The gateway's decision: who is this request from, and how sure are we?
 *
 * Signals, strongest first:
 *   1. Web Bot Auth signature (cryptographic, per request)
 *   2. Poppy / OAuth bearer token (cryptographic, user-delegated)
 *   3. Client IP inside the operator's published ranges for the claimed bot
 *   4. User-Agent string (weak: trivially spoofed)
 *
 * Trust tiers:
 *   verified  - 1, 2, or 3 passed
 *   claimed   - looks like an agent (UA, or a failed/unknown check), unproven
 *   human     - no agent signals at all
 */
import { verifyWebBotAuth, type WebBotAuthResult } from "./webBotAuth";
import { verifyPoppy, type PoppyResult } from "./poppy";
import { matchBotByUA } from "./bots";
import { checkIpForBot, findBotByIp, clientIp, type IpCheck } from "./ipRanges";

export type Tier = "verified" | "claimed" | "human";
export type Method = "web-bot-auth" | "poppy-oauth" | "ip-range" | "user-agent" | "none";

export interface AgentVerdict {
  tier: Tier;
  method: Method;
  agent: string; // display name, e.g. "ChatGPT agent (OpenAI)"
  agentId: string; // stable id for attribution, e.g. "openai-chatgpt"
  /** Human-readable evidence, shown in the demo dashboard. */
  evidence: string[];
  signals: {
    webBotAuth: WebBotAuthResult["status"];
    poppy: PoppyResult["status"];
    ip: IpCheck | "n/a";
    ua: string | null;
  };
}

export interface ClassifyInput {
  method: string;
  url: string;
  headers: Headers;
  audience: string; // our public origin, for OAuth aud checks
  platform?: "vercel" | "cloudflare";
}

export async function classify(req: ClassifyInput): Promise<AgentVerdict> {
  const ua = req.headers.get("user-agent");
  const ip = clientIp(req.headers, req.platform);
  const evidence: string[] = [];
  const uaBot = matchBotByUA(ua);

  const [wba, poppy] = await Promise.all([
    verifyWebBotAuth({ method: req.method, url: req.url, headers: req.headers }),
    verifyPoppy(req.headers, req.audience),
  ]);
  const signals: AgentVerdict["signals"] = { webBotAuth: wba.status, poppy: poppy.status, ip: "n/a", ua };

  // 1. Web Bot Auth
  if (wba.status === "verified") {
    const name = wba.signer ? `${wba.signer.name} (${wba.signer.operator})` : `Unlisted signer ${new URL(wba.signatureAgent).host}`;
    evidence.push(`Web Bot Auth signature verified, Signature-Agent ${wba.signatureAgent}, keyid ${wba.keyid.slice(0, 12)}…`);
    if (!wba.signer) evidence.push("Signer is not on our known list: signature is valid, brand is unconfirmed.");
    return { tier: "verified", method: "web-bot-auth", agent: name, agentId: wba.signer?.id ?? `signer:${new URL(wba.signatureAgent).host}`, evidence, signals };
  }
  if (wba.status === "invalid") evidence.push(`Web Bot Auth signature present but rejected: ${wba.reason}`);

  // 2. Poppy / OAuth
  if (poppy.status === "verified") {
    evidence.push(`OAuth/Poppy token verified: issuer ${poppy.issuer}, client ${poppy.clientId}, scopes [${poppy.scopes.join(" ")}]`);
    return { tier: "verified", method: "poppy-oauth", agent: `Personal agent ${new URL(poppy.clientId).host}`, agentId: `client:${poppy.clientId}`, evidence, signals };
  }
  if (poppy.status === "invalid") evidence.push(`Bearer token present but rejected: ${poppy.reason}`);
  if (poppy.status === "disabled") evidence.push(`Bearer token present but OAuth hook is off: ${poppy.reason}`);

  // 3. IP ranges (only meaningful alongside a claimed bot, or when IP alone matches a bot range)
  if (uaBot && uaBot.id !== "generic-agent") {
    const ipCheck = await checkIpForBot(uaBot, ip);
    signals.ip = ipCheck;
    if (ipCheck === "match") {
      evidence.push(`User-Agent claims ${uaBot.name} and IP ${ip} is inside ${uaBot.operator}'s published ranges.`);
      return { tier: "verified", method: "ip-range", agent: `${uaBot.name} (${uaBot.operator})`, agentId: uaBot.id, evidence, signals };
    }
    evidence.push(
      ipCheck === "no-match"
        ? `User-Agent claims ${uaBot.name} but IP ${ip ?? "?"} is NOT in ${uaBot.operator}'s published ranges (possible spoof).`
        : `User-Agent claims ${uaBot.name}; no published ranges available to confirm.`,
    );
    return { tier: "claimed", method: "user-agent", agent: `${uaBot.name} (${uaBot.operator}, unverified)`, agentId: uaBot.id, evidence, signals };
  }

  if (!uaBot) {
    const ipBot = await findBotByIp(ip);
    if (ipBot) {
      signals.ip = "match";
      evidence.push(`No bot User-Agent, but IP ${ip} is inside ${ipBot.operator}'s published ${ipBot.name} ranges.`);
      return { tier: "verified", method: "ip-range", agent: `${ipBot.name} (${ipBot.operator})`, agentId: ipBot.id, evidence, signals };
    }
  }

  // 4. Weak signals only
  if (uaBot) {
    evidence.push(`User-Agent looks scripted (${uaBot.name}).`);
    return { tier: "claimed", method: "user-agent", agent: "Unidentified agent", agentId: "unknown", evidence, signals };
  }
  if (wba.status === "invalid" || poppy.status === "invalid" || poppy.status === "disabled") {
    return { tier: "claimed", method: "none", agent: "Unidentified agent (failed credential)", agentId: "unknown", evidence, signals };
  }
  return { tier: "human", method: "none", agent: "Human browser", agentId: "human", evidence: ["No agent signals."], signals };
}

export function isAgent(v: AgentVerdict) {
  return v.tier !== "human";
}
