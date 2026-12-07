/**
 * Known AI agents and crawlers: the User-Agent token each one sends, and the
 * IP-range file its operator publishes (if any).
 *
 * UA alone is a WEAK signal (anyone can send "ChatGPT-User"). A UA claim
 * becomes verified when the client IP falls inside the operator's published
 * ranges for that same bot.
 *
 * Range URLs were taken from operator docs as of Dec 2026. GUESS to re-check
 * before relying on them: they move occasionally, and Anthropic does not (to
 * our knowledge) publish per-bot ranges, so Claude-User is UA-only here.
 */
export type BotPurpose = "user-fetch" | "search" | "training" | "browser-agent";

export interface BotDef {
  id: string;
  name: string;
  operator: string;
  purpose: BotPurpose;
  ua: RegExp;
  rangesUrl?: string;
}

export const BOTS: BotDef[] = [
  { id: "chatgpt-user", name: "ChatGPT-User", operator: "OpenAI", purpose: "user-fetch", ua: /ChatGPT-User/i, rangesUrl: "https://openai.com/chatgpt-user.json" },
  { id: "oai-searchbot", name: "OAI-SearchBot", operator: "OpenAI", purpose: "search", ua: /OAI-SearchBot/i, rangesUrl: "https://openai.com/searchbot.json" },
  { id: "gptbot", name: "GPTBot", operator: "OpenAI", purpose: "training", ua: /GPTBot/i, rangesUrl: "https://openai.com/gptbot.json" },
  // Duet and other Claude browser agents: a normal browser UA containing a Claude-Agent token.
  // Anthropic lists IPs at claude.com/.well-known/sail, a draft format we don't parse yet (UA-only for now).
  { id: "claude-agent", name: "Claude-Agent (Duet)", operator: "Anthropic", purpose: "browser-agent", ua: /Claude-Agent/i },
  { id: "claude-user", name: "Claude-User", operator: "Anthropic", purpose: "user-fetch", ua: /Claude-User/i },
  { id: "claude-searchbot", name: "Claude-SearchBot", operator: "Anthropic", purpose: "search", ua: /Claude-SearchBot/i },
  { id: "claudebot", name: "ClaudeBot", operator: "Anthropic", purpose: "training", ua: /ClaudeBot/i },
  { id: "perplexity-user", name: "Perplexity-User", operator: "Perplexity", purpose: "user-fetch", ua: /Perplexity-User/i, rangesUrl: "https://www.perplexity.com/perplexity-user.json" },
  { id: "perplexitybot", name: "PerplexityBot", operator: "Perplexity", purpose: "search", ua: /PerplexityBot/i, rangesUrl: "https://www.perplexity.com/perplexitybot.json" },
  { id: "google-user", name: "Google user-triggered fetcher", operator: "Google", purpose: "user-fetch", ua: /Google-(?:NotebookLM|Agent|CloudVertexBot)|GoogleAgent/i, rangesUrl: "https://developers.google.com/static/search/apis/ipranges/user-triggered-fetchers.json" },
  { id: "googlebot", name: "Googlebot", operator: "Google", purpose: "search", ua: /Googlebot/i, rangesUrl: "https://developers.google.com/static/search/apis/ipranges/googlebot.json" },
  { id: "bingbot", name: "Bingbot", operator: "Microsoft", purpose: "search", ua: /bingbot/i, rangesUrl: "https://www.bing.com/toolbox/bingbot.json" },
  { id: "applebot", name: "Applebot", operator: "Apple", purpose: "search", ua: /Applebot/i },
  { id: "meta-agent", name: "Meta-ExternalAgent", operator: "Meta", purpose: "user-fetch", ua: /meta-external(?:agent|fetcher)/i },
  { id: "mistral-user", name: "MistralAI-User", operator: "Mistral", purpose: "user-fetch", ua: /MistralAI-User/i },
  { id: "duckassist", name: "DuckAssistBot", operator: "DuckDuckGo", purpose: "user-fetch", ua: /DuckAssistBot/i },
  { id: "amazonbot", name: "Amazonbot", operator: "Amazon", purpose: "search", ua: /Amazonbot/i },
  // Generic signals for scripted clients (no operator, never verifiable by IP).
  { id: "generic-agent", name: "Unidentified script/agent", operator: "unknown", purpose: "user-fetch", ua: /\b(?:python-requests|curl|wget|httpx|node-fetch|undici|axios|Go-http-client|okhttp|HeadlessChrome|Playwright|Puppeteer)\b/i },
];

export function matchBotByUA(ua: string | null): BotDef | null {
  if (!ua) return null;
  return BOTS.find((b) => b.ua.test(ua)) ?? null;
}
