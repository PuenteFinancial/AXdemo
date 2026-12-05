/**
 * Signers we recognise by name. A valid Web Bot Auth signature from a signer
 * NOT on this list is still accepted as "verified, unlisted signer" (the
 * crypto is sound; we just can't put a brand name on it).
 *
 * `jwks` inline = don't fetch the directory (used for the demo agent, whose
 * domain is a reserved .example name that cannot be fetched).
 * `jwks` omitted = fetch <origin>/.well-known/http-message-signatures-directory.
 */
import demoKey from "../scripts/demo-agent-key.json";
import type { Jwk } from "./webBotAuth";

export interface KnownSigner {
  id: string;
  name: string;
  operator: string;
  origins: string[];
  jwks?: { keys: Jwk[] };
  note?: string;
}

export const KNOWN_SIGNERS: KnownSigner[] = [
  {
    id: "openai-chatgpt",
    name: "ChatGPT agent",
    operator: "OpenAI",
    origins: ["https://chatgpt.com"],
    note: "GUESS to confirm: OpenAI documents Web Bot Auth signing for ChatGPT agent with Signature-Agent https://chatgpt.com.",
  },
  {
    id: "demo-agent",
    name: "AX Demo Agent",
    operator: "This demo (scripts/agent-sim.mjs)",
    origins: [demoKey.signatureAgent],
    jwks: { keys: [demoKey.publicJwk as Jwk] },
    note: "Test key is public on purpose. Anyone can sign as the demo agent.",
  },
];
