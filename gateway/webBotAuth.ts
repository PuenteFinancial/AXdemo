/**
 * Web Bot Auth verification (IETF draft-ietf-webbotauth-httpsig-protocol-01,
 * built on RFC 9421 HTTP Message Signatures).
 *
 * What a signed agent request looks like:
 *   Signature-Agent: sig1="https://chatgpt.com"
 *   Signature-Input: sig1=("@authority" "signature-agent";key="sig1");created=..;expires=..;keyid="<jwk thumbprint>";tag="web-bot-auth"
 *   Signature:       sig1=:<base64 signature>:
 *
 * The verifier fetches the signer's key directory at
 *   <Signature-Agent origin>/.well-known/http-message-signatures-directory
 * (a JWKS), picks the key whose RFC 7638/8037 thumbprint equals keyid, and
 * verifies the signature over the RFC 9421 signature base.
 *
 * Scope of this demo implementation (GUESS-level simplifications, marked):
 *  - Only ed25519 is supported (the draft also shows rsa-pss-sha512).
 *  - @signature-params is rebuilt from the raw Signature-Input text, which is
 *    byte-identical in every real-world signer we know of.
 *  - Nonce replay cache is in memory, per instance.
 *
 * Web APIs only (fetch + crypto.subtle): ports unchanged to a Cloudflare Worker.
 */
import {
  parseDictionary,
  isInnerList,
  serializeBareItem,
  serializeParams,
  bytesToB64url,
  type Item,
} from "./sfv";
import { KNOWN_SIGNERS, type KnownSigner } from "./knownSigners";

export const DIRECTORY_PATH = "/.well-known/http-message-signatures-directory";
const MAX_SKEW_S = 60;
const MAX_LIFETIME_S = 24 * 3600;

export interface Jwk {
  kty: string;
  crv?: string;
  x?: string;
  kid?: string;
  [k: string]: unknown;
}

export type WebBotAuthResult =
  | { status: "absent" }
  | {
      status: "verified";
      signatureAgent: string;
      keyid: string;
      signer: KnownSigner | null; // null = valid signature, but signer not on our list
      covered: string[];
    }
  | { status: "invalid"; reason: string; signatureAgent?: string };

/** The parts of an incoming request we need. Kept framework-neutral. */
export interface SignedRequestLike {
  method: string;
  url: string; // the public URL as the client sent it
  headers: Headers;
}

