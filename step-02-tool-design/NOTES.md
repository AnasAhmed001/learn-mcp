# Step 02: Designing Good Tools — Notes

Live server: <https://learn-mcp-step-02.hafizanasahmed8.workers.dev/mcp>

## What this is

The step 1 server refactored into a notes toolset backed by Cloudflare
Workers KV. The point is tool design: names, descriptions, schemas,
structured output and annotations written so the model calls the right tool
with the right arguments.

| Tool | Input | Output | Annotations |
| --- | --- | --- | --- |
| `list_notes` | `limit` 1–100 (default 20), `sort` `newest`/`oldest` | `{ notes, count, total }` | read-only |
| `get_note` | `id` (UUID) | `{ id, title, body, createdAt }` | read-only |
| `create_note` | `title` 1–120, `body` 1–4000 | `{ id, title, createdAt }` | write, not idempotent |
| `delete_note` | `id` (UUID) | `{ id, deleted }` | destructive |

Every tool returns `structuredContent` plus a short text summary. Errors are
`isError: true` results that name the next step (`Use list_notes to find a
valid id`), not thrown exceptions.

## Why KV, not memory

Cloudflare may run many copies of the Worker and answer the next call from any
of them. A module-level `Map` would only exist in one copy and would vanish
when that copy was recycled. KV is shared by every copy.

KV is eventually consistent (a write can take up to a minute to reach distant
regions), which is fine for notes. `list_notes` also pages at KV's 1,000-key
list cap.

## How it is put together

- `src/notes.ts` — storage. Keys are `note:<uuid>`; the value is the full note
  as JSON; the title and `createdAt` are also stored as KV **metadata**, so
  listing costs one `list()` call instead of a `get()` per note.
- `src/tools.ts` — the four tools. One Zod 4 schema per tool gives the
  TypeScript type, the runtime check and the JSON Schema the model reads.
- `src/index.ts` — the handler is built per request so it can close over
  `env`. `createMcpHandler`'s callable does not pass `env` to the server
  factory, and keeping `env` in module scope would be the cross-request bug
  this step warns about.
- `src/tools-bad.ts` — a deliberately bad tool, never registered.
  `tool-design-comparison.md` explains the difference.
- `test/` — 11 tests: catalogue and annotations, tight schemas, round trip,
  sort/limit, delete, the three error paths, and 20 concurrent creates that
  stay separate.

## Run, test, deploy

```bash
npm install
npm run dev        # local Worker on http://localhost:8787/mcp
npm test           # 11 tests in the Workers runtime
npm run typecheck  # wrangler types && tsc
npm run deploy     # publishes learn-mcp-step-02
```

## Snags worth remembering

- The KV namespace id lives in `wrangler.jsonc`. It came from
  `npx wrangler kv namespace create NOTES`; answer **No** to "connect local
  dev to the remote resource" so local testing stays local.
- A malformed tool argument does not throw: the SDK turns the schema failure
  into an `isError` result, and the text is the message we put in the Zod
  schema.
- "Read the note about the Karachi call" needs two tool calls: `list_notes` to
  find the id, then `get_note`. The descriptions say so, which is the point.
- There is no edit tool in this step. A correction is a new note (and deleting
  the old one when the user agrees).
