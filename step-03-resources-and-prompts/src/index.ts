import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { registerTools } from "./tools";
import { registerResources } from "./resources";
import { registerPrompts } from "./prompts";

/**
 * Builds one MCP server instance. `createMcpHandler` calls this once per HTTP
 * request (a stateless server has no session to reuse), so every request gets
 * fresh tools, resources and prompts and nothing is shared between them.
 *
 * The binding comes from `cloudflare:workers` rather than a captured `env`
 * variable: that import always resolves to the current request's environment,
 * which is what lets the handler live at module level without leaking one
 * request's bindings into another.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "0.0.0",
  });
  registerTools(server, env);
  registerResources(server, env);
  registerPrompts(server);
  return server;
}

/**
 * One handler per Worker isolate. `createMcpHandler` is the stateless serving
 * entry: it owns no session, so creating it once and reusing it costs nothing.
 *
 * `route` defaults to "/mcp", so the public endpoint is <worker-url>/mcp.
 */
const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request: Request): Promise<Response> {
    return handler.fetch(request);
  },
} satisfies ExportedHandler<Env>;
