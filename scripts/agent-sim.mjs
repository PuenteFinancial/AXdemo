#!/usr/bin/env node
/**
 * Agent simulator: walks the whole demo the way an AI agent and then a person would.
 *
 *   npm run dev            (in one terminal)
 *   npm run agent-sim      (in another; or: node scripts/agent-sim.mjs https://agent-demo.example.com)
 *
 * Signs requests with Web Bot Auth (RFC 9421 + draft-ietf-webbotauth-httpsig-protocol)
 * using the public DEMO test key, so the gateway can verify it.
 * The signing code here is written independently of gateway/ on purpose,
 * so the two cross-check each other.
 */
import { readFileSync } from "node:fs";
import { webcrypto as crypto } from "node:crypto";

const BASE = (process.argv[2] ?? process.env.AX_BASE ?? "http://localhost:3000").replace(/\/$/, "");
const key = JSON.parse(readFileSync(new URL("./demo-agent-key.json", import.meta.url)));
const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString("base64");
const b64url = (u8) => Buffer.from(u8).toString("base64url");

const privKey = await crypto.subtle.importKey("jwk", key.privateJwk, { name: "Ed25519" }, false, ["sign"]);

async function signedHeaders(url, { tamper = false } = {}) {
  const u = new URL(url);
  const created = Math.floor(Date.now() / 1000);
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const sigAgent = `sig1="${key.signatureAgent}"`;
  const params = `("@authority" "signature-agent";key="sig1");created=${created};expires=${created + 300};keyid="${key.keyid}";alg="ed25519";nonce="${nonce}";tag="web-bot-auth"`;
  const base = [`"@authority": ${u.host}`, `"signature-agent";key="sig1": "${key.signatureAgent}"`, `"@signature-params": ${params}`].join("\n");
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, privKey, enc.encode(base)));
  if (tamper) sig[0] ^= 0xff;
  return {
    "user-agent": "Mozilla/5.0 (compatible; AXDemoAgent/0.1; +https://demo-agent.example)",
    "signature-agent": sigAgent,
    "signature-input": `sig1=${params}`,
    signature: `sig1=:${b64(sig)}:`,
  };
}

