import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { registerTools } from "./tools";

/**
 * Builds one MCP server instance for one request.
 *
 * The KV binding is captured by the closure, so each request's tools can only
 * reach the bindings that request was given.
 */
function createServer(env: Env): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "0.0.0",
  });
  registerTools(server, env);
  return server;
}

/**
 * The handler is built per request because the tool factory needs `env`, and
 * `createMcpHandler`'s callable does not pass its `env` argument to the
 * factory. Building both per request is still stateless: nothing survives the
 * call except what we write to KV.
 *
 * `route` defaults to "/mcp", so the public endpoint is <worker-url>/mcp.
 */
export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return createMcpHandler(() => createServer(env), { route: "/mcp" })(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
