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
  /** Any notifications the server sent before the result, in order. */
  notifications?: Array<{ method: string; params?: Record<string, unknown> }>;
  /** Every JSON-RPC message on the response, for tests that need the order. */
  messages?: Array<Record<string, unknown>>;
}

/**
 * A tool call may be answered with plain JSON or, when the server sends a
 * notification first, with an SSE stream carrying that notification and then
 * the result. Both are valid 2026-07-28 responses; tests must accept both.
 */
function parseMessages(text: string, contentType: string): Array<Record<string, unknown>> {
  if (!contentType.includes("text/event-stream")) {
    return [JSON.parse(text) as Record<string, unknown>];
  }

  return text
    .split("\n\n")
    .map((frame) =>
      frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trim())
        .join("\n"),
    )
    .filter((data) => data !== "")
    .map((data) => JSON.parse(data) as Record<string, unknown>);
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

  const messages = parseMessages(text, response.headers.get("content-type") ?? "");
  const answer = messages.find(
    (message) => message.id !== undefined && (message.result !== undefined || message.error !== undefined),
  ) ?? {};

  const notifications = messages
    .filter((message) => typeof message.method === "string")
    .map((message) => ({
      method: message.method as string,
      params: message.params as Record<string, unknown> | undefined,
    }));

  return { ...(answer as ToolCallBody<T>), notifications, messages };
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

async function request<T>(
  method: string,
  params: Record<string, unknown>,
  name?: string,
): Promise<{ result?: T; error?: { code: number; message: string } }> {
  const response = await post(
    { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: meta() } },
    headers(method, name),
  );

  const text = await response.text();
  expect(response.status, `${method}: ${text}`).toBe(200);
  return JSON.parse(text) as { result?: T; error?: { code: number; message: string } };
}

export interface ResourceLink {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
}

export async function listResources(): Promise<ResourceLink[]> {
  const body = await request<{ resources: ResourceLink[] }>("resources/list", {});
  return body.result?.resources ?? [];
}

export interface ResourceTemplateLink {
  uriTemplate: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
}

export async function listResourceTemplates(): Promise<ResourceTemplateLink[]> {
  const body = await request<{ resourceTemplates: ResourceTemplateLink[] }>(
    "resources/templates/list",
    {},
  );
  return body.result?.resourceTemplates ?? [];
}

export interface ReadResourceBody {
  result?: { contents: Array<{ uri: string; mimeType?: string; text?: string }> };
  error?: { code: number; message: string };
}

export async function readResource(uri: string): Promise<ReadResourceBody> {
  return request<ReadResourceBody["result"]>("resources/read", { uri }, uri);
}

export interface PromptDefinition {
  name: string;
  title?: string;
  description?: string;
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
}

export async function listPrompts(): Promise<PromptDefinition[]> {
  const body = await request<{ prompts: PromptDefinition[] }>("prompts/list", {});
  return body.result?.prompts ?? [];
}

export interface PromptMessage {
  role: string;
  content: { type: string; text?: string };
}

export interface GetPromptBody {
  result?: { description?: string; messages: PromptMessage[] };
  error?: { code: number; message: string };
}

export async function getPrompt(
  name: string,
  args?: Record<string, string>,
): Promise<GetPromptBody> {
  return request<GetPromptBody["result"]>(
    "prompts/get",
    args === undefined ? { name } : { name, arguments: args },
    name,
  );
}

