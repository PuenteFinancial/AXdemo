/**
 * Check a client IP against an operator's published range file.
 * The files share Google's format: {"prefixes":[{"ipv4Prefix":"1.2.3.0/24"},{"ipv6Prefix":"2001:db8::/32"}]}
 *
 * Fetched lazily and cached in memory for 6 hours per instance. If a file
 * can't be fetched, the IP check returns "unknown" (never "verified").
 *
 * AX_EXTRA_IP_RANGES (env, JSON {"chatgpt-user":["127.0.0.1/32"]}) lets you
 * add ranges for local testing.
 */
import { BOTS, type BotDef } from "./bots";

const cache = new Map<string, { at: number; cidrs: string[] }>();
const TTL_MS = 6 * 3600_000;

export type IpCheck = "match" | "no-match" | "unknown";

export async function checkIpForBot(
  bot: BotDef,
  ip: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<IpCheck> {
  if (!ip) return "unknown";
  const cidrs = [...extraRanges(bot.id)];
  if (bot.rangesUrl) {
    const published = await loadRanges(bot.rangesUrl, fetchImpl);
    if (published) cidrs.push(...published);
    else if (cidrs.length === 0) return "unknown";
  } else if (cidrs.length === 0) {
    return "unknown";
  }
  return cidrs.some((c) => ipInCidr(ip, c)) ? "match" : "no-match";
}

/** For a request with no bot UA: does its IP belong to ANY published bot range? */
export async function findBotByIp(ip: string | null, fetchImpl: typeof fetch = fetch): Promise<BotDef | null> {
  if (!ip) return null;
  const candidates = BOTS.filter((b) => b.rangesUrl || extraRanges(b.id).length > 0);
  const results = await Promise.all(candidates.map((b) => checkIpForBot(b, ip, fetchImpl)));
  return candidates[results.indexOf("match")] ?? null;
}

function extraRanges(botId: string): string[] {
  const raw = typeof process !== "undefined" ? process.env?.AX_EXTRA_IP_RANGES : undefined;
  if (!raw) return [];
  try {
    return (JSON.parse(raw) as Record<string, string[]>)[botId] ?? [];
  } catch {
    return [];
  }
}

async function loadRanges(url: string, fetchImpl: typeof fetch): Promise<string[] | null> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.cidrs;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as { prefixes?: { ipv4Prefix?: string; ipv6Prefix?: string }[] };
    const cidrs = (body.prefixes ?? []).map((p) => p.ipv4Prefix ?? p.ipv6Prefix).filter(Boolean) as string[];
    cache.set(url, { at: Date.now(), cidrs });
    return cidrs;
  } catch {
    // Cache the failure briefly so a dead URL doesn't slow every request.
    cache.set(url, { at: Date.now() - TTL_MS + 60_000, cidrs: hit?.cidrs ?? [] });
    return hit?.cidrs ?? null;
  }
}

export function ipInCidr(ip: string, cidr: string): boolean {
  const [range, bitsStr] = cidr.split("/");
  const a = parseIp(ip);
  const b = parseIp(range);
  if (!a || !b || a.length !== b.length) return false;
  const bits = bitsStr === undefined ? a.length * 8 : Number(bitsStr);
  for (let i = 0; i < a.length; i++) {
    const take = Math.max(0, Math.min(8, bits - i * 8));
    if (take === 0) return true;
    const mask = (0xff << (8 - take)) & 0xff;
    if ((a[i] & mask) !== (b[i] & mask)) return false;
  }
  return true;
}

function parseIp(ip: string): number[] | null {
  ip = ip.trim();
  if (ip.startsWith("::ffff:") && ip.includes(".")) ip = ip.slice(7);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const parts = ip.split(".").map(Number);
    return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
  }
  if (!ip.includes(":")) return null;
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined ? (tail ? tail.split(":") : []) : [];
  const groups = tail !== undefined ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    const n = parseInt(g || "0", 16);
    if (Number.isNaN(n) || n > 0xffff) return null;
    out.push(n >> 8, n & 0xff);
  }
  return out;
}

export function clientIp(headers: Headers, platform: "vercel" | "cloudflare" = "vercel"): string | null {
  // Only trust the header your platform overwrites; others can be spoofed by the client.
  if (platform === "cloudflare") return headers.get("cf-connecting-ip");
  return headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
}