async function demoPoppyToken() {
  // A JWT "issued" by the demo issuer, signed with the same public test key.
  const header = b64url(enc.encode(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: key.keyid })));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(
    enc.encode(
      JSON.stringify({ iss: key.signatureAgent, aud: process.env.AX_PUBLIC_ORIGIN ?? BASE, sub: "user-demo-123", client_id: "https://demo-agent.example/client.json", scope: "quote:estimate", iat: now, exp: now + 300 }),
    ),
  );
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, privKey, enc.encode(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(sig)}`;
}

let failures = 0;
function check(name, cond, extra = "") {
  console.log(`${cond ? "  ✓" : "  ✗"} ${name}${extra ? `  ${extra}` : ""}`);
  if (!cond) failures++;
}

console.log(`AX agent simulator → ${BASE}\n`);

// 1. A human browser gets the JS form.
console.log("1. Human browser asks for /quote");
let r = await fetch(`${BASE}/quote`, { headers: { "user-agent": "Mozilla/5.0 (Macintosh) Safari/605.1.15" } });
let text = await r.text();
check("served the human form", r.headers.get("x-ax-tier") === "human" && text.includes("enable JavaScript"), `tier=${r.headers.get("x-ax-tier")}`);
check("price is NOT in the raw HTML (JS-only trap)", !/\$\d+\.\d{2}\/mo/.test(text));

// 2. Unsigned bot claiming ChatGPT-User: routed to lane, but only "claimed".
console.log("\n2. Unsigned request claiming to be ChatGPT-User");
r = await fetch(`${BASE}/quote`, { headers: { "user-agent": "Mozilla/5.0; compatible; ChatGPT-User/1.0; +https://openai.com/bot", accept: "text/markdown" } });
text = await r.text();
check("routed to the agent lane", text.includes("agent quote lane"));
check("tier is claimed, not verified", r.headers.get("x-ax-tier") === "claimed", `tier=${r.headers.get("x-ax-tier")} method=${r.headers.get("x-ax-method")}`);

// 3. Tampered signature.
console.log("\n3. Web Bot Auth signature that has been tampered with");
r = await fetch(`${BASE}/quote`, { headers: { ...(await signedHeaders(`${BASE}/quote`, { tamper: true })), accept: "text/markdown" } });
await r.text();
check("rejected (tier claimed)", r.headers.get("x-ax-tier") === "claimed", `tier=${r.headers.get("x-ax-tier")}`);

// 4. Properly signed agent.
console.log("\n4. Signed demo agent asks for /quote");
r = await fetch(`${BASE}/quote`, { headers: { ...(await signedHeaders(`${BASE}/quote`)), accept: "text/markdown" } });
text = await r.text();
check("verified via web-bot-auth", r.headers.get("x-ax-tier") === "verified" && r.headers.get("x-ax-method") === "web-bot-auth", `tier=${r.headers.get("x-ax-tier")} method=${r.headers.get("x-ax-method")}`);
check("got markdown lane", /^# Acme Renters Insurance: agent quote lane/m.test(text));
const sid = text.match(/sid=(as_[\w-]+)/)?.[1];
check("lane gave a session id", !!sid, sid);

// 5. Estimate (markdown) with resume link.
console.log("\n5. Signed agent asks for an estimate");
const estUrl = `${BASE}/agent/estimate?sid=${sid}&zip=94110&personalProperty=40000&liability=300000&deductible=500&pets=cat&goal=${encodeURIComponent("moving in March, call me at 415-555-0100, wants cover for a laptop")}&format=md`;
r = await fetch(estUrl, { headers: await signedHeaders(estUrl) });
text = await r.text();
const range = text.match(/\$(\d+)–\$(\d+)\/month/);
check("estimate range returned", r.ok && !!range, range?.[0]);
const resumeUrl = text.match(/(https?:\/\/\S+\/resume\?t=\S+)/)?.[1];
check("resume link returned", !!resumeUrl);

// 6. PII is refused.
console.log("\n6. Agent tries to send personal data");
r = await fetch(`${BASE}/api/estimate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ zip: "94110", email: "x@example.com" }) });
check("rejected with 400", r.status === 400);

// 7. Person opens the link and consents.
console.log("\n7. The person opens the resume link and consents");
r = await fetch(resumeUrl.replace(/^https?:\/\/[^/]+/, BASE));
text = await r.text();
check("consent page names the agent", text.includes("AX Demo Agent") && text.includes("Continue the quote"));
const t = new URL(resumeUrl).searchParams.get("t");
r = await fetch(`${BASE}/api/consent`, { method: "POST", body: new URLSearchParams({ t, choice: "yes", agree: "yes" }), redirect: "manual" });
const loc = r.headers.get("location") ?? "";
check("redirected to prefilled form", r.status === 303 && loc.includes("/quote?p="), `${r.status}`);
const prefill = new URL(loc).searchParams.get("p");
r = await fetch(`${BASE}/quote?p=${prefill}`, { headers: { "user-agent": "Mozilla/5.0 Safari" } });
text = await r.text();
check("human form shows the prefill banner", text.includes("Prefilled from your assistant"));

// 8. Lead submitted.
console.log("\n8. The person submits the quote");
r = await fetch(`${BASE}/api/lead`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ inputs: { zip: "94110", personalProperty: 40000, liability: 300000, deductible: 500, pets: "cat" }, prefill }),
});
const lead = await r.json();
check("lead attributed to the agent", lead.ok && lead.attributedTo?.includes("AX Demo Agent"), `${lead.reference} $${lead.monthly}/mo`);

