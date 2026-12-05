/**
 * Signed, stateless tokens for the handoff (resume link) and for passing the
 * gateway's verdict to the app. HMAC-SHA256 over a base64url JSON payload.
 *
 * Stateless on purpose: works on Vercel or a Worker with no database. The
 * resume token carries ONLY non-PII quote inputs plus attribution.
 */
import { bytesToB64url, b64ToBytes } from "./sfv";

function secret(): string {
  const s = typeof process !== "undefined" ? process.env?.AX_SIGNING_SECRET : undefined;
  if (s && s.length >= 16) return s;
  if (typeof process !== "undefined" && process.env?.VERCEL_ENV === "production") {
    console.warn("[ax] AX_SIGNING_SECRET is not set: using the insecure dev secret");
  }
  return "dev-only-insecure-secret-change-me";
}

let keyPromise: Promise<CryptoKey> | null = null;
let keyFor = "";
function hmacKey() {
  const s = secret();
  if (!keyPromise || keyFor !== s) {
    keyFor = s;
    keyPromise = crypto.subtle.importKey("raw", new TextEncoder().encode(s), { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
      "verify",
    ]);
  }
  return keyPromise;
}

export async function sign(payload: object): Promise<string> {
  const body = bytesToB64url(new TextEncoder().encode(JSON.stringify(payload)));
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(body));
  return `${body}.${bytesToB64url(new Uint8Array(mac))}`;
}

export async function verify<T extends { exp?: number }>(token: string | null | undefined): Promise<T | null> {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(),
      b64ToBytes(mac) as BufferSource,
      new TextEncoder().encode(body),
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64ToBytes(body))) as T;
    if (payload.exp && payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

export function randomId(prefix: string): string {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return `${prefix}_${bytesToB64url(b)}`;
}
