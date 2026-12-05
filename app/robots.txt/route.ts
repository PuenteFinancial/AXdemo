import { publicOrigin } from "@/lib/verdict";

export function GET(req: Request) {
  const o = publicOrigin(req);
  return new Response(
    `# DEMO site: fictional insurer. Agents are welcome in the agent lane.
User-agent: *
Allow: /agent/
Allow: /api/estimate
Allow: /api/mcp
Allow: /llms.txt
Disallow: /api/lead
Disallow: /resume

# Keep the demo out of search indexes.
User-agent: Googlebot
Disallow: /
User-agent: Bingbot
Disallow: /

Sitemap: ${o}/llms.txt
`,
    { headers: { "content-type": "text/plain; charset=utf-8" } },
  );
}
