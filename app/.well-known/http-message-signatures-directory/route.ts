/**
 * The DEMO AGENT's public key directory (what a real signer such as
 * chatgpt.com publishes). Served here only so the demo is self-contained:
 * the gateway itself does not need it, it has the key inline.
 */
import demoKey from "@/scripts/demo-agent-key.json";

export function GET() {
  return new Response(JSON.stringify({ keys: [demoKey.publicJwk] }, null, 2), {
    headers: { "content-type": "application/http-message-signatures-directory+json", "cache-control": "max-age=86400" },
  });
}
