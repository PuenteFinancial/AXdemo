/**
 * Minimal MCP server (Streamable HTTP transport, stateless, JSON responses).
 * Tools:
 *   estimate_renters_quote  - estimate range + resume link from non-PII inputs
 *   describe_quote_fields   - field list and rules
 *
 * Hand-rolled rather than using the MCP SDK to keep the demo dependency-free
 * and portable to a Worker. Swap for @modelcontextprotocol/sdk when it grows.
 */
import { verdictFrom, publicOrigin } from "@/lib/verdict";
import { runEstimate, DEMO_NOTICE, estimateMarkdown, logRejected, asApiClient } from "@/lib/agentLane";
import { parseInputs, FIELD_DOCS } from "@/lib/pricing";
import { cleanGoal, GOAL_DOC } from "@/lib/intent";
import { logEvent } from "@/lib/store";

export const dynamic = "force-dynamic";

const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26"];

const TOOLS = [
  {
    name: "estimate_renters_quote",
    title: "Estimate a renters insurance quote (DEMO insurer)",
    description:
      `${DEMO_NOTICE} Returns a monthly price range from non-personal answers, plus a resume link ` +
      "the person opens to consent and finish the quote. Never pass personal data.",
    inputSchema: {
      type: "object",
      properties: {
        zip: { type: "string", pattern: "^\\d{5}$", description: FIELD_DOCS.zip },
        unitType: { type: "string", enum: ["apartment", "condo", "house", "townhouse"] },
        personalProperty: { type: "integer", minimum: 10000, maximum: 150000 },
        liability: { type: "integer", enum: [100000, 300000, 500000] },
        deductible: { type: "integer", enum: [250, 500, 1000, 2500] },
        pets: { type: "string", enum: ["none", "cat", "dog"] },
        priorClaims: { type: "integer", minimum: 0, maximum: 3 },
        roommates: { type: "integer", minimum: 0, maximum: 4 },
        goal: { type: "string", maxLength: 300, description: GOAL_DOC },
      },
      required: ["zip"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "describe_quote_fields",
    title: "Describe quote fields",
    description: "Lists the fields the estimate accepts and the no-personal-data rule.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
];

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handleOne(msg: Rpc, req: Request): Promise<object | null> {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: msg.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  if (msg.id === undefined) return null; // notification

  const v = asApiClient(verdictFrom(req), "mcp");
  if (msg.method !== "initialize") {
    await logEvent({
      type: "mcp_call", sessionId: "mcp", agentId: v.agentId, agent: v.agent, tier: v.tier, method: v.method, channel: "mcp",
      data: { rpc: msg.method, tool: msg.params?.name ?? null, argKeys: Object.keys((msg.params?.arguments ?? {}) as object) },
    });
  }

  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      await logEvent({ type: "agent_request", sessionId: "mcp", agentId: v.agentId, agent: v.agent, tier: v.tier, method: v.method, channel: "mcp", data: { client: msg.params?.clientInfo } });
      return reply({
        protocolVersion: SUPPORTED.includes(asked) ? asked : SUPPORTED[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "acme-renters-demo", title: "Acme Renters Insurance (DEMO)", version: "0.1.0" },
        instructions: `${DEMO_NOTICE} Call estimate_renters_quote with a ZIP code and coverage choices. Give the returned resume link to the person.`,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const name = msg.params?.name;
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      if (name === "describe_quote_fields") {
        return reply({ content: [{ type: "text", text: JSON.stringify({ notice: DEMO_NOTICE, fields: { ...FIELD_DOCS, goal: GOAL_DOC } }, null, 2) }] });
      }
      if (name !== "estimate_renters_quote") return fail(-32602, `Unknown tool ${String(name)}`);
      const { goal, ...inputArgs } = args;
      const parsed = parseInputs(inputArgs);
      if (!parsed.ok) await logRejected(v, "mcp", parsed.errors, args);
      if (!parsed.ok) return reply({ isError: true, content: [{ type: "text", text: parsed.errors.join("\n") }] });
      const r = await runEstimate(parsed.inputs, verdictFrom(req), publicOrigin(req), "mcp", undefined, cleanGoal(goal));
      return reply({ content: [{ type: "text", text: estimateMarkdown(r) }], structuredContent: r });
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  let body: Rpc | Rpc[];
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleOne(m, req)))).filter(Boolean);
    return out.length ? Response.json(out) : new Response(null, { status: 202 });
  }
  const out = await handleOne(body, req);
  return out ? Response.json(out) : new Response(null, { status: 202 });
}

export function GET() {
  // Stateless server: no server-initiated SSE stream.
  return new Response("Method Not Allowed: POST JSON-RPC to this endpoint.", { status: 405, headers: { allow: "POST" } });
}
