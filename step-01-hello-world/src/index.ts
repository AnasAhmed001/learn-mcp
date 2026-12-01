import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { registerTools } from "./tools";

/**
 * Builds one MCP server instance for one request.
 *
 * This function is called by the handler for every incoming request, which is
 * why no request state lives in module scope. Two calls in flight at the same
 * time get two separate servers and cannot see each other's data.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.0.0",
  });
  registerTools(server);
  return server;
}

/**
 * The handler itself is created once, when the Worker starts, and is stateless:
 * the protocol revision this bootcamp targets (2026-07-28) has no sessions, so
 * any copy of this Worker can answer any request.
 *
 * `route` defaults to "/mcp", so the public endpoint is <worker-url>/mcp.
 */
export const handler = createMcpHandler(() => createServer(), { route: "/mcp" });

export default { fetch: handler };
