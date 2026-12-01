import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

/**
 * Protocol revision 2026-07-28 has no initialize handshake and no session, so
 * every request carries the version twice: in the MCP-Protocol-Version header
 * and in the `_meta` envelope. SEP-2243 also requires the Mcp-Method header on
 * every request, plus Mcp-Name for a call that names a tool. The server rejects
 * any request whose headers and body disagree, which is why these helpers exist.
 */
const PROTOCOL_VERSION = "2026-07-28";

function headers(method: string, toolName?: string): HeadersInit {
  const base: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
  };
  if (toolName !== undefined) base["mcp-name"] = toolName;
  return base;
}

function meta() {
  return {
    "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
    "io.modelcontextprotocol/clientCapabilities": {},
  };
}

async function post(body: unknown, headerSet: HeadersInit) {
  return SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: headerSet,
    body: JSON.stringify(body),
  });
}

async function callTool(name: string, args: Record<string, unknown>, id: number) {
  const response = await post(
    {
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args, _meta: meta() },
    },
    headers("tools/call", name),
  );

  const text = await response.text();
  expect(response.status, `tools/call for ${name}: ${text}`).toBe(200);
  return JSON.parse(text) as {
    result?: { structuredContent?: { name?: string } };
    error?: { message: string };
  };
}

describe("stateless MCP server", () => {
  it("writes out the tool catalogue", async () => {
    const response = await post(
      { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta() } },
      headers("tools/list"),
    );

    const text = await response.text();
    expect(response.status, text).toBe(200);
    const body = JSON.parse(text) as { result?: { tools: Array<{ name: string }> } };
    const names = (body.result?.tools ?? []).map((tool) => tool.name).sort();
    expect(names).toEqual(["get_time", "greet"]);
  });

  it("keeps 20 concurrent calls apart", async () => {
    const names = Array.from({ length: 20 }, (_, index) => `caller-${index}`);

    // All 20 are in flight at once. If the McpServer were built once at module
    // level, or any per-request value were stored there, responses would cross
    // over and carry another caller's name.
    const responses = await Promise.all(names.map((name, index) => callTool("greet", { name }, index + 1)));

    responses.forEach((body, index) => {
      expect(body.error).toBeUndefined();
      expect(body.result?.structuredContent?.name).toBe(names[index]);
    });

    const returned = responses.map((body) => body.result?.structuredContent?.name);
    expect(new Set(returned).size).toBe(names.length);
  });

  it("rejects an unknown timezone without throwing", async () => {
    const body = await callTool("get_time", { timezone: "Mars/Olympus_Mons" }, 1);
    expect(body.error).toBeUndefined();
    expect(body.result).toBeDefined();
  });
});
