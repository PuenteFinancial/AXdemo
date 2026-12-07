# AX demo: agent gateway for insurance quotes

**DEMO ONLY.** "Acme Renters Insurance" is fictional. It sells nothing, its prices are invented, and the site never collects real personal data.

The demo shows how a gateway in front of an insurer's quote site can turn AI agent traffic into human leads:

1. **Verify the agent.** Web Bot Auth signatures, the operator's published IP ranges, an OAuth/Poppy token hook, and the User-Agent as a weak hint.
2. **Serve an agent lane.** No-JS HTML, markdown, JSON, and MCP. It returns an estimate range from non-personal inputs only.
3. **Hand off to the person.** A signed resume link. The person (never the agent) consents and lands on the human form, prefilled.
4. **Attribute.** Every step is logged against one agent session, from first request through to the lead.

## Run it

```bash
npm install
npm run dev                 # http://localhost:3000
npm run agent-sim           # in another terminal: walks the full agent → person → lead flow (29 checks)
```

To see the gateway's view of you, open `/demo`. Add `?ax=agent` or `?ax=human` to `/quote` to preview either lane in a browser.

| Path | What it is |
|---|---|
| `/` , `/quote` | The "typical insurer": a 7-step JS-only form with a canvas human check and a price that only appears in the browser |
| `/agent/quote` | Agent lane (HTML without JS by default, `?format=md` or `Accept: text/markdown` for markdown, `?format=json` for JSON). Agents asking for `/quote` are rewritten here |
| `/agent/estimate?zip=…` | Estimate + resume link, plain GET so URL-only agents can use it |
| `/api/estimate` | JSON API |
| `/api/mcp` | MCP server (Streamable HTTP, stateless). Tools: `estimate_renters_quote`, `describe_quote_fields` |
| `/resume?t=…` | Consent page. Refuses agents: consent must come from the person |
| `/api/lead` | Lead submit. Receives only non-PII rating inputs + attribution token |
| `/demo`, `/api/events` | Attribution log and funnel |
| `/demo/agents` | Everything agents did: per-agent table, where they got stuck, what they asked for, people referred by AI, live activity stream |
| `/llms.txt`, `/robots.txt`, `/.well-known/poppy.json` | Discovery (Poppy 1.0 file lists the MCP server for personal agents like Muse) |

## What gets logged

Every event goes to the function log as one JSON line (`{"ax_event": …}`) and to the store.

| Event | When | Intent captured |
|---|---|---|
| `request` | Any request the gateway classes as an agent (logged from `proxy.ts` after the response, so no added latency) | path, query (personal-looking values redacted), whether it was rerouted, format wanted (html/markdown/json), referrer, UA, verification evidence |
| `ai_referral` | A person arriving from an AI assistant (Referer chatgpt.com, perplexity.ai, claude.ai… or `utm_source`) | assistant, landing page |
| `estimate_served` `goal` | Agent sent the optional `goal` field ("what is the person trying to do?") | one sentence, emails/phone numbers scrubbed: the closest thing to the original prompt |
| `estimate_rejected` | Agent input we couldn't use | error messages, field **names** sent (unsupported fields = feature ideas) |
| `mcp_call` | Any MCP method or tool call | method, tool, argument names |
| `agent_request`, `estimate_served`, `resume_link_issued`, `resume_opened`, `consent_given`, `quote_viewed`, `lead_submitted` | The attribution funnel | session id ties them together |

IP addresses and personal field values are never stored.

## Layout

```
proxy.ts            Vercel Routing Middleware (Next.js 16 "proxy"). The only Next-specific gateway file
gateway/            Framework-free (fetch + WebCrypto). Ports to a Cloudflare Worker as-is
  classify.ts       Combines signals into verified / claimed / human
  webBotAuth.ts     RFC 9421 + draft-ietf-webbotauth-httpsig-protocol verification
  sfv.ts            Structured Field Values parser
  bots.ts           Known agents: UA tokens + published IP-range URLs
  ipRanges.ts       CIDR matching + cached range fetches
  poppy.ts          OAuth/Poppy bearer-token hook
  token.ts          HMAC-signed stateless tokens (resume / prefill)
  knownSigners.ts   Signers we can name (ChatGPT agent, demo agent)
lib/                Pricing model, agent-lane renderers, attribution store
app/                Pages and route handlers
scripts/agent-sim.mjs  Signing agent simulator / end-to-end test
```

## Environment variables

| Name | Needed | Purpose |
|---|---|---|
| `AX_SIGNING_SECRET` | **Yes in production** | HMAC key for resume/prefill tokens (32+ random chars). Falls back to an insecure dev value |
| `AX_PUBLIC_ORIGIN` | Recommended | e.g. `https://agent-demo.puentefinancial.com`. Used in links and as the OAuth audience |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Optional | Persist the attribution log across serverless instances (Vercel Marketplace → Upstash Redis). Without them the log is in memory per instance |
| `POPPY_ISSUER`, `POPPY_JWKS_URL` | Optional | Turn on OAuth/Poppy verification for a real issuer |
| `AX_EXTRA_IP_RANGES` | Testing | JSON like `{"chatgpt-user":["203.0.113.0/24"]}` to add ranges |

## Deploy to Vercel on a subdomain

This is a separate Vercel project. It does not touch the main puentefinancial.com site.

1. Vercel → **Add New… → Project** → import `PuenteFinancial/AXdemo`. Framework preset: Next.js. Defaults are fine.
2. Before the first deploy, add the env vars `AX_SIGNING_SECRET` (run `openssl rand -base64 32`) and `AX_PUBLIC_ORIGIN`.
3. Deploy, then **Settings → Domains → Add** `agent-demo.puentefinancial.com`. Because puentefinancial.com already uses Vercel DNS, the subdomain usually attaches automatically. If DNS is elsewhere, add the CNAME Vercel shows.
4. Optional: **Storage → Upstash Redis** to keep the attribution log across instances.
5. Check it with `node scripts/agent-sim.mjs https://agent-demo.puentefinancial.com`.

## Assumptions and guesses to confirm

- **Poppy.** The public docs we found (WorkOS, Auth0, Descope announcements) don't spell out token claims or discovery files. The hook does the generic OAuth part: a JWT from a configured issuer, `aud` = this site, and an https `client_id` (Client ID Metadata Document). Swap in your provider's SDK when you pick one.
- **Web Bot Auth.** This verifies Ed25519 only, and rebuilds `@signature-params` from the raw header. The nonce replay cache is in memory. The ChatGPT signer entry assumes OpenAI signs as `https://chatgpt.com`.
- **IP-range URLs** in `gateway/bots.ts` come from operator docs. They change occasionally. Anthropic doesn't publish per-bot ranges that we know of, so Claude-User is UA-only here.
- **Policy choices.** Unverified agents still get estimates, because the data is public and non-PII, but they are tagged `claimed` in attribution. Headless browsers and scripted clients count as agents. Agents can't open the consent page.
- **The pricing model** is invented.