// 9. Poppy / OAuth path.
console.log("\n9. OAuth/Poppy bearer token (demo issuer)");
r = await fetch(`${BASE}/api/estimate`, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${await demoPoppyToken()}` },
  body: JSON.stringify({ zip: "10001" }),
});
const pj = await r.json();
check("verified via poppy-oauth", pj.verification?.method === "poppy-oauth", `${pj.verification?.tier} ${pj.verification?.method}`);

// 10. MCP.
console.log("\n10. MCP client");
const mcp = (body) => fetch(`${BASE}/api/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(body) }).then((x) => x.json());
const init = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agent-sim", version: "0" } } });
check("initialize", init.result?.serverInfo?.name === "acme-renters-demo");
const tools = await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" });
check("tools/list", tools.result?.tools?.some((x) => x.name === "estimate_renters_quote"));
const call = await mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "estimate_renters_quote", arguments: { zip: "60614", pets: "dog" } } });
check("tools/call returns estimate + resume link", !!call.result?.structuredContent?.resume?.url, `$${call.result?.structuredContent?.estimate?.monthlyLow}–$${call.result?.structuredContent?.estimate?.monthlyHigh}`);

// 10b. Intent logging.
console.log("\n10b. Intent logging");
await fetch(`${BASE}/?utm_source=chatgpt.com`, { headers: { "user-agent": "Mozilla/5.0 Safari", referer: "https://chatgpt.com/" } }).then((x) => x.text());
await fetch(`${BASE}/api/estimate`, { method: "POST", headers: { "content-type": "application/json", "user-agent": "Claude-User/1.0" }, body: JSON.stringify({ zip: "9411", squareFeet: 700 }) }).then((x) => x.text());
await new Promise((res) => setTimeout(res, 500));

// 11. Attribution chain.
console.log("\n11. Attribution log for this session");
const { events } = await fetch(`${BASE}/api/events`).then((x) => x.json());
const chain = events.filter((e) => e.sessionId === sid).reverse();
for (const e of chain) console.log(`     ${e.ts.slice(11, 19)}  ${e.type.padEnd(20)} ${e.tier}/${e.method}`);
const types = chain.map((e) => e.type);
check(
  "full chain agent → lead",
  ["agent_request", "estimate_served", "resume_link_issued", "resume_opened", "consent_given", "quote_viewed", "lead_submitted"].every((x) => types.includes(x)),
);

const reqLogged = events.some((e) => e.type === "request" && e.sessionId === sid && e.data?.routedTo === "/agent/quote") || events.some((e) => e.type === "request" && e.data?.routedTo === "/agent/quote");
check("agent requests logged with routing", reqLogged);
check("AI-referred person logged", events.some((e) => e.type === "ai_referral" && /chatgpt/i.test(String(e.data?.aiSource))));
const rej = events.find((e) => e.type === "estimate_rejected" && e.data?.fieldsSent?.includes("squareFeet"));
check("rejected estimate logged with unsupported field", !!rej, rej?.data?.errors?.[0]);
check("MCP calls logged", events.some((e) => e.type === "mcp_call" && e.data?.tool === "estimate_renters_quote"));
const served = events.find((e) => e.type === "estimate_served" && e.sessionId === sid);
check("goal logged with phone number scrubbed", served?.data?.goal?.includes("[number]") && !served.data.goal.includes("555"), served?.data?.goal);
r = await fetch(`${BASE}/quote`, { headers: { "user-agent": "Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36 Claude-Agent/1.0" } });
await r.text();
check("Claude-Agent (Duet) detected", r.headers.get("x-ax-tier") === "claimed", `tier=${r.headers.get("x-ax-tier")}`);
const poppy = await fetch(`${BASE}/.well-known/poppy.json`).then((x) => x.json());
check("poppy.json lists the MCP server", poppy.protocol_version === "1.0" && poppy.apis?.[0]?.type === "mcp");
r = await fetch(`${BASE}/quote?ax=human`);
check("human form has a visible agent note", (await r.text()).includes('id="agent-note"'));
const page = await fetch(`${BASE}/demo/agents`).then((x) => x.text());
check("agent activity page renders", page.includes("Where agents get stuck") && page.includes("squareFeet"));

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
