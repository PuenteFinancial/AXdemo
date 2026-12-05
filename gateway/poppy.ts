/**
 * Poppy / OAuth hook: delegated, user-approved agent access.
 *
 * Poppy (Personal Agent Protocol) builds on MCP's OAuth authorization:
 * the agent identifies itself with a Client ID Metadata Document (its
 * client_id is an https URL), authenticates with its own signing key, and
 * gets an access token scoped to what the user approved.
 *
 * GUESS: the public material we could read (WorkOS/Auth0 announcements)
 * doesn't spell out token claims or discovery file names, so this hook does
 * the generic, standards-based part only:
 *   - Authorization: Bearer <JWT>
 *   - verify against the configured issuer's JWKS (RFC 8414 metadata -> jwks_uri)
 *   - require aud = this site, and a client_id claim that is an https URL (CIMD)
 *   - read the scopes the user granted
 * Swap in your Poppy provider's SDK (WorkOS AuthKit, Auth0, Descope) here.
 *
 * Config (env):
 *   POPPY_ISSUER      e.g. https://auth.example.com   (unset = hook disabled)
 *   POPPY_JWKS_URL    optional override of the issuer's jwks_uri
 *   AX_PUBLIC_ORIGIN  expected audience, e.g. https://agent-demo.puentefinancial.com
 *
 * The demo agent can also mint a token from its public test key (issuer
 * https://demo-agent.example) so the path can be exercised locally.
 */
import { jwtVerify, createRemoteJWKSet, createLocalJWKSet, type JWTPayload, type JSONWebKeySet } from "jose";
import demoKey from "../scripts/demo-agent-key.json";

export type PoppyResult =
  | { status: "absent" }
  | { status: "disabled"; reason: string }
  | { status: "verified"; issuer: string; clientId: string; subject?: string; scopes: string[] }
  | { status: "invalid"; reason: string };

const DEMO_ISSUER = demoKey.signatureAgent;
const demoJwks = createLocalJWKSet({ keys: [demoKey.publicJwk] } as JSONWebKeySet);
let remote: { issuer: string; jwks: ReturnType<typeof createRemoteJWKSet> } | null = null;

export async function verifyPoppy(headers: Headers, audience: string): Promise<PoppyResult> {
  const auth = headers.get("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) return { status: "absent" };
  const token = auth.slice(7).trim();

  let iss: string | undefined;
  try {
    iss = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).iss;
  } catch {
    return { status: "invalid", reason: "bearer token is not a JWT" };
  }

  try {
    let payload: JWTPayload;
    if (iss === DEMO_ISSUER) {
      ({ payload } = await jwtVerify(token, demoJwks, { issuer: DEMO_ISSUER, audience }));
    } else {
      const issuer = process.env.POPPY_ISSUER;
      if (!issuer) return { status: "disabled", reason: "POPPY_ISSUER not configured" };
      if (iss !== issuer) return { status: "invalid", reason: "untrusted issuer" };
      const jwks = await getRemoteJwks(issuer);
      ({ payload } = await jwtVerify(token, jwks, { issuer, audience }));
    }
    const clientId = String(payload.client_id ?? payload.azp ?? "");
    if (!/^https:\/\//.test(clientId)) {
      return { status: "invalid", reason: "client_id must be an https URL (Client ID Metadata Document)" };
    }
    const scopes = String(payload.scope ?? "").split(" ").filter(Boolean);
    return { status: "verified", issuer: String(payload.iss), clientId, subject: payload.sub, scopes };
  } catch (e) {
    return { status: "invalid", reason: (e as Error).message };
  }
}

async function getRemoteJwks(issuer: string) {
  if (remote?.issuer === issuer) return remote.jwks;
  let jwksUrl = process.env.POPPY_JWKS_URL;
  if (!jwksUrl) {
    const res = await fetch(new URL("/.well-known/oauth-authorization-server", issuer), {
      signal: AbortSignal.timeout(3000),
    });
    jwksUrl = ((await res.json()) as { jwks_uri: string }).jwks_uri;
  }
  remote = { issuer, jwks: createRemoteJWKSet(new URL(jwksUrl)) };
  return remote.jwks;
}