export async function verifyWebBotAuth(
  req: SignedRequestLike,
  opts: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<WebBotAuthResult> {
  const sigInputH = req.headers.get("signature-input");
  const sigH = req.headers.get("signature");
  if (!sigInputH || !sigH) return { status: "absent" };

  let agentUrl: string | undefined;
  try {
    const inputs = parseDictionary(sigInputH);
    const sigs = parseDictionary(sigH);

    // Find the signature labelled for Web Bot Auth.
    let label: string | undefined;
    for (const [k, e] of inputs) {
      if (isInnerList(e.member) && e.member.params.tag === "web-bot-auth") {
        label = k;
        break;
      }
    }
    if (!label) return { status: "invalid", reason: 'no signature with tag="web-bot-auth"' };

    const entry = inputs.get(label)!;
    if (!isInnerList(entry.member)) return { status: "invalid", reason: "malformed Signature-Input" };
    const { items, params } = entry.member;

    const sigEntry = sigs.get(label);
    if (!sigEntry || isInnerList(sigEntry.member) || !(sigEntry.member.value instanceof Uint8Array)) {
      return { status: "invalid", reason: `no Signature value for label ${label}` };
    }
    const signature = sigEntry.member.value;

    // Signature-Agent: dictionary form (current draft) or bare string (older drafts).
    agentUrl = readSignatureAgent(req.headers.get("signature-agent"), label);
    if (!agentUrl) return { status: "invalid", reason: "missing Signature-Agent" };

    // Required parameters.
    const now = Math.floor((opts.now ?? Date.now()) / 1000);
    const created = params.created;
    const expires = params.expires;
    const keyid = params.keyid;
    if (typeof created !== "number" || typeof expires !== "number" || typeof keyid !== "string") {
      return { status: "invalid", reason: "created, expires and keyid are required", signatureAgent: agentUrl };
    }
    if (created > now + MAX_SKEW_S) return { status: "invalid", reason: "created is in the future", signatureAgent: agentUrl };
    if (expires < now - MAX_SKEW_S) return { status: "invalid", reason: "signature expired", signatureAgent: agentUrl };
    if (expires - created > MAX_LIFETIME_S) return { status: "invalid", reason: "lifetime over 24h", signatureAgent: agentUrl };
    if (params.alg !== undefined && params.alg !== "ed25519") {
      return { status: "invalid", reason: `alg ${String(params.alg)} not supported by this demo`, signatureAgent: agentUrl };
    }

    // Required covered components.
    const names = items.map((it) => String(it.value));
    if (!names.includes("@authority") && !names.includes("@target-uri")) {
      return { status: "invalid", reason: "must cover @authority or @target-uri", signatureAgent: agentUrl };
    }
    if (!names.includes("signature-agent")) {
      return { status: "invalid", reason: "must cover signature-agent", signatureAgent: agentUrl };
    }

    // Replay check when a nonce is present (demo: in-memory, per instance).
    if (typeof params.nonce === "string") {
      if (seenNonce(params.nonce, expires)) {
        return { status: "invalid", reason: "nonce replayed", signatureAgent: agentUrl };
      }
    }

    // Build the RFC 9421 signature base.
    const base = buildSignatureBase(req, items, entry.raw);
    if (typeof base !== "string") return { status: "invalid", reason: base.error, signatureAgent: agentUrl };

    // Resolve keys: our known-signer registry first, otherwise fetch the directory.
    const signer = findKnownSigner(agentUrl);
    const jwks = signer?.jwks ?? (await fetchDirectory(agentUrl, opts.fetchImpl ?? fetch));
    const jwk = await findKey(jwks, keyid);
    if (!jwk) return { status: "invalid", reason: "keyid not found in signer directory", signatureAgent: agentUrl };
    if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519") {
      return { status: "invalid", reason: "only Ed25519 keys are supported by this demo", signatureAgent: agentUrl };
    }

    const key = await crypto.subtle.importKey("jwk", jwk as JsonWebKey, { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      signature as BufferSource,
      new TextEncoder().encode(base) as BufferSource,
    );
    if (!ok) return { status: "invalid", reason: "signature does not verify", signatureAgent: agentUrl };

    return { status: "verified", signatureAgent: agentUrl, keyid, signer, covered: names };
  } catch (e) {
    return { status: "invalid", reason: (e as Error).message, signatureAgent: agentUrl };
  }
}

function readSignatureAgent(header: string | null, label: string): string | undefined {
  if (!header) return undefined;
  const h = header.trim();
  if (h.startsWith('"')) return h.slice(1, -1); // legacy bare string
  try {
    const d = parseDictionary(h);
    const m = d.get(label)?.member;
    if (m && !isInnerList(m) && typeof m.value === "string") return m.value;
  } catch {
    /* fall through */
  }
  return undefined;
}

/** Public URL pieces, honouring the forwarding headers Vercel/Cloudflare set. */
function publicUrl(req: SignedRequestLike): URL {
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host) u.host = host;
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) u.protocol = proto.split(",")[0].trim() + ":";
  return u;
}

