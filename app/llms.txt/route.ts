import { publicOrigin } from "@/lib/verdict";
import { DEMO_NOTICE } from "@/lib/agentLane";

export function GET(req: Request) {
  const o = publicOrigin(req);
  return new Response(
    `# Acme Renters Insurance (DEMO)

> ${DEMO_NOTICE}

Renters insurance quotes. AI agents can get an estimate range without personal data, then hand the person a resume link to finish the quote.

## Agent lane
- [Quote lane (markdown)](${o}/agent/quote?format=md): how to get an estimate, field list
- [Estimate API](${o}/api/estimate): POST JSON, returns estimate range + resume link
- [MCP server](${o}/api/mcp): Streamable HTTP, tools estimate_renters_quote and describe_quote_fields
- [Poppy discovery](${o}/.well-known/poppy.json): Personal Agent Protocol 1.0

Optional: send \`goal\`, one sentence on what the person wants (no personal details). It helps us improve this lane.

## Identity
Sign requests with Web Bot Auth (HTTP Message Signatures, tag="web-bot-auth") to be verified and credited for the referral. Unsigned agents still get estimates.

## Rules
- Never send names, emails, phone numbers, birth dates, or street addresses.
- The person, not the agent, completes the final quote and consents to sharing.
`,
    { headers: { "content-type": "text/markdown; charset=utf-8" } },
  );
}
