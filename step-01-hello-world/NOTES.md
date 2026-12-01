# Step 01: Hello World — Notes

Live server: <https://learn-mcp-step-01.hafizanasahmed8.workers.dev/mcp>

## What this is

A minimal remote MCP server on Cloudflare Workers, served at `/mcp` over
Streamable HTTP with no auth. It has two tools, so you can watch the model pick
between them:

| Tool | Input | Output |
| --- | --- | --- |
| `greet` | `name` (string, 1 to 80 chars, required) | `{ greeting, name }` |
| `get_time` | `timezone` (IANA name, optional; UTC if omitted) | `{ iso, formatted, timezone }` |

Both tools declare Zod 4 schemas for input *and* output, return
`structuredContent` next to a short text summary, and are marked
`readOnlyHint: true`. `greet` is `idempotentHint: true`; `get_time` is not,
because every call returns a different time.

## How it is put together

- `src/index.ts` creates the handler **once**, at module level, and passes it a
  factory. The factory builds a fresh `McpServer` for **every request**, so
  nothing about a request is ever held in module scope.
- `src/tools.ts` defines the two tools. One Zod schema per tool does three jobs:
  it gives the TypeScript type, checks arguments at runtime, and produces the
  JSON Schema the model reads in `tools/list`.
- `test/stateless.test.ts` proves the statelessness: 20 concurrent `greet`
  calls, each with a different name, and each response carries its own name.

## Run, test, deploy

```bash
npm install
npm run dev        # local server on http://localhost:8787/mcp
npm test           # 3 tests in the Workers runtime
npm run typecheck  # wrangler types && tsc
npm run deploy     # publishes learn-mcp-step-01
```

Local Inspector: `npx @modelcontextprotocol/inspector`, then point it at
`http://localhost:8787/mcp`.

## Snags worth remembering

- **Workers subdomain.** The first deploy failed because the account had no
  `workers.dev` subdomain. It is account-wide (`hafizanasahmed8.workers.dev`),
  not per Worker, and it is set in **Workers & Pages → Your subdomain**. The
  `/workers/onboarding` link Wrangler prints is stale.
- **`@cloudflare/vitest-pool-workers` is the wrong package now.** It bundles an
  old `wrangler`/`workerd` that rejects `compatibility_date: 2026-12-01`, and it
  is deprecated in favour of `@cloudflare/vitest-plugin`. The test config uses
  `cloudflareTest()` as a Vite plugin and imports its types in `tsconfig`.
- **Modern MCP requests need three headers**, not just one: `MCP-Protocol-Version`,
  `Mcp-Method`, and `Mcp-Name` for calls that name a tool. They must agree with
  the body, or the server answers `400` with code `-32020`. Real clients add
  these for you; hand-written `curl` calls must supply them.
- `compatibility_date` is `2026-12-01`, and no `nodejs_compat` flag is set,
  because Node.js compatibility is on by default from 2026-08-04.
