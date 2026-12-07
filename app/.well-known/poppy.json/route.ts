/**
 * Poppy (Personal Agent Protocol 1.0) discovery file at /.well-known/poppy.json.
 * Tells personal agents (e.g. Meta's Muse) how to reach this business.
 * Fields follow the published 1.0 field list; no `auth` block because the
 * agent lane works signed out.
 */
import { publicOrigin } from "@/lib/verdict";
import { DEMO_NOTICE } from "@/lib/agentLane";

export function GET(req: Request) {
  const o = publicOrigin(req);
  return Response.json(
    {
      protocol_version: "1.0",
      organization: { name: "Acme Renters Insurance (DEMO, fictional)", domain: new URL(o).host },
      apis: [
        {
          type: "mcp",
          url: `${o}/api/mcp`,
          description: `${DEMO_NOTICE} Renters insurance estimate range from non-personal answers (ZIP, coverage, pets). Returns a resume link the person opens to consent and finish the quote.`,
        },
      ],
      web: { disabled: false },
    },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
