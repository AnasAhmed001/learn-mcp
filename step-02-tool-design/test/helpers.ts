import { SELF } from "cloudflare:test";
import { expect } from "vitest";

/**
 * Protocol revision 2026-07-28 has no initialize handshake and no session, so
 * every request carries the version twice: in the MCP-Protocol-Version header
 * and in the `_meta` envelope. SEP-2243 also requires the Mcp-Method header on
 * every request, plus Mcp-Name for a call that names a tool. The server rejects
 * any request whose headers and body disagree, which is why these helpers exist.
 */
export const PROTOCOL_VERSION = "2026-07-28";

export function headers(method: string, toolName?: string): HeadersInit {
  const base: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
    "mcp-method": method,
  };
  if (toolName !== undefined) base["mcp-name"] = toolName;
  return base;
}

export function meta() {
  return {
    "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
    "io.modelcontextprotocol/clientCapabilities": {},
  };
}

export async function post(body: unknown, headerSet: HeadersInit): Promise<Response> {
  return SELF.fetch("https://example.com/mcp", {
    method: "POST",
    headers: headerSet,
    body: JSON.stringify(body),
  });
}

export interface ToolResult<T> {
  structuredContent?: T;
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

export interface ToolCallBody<T> {
  result?: ToolResult<T>;
  error?: { code: number; message: string };
}

export async function callTool<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown>,
  id = 1,
): Promise<ToolCallBody<T>> {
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
  return JSON.parse(text) as ToolCallBody<T>;
}

/** The text a model would read, joined from every content block. */
export function textOf<T>(body: ToolCallBody<T>): string {
  return (body.result?.content ?? []).map((block) => block.text ?? "").join("\n");
}

export interface ToolDefinition {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

export async function listTools(): Promise<ToolDefinition[]> {
  const response = await post(
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta() } },
    headers("tools/list"),
  );

  const text = await response.text();
  expect(response.status, text).toBe(200);
  const body = JSON.parse(text) as { result?: { tools: ToolDefinition[] } };
  return body.result?.tools ?? [];
}