export function buildSignatureBase(
  req: SignedRequestLike,
  items: Item[],
  rawSignatureParams: string,
): string | { error: string } {
  const u = publicUrl(req);
  const lines: string[] = [];
  for (const it of items) {
    const name = String(it.value);
    const id = serializeBareItem(name) + serializeParams(it.params);
    let value: string;
    switch (name) {
      case "@authority":
        value = u.host.toLowerCase();
        break;
      case "@method":
        value = req.method.toUpperCase();
        break;
      case "@path":
        value = u.pathname;
        break;
      case "@query":
        value = u.search || "?";
        break;
      case "@target-uri":
        value = u.toString();
        break;
      case "@scheme":
        value = u.protocol.replace(":", "");
        break;
      default: {
        if (name.startsWith("@")) return { error: `component ${name} not supported by this demo` };
        const raw = req.headers.get(name);
        if (raw === null) return { error: `covered header ${name} is missing` };
        if (typeof it.params.key === "string") {
          const member = parseDictionary(raw).get(it.params.key);
          if (!member) return { error: `${name} has no member ${it.params.key}` };
          if (isInnerList(member.member)) return { error: "inner-list members not supported" };
          value = serializeBareItem(member.member.value) + serializeParams(member.member.params);
        } else {
          value = raw.trim();
        }
      }
    }
    lines.push(`${id}: ${value}`);
  }
  lines.push(`"@signature-params": ${rawSignatureParams}`);
  return lines.join("\n");
}

function findKnownSigner(agentUrl: string): KnownSigner | null {
  let origin: string;
  try {
    origin = new URL(agentUrl).origin;
  } catch {
    return null;
  }
  return KNOWN_SIGNERS.find((s) => s.origins.includes(origin)) ?? null;
}

const dirCache = new Map<string, { at: number; jwks: { keys: Jwk[] } }>();

async function fetchDirectory(agentUrl: string, fetchImpl: typeof fetch): Promise<{ keys: Jwk[] }> {
  const u = new URL(agentUrl);
  if (u.protocol !== "https:") throw new Error("Signature-Agent must be https");
  // Current draft: Signature-Agent is the signer origin. Older drafts sent the full directory URL.
  const dirUrl = u.pathname === "/" || u.pathname === "" ? u.origin + DIRECTORY_PATH : u.toString();
  const hit = dirCache.get(dirUrl);
  if (hit && Date.now() - hit.at < 3600_000) return hit.jwks;
  const res = await fetchImpl(dirUrl, {
    redirect: "manual", // the draft says redirects are not followed
    headers: { accept: "application/http-message-signatures-directory+json, application/json" },
    signal: AbortSignal.timeout(3000),
  });
  if (res.status !== 200) throw new Error(`key directory returned ${res.status}`);
  const jwks = (await res.json()) as { keys: Jwk[] };
  if (!Array.isArray(jwks.keys)) throw new Error("key directory is not a JWKS");
  dirCache.set(dirUrl, { at: Date.now(), jwks });
  return jwks;
}

/** RFC 7638 / RFC 8037 A.3 thumbprint for OKP keys. */
export async function jwkThumbprint(jwk: Jwk): Promise<string> {
  let canonical: string;
  if (jwk.kty === "OKP") canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  else if (jwk.kty === "EC") canonical = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  else if (jwk.kty === "RSA") canonical = JSON.stringify({ e: jwk.e, kty: jwk.kty, n: jwk.n });
  else throw new Error(`unsupported kty ${jwk.kty}`);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return bytesToB64url(new Uint8Array(digest));
}

async function findKey(jwks: { keys: Jwk[] }, keyid: string): Promise<Jwk | undefined> {
  for (const k of jwks.keys) {
    if (k.kid === keyid) return k;
    try {
      if ((await jwkThumbprint(k)) === keyid) return k;
    } catch {
      /* skip unsupported keys */
    }
  }
  return undefined;
}

const nonces = new Map<string, number>();
function seenNonce(nonce: string, expires: number): boolean {
  const now = Date.now() / 1000;
  if (nonces.size > 10_000) for (const [n, exp] of nonces) if (exp < now) nonces.delete(n);
  if (nonces.has(nonce)) return true;
  nonces.set(nonce, expires);
  return false;
}
