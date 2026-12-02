# Step 03: Resources and Prompts — Notes

Live server: <https://learn-mcp-step-03.hafizanasahmed8.workers.dev/mcp>

## What this is

The step 2 notes server plus the two MCP primitives that are not tools. The
same note is now reachable three ways: the model can call the notes tools, the
host or the user can attach a note as the `note://<id>` resource, and the user
can pick the `summarize_notes` prompt from a menu. Nothing is duplicated: all
three read the same KV data.

| Primitive | Who decides when to use it | In this server |
| --- | --- | --- |
| Tool | The **model** chooses a tool to reach a goal | `list_notes`, `get_note`, `create_note`, `delete_note` |
| Resource | The **host app or user** chooses to attach it | `note://<id>`, advertised by the `note://{id}` template |
| Prompt | The **user** picks it, usually from a slash menu | `summarize_notes` (optional `tag`) |

The distinction is about control, not about the feature itself. "Read note X"
could be a read-only tool, but then the model decides whether to fetch it. When
a person wants to attach one specific note to a chat, the picker is the right
interface, and that is a resource.

## Notes as resources

- One `ResourceTemplate("note://{id}")` is registered, not one static resource
  per note. `resources/templates/list` advertises the pattern; the template's
  `list` callback powers `resources/list` and returns each current note with
  its `note://` URI, title and `text/markdown` type; `resources/read` looks the
  id up in KV and returns the note as Markdown.
- A template is the honest model for data that appears and disappears while the
  server is running. Registering a static resource per note at startup would be
  wrong for a stateless server: the next request builds a fresh server and
  would only know the notes that existed when the code was deployed.
- A missing note throws `ResourceNotFoundError`. Resources have no `isError`
  flag like tool results, so "there is no such resource" is a protocol error
  naming the URI, not a successful read of empty content.
- The resource list is cheap because `list_notes`' summary lives in KV
  metadata: one `list()` call, and no note body is read until someone reads the
  resource.

## The `summarize_notes` prompt

The prompt has one optional argument, `tag`. It returns a single user message
that tells the model to call `list_notes`, then `get_note` for the bodies, to
stay inside the last seven days, and to produce a short brief with the open
follow-ups. It also mentions that the same notes are readable as `note://`
resources. No data is fetched when the prompt is retrieved: a prompt is a
template, not a tool.

**A caveat worth writing down:** notes in this step have no tag field. `tag` is
a topic hint, and the model matches it against the title and body. A real tag
column would make it a filter; step 8's semantic search is the better answer
for "find the notes about X".

### Why MCP prompts are rarely used today

Prompts are still in the spec and are not deprecated, but they depend on
something most clients do not show:

- **The client must surface them.** Prompts only exist as a menu or slash
  command the user picks. Claude and ChatGPT expose tools and connectors; a
  prompt library is not part of their MCP UI today, so a prompt that no client
  lists is invisible in practice.
- **Only the user can start them.** The model cannot choose a prompt, so a
  prompt cannot help when the model is mid-task and decides it needs a
  procedure.
- **There is no automatic discovery.** The model never sees prompt content
  unless the user picks it, so a prompt cannot teach the model anything on its
  own.

### How a skill served over MCP differs (step 10)

| | Prompt | Skill over MCP (step 10) |
| --- | --- | --- |
| Who picks it | The user, from a menu | The model, when the task matches |
| When it loads | Only when a person picks it | Discovered in `resources/list`, read with `resources/read` when needed |
| Client support | Few clients show a prompt menu | Resources are supported wherever this bootcamp's clients work |
| Size and structure | One message template with string arguments | A whole document: steps, examples, rules, versioned with the server |
| Audience | The end user starting a task | The model following a procedure |

That is why this step keeps one small prompt and step 10 shows the modern
approach: serve reusable know-how as a `skill://` resource and let the model
load it. Resources are also the base for MCP Apps widgets (`ui://`) in step 9,
so the resource work here is used for more than notes.

## Telling clients the list changed

`create_note` and a successful `delete_note` call:

```ts
await ctx.mcpReq.notify({ method: "notifications/resources/list_changed" });
```

That notification is delivered on **the same request's response**. The response
upgrades from one JSON body to a short SSE stream: the notification first, then
the tool result. A client that re-lists resources on the notification already
sees the new note. Failed writes and no-op deletes send nothing, because
nothing changed.

### Why not `handler.notify.resourcesChanged()`

`createMcpHandler` returns a `notify` facade over an in-memory event bus for
`subscriptions/listen` streams. It is the right tool for a long-lived server
with a persistent listener, but it cannot deliver here:

- The bus is in memory, so it lives in one Worker isolate. Another isolate's
  write never reaches it.
- More fundamentally, in Workers a stream belongs to the request that created
  it. A later request that tries to write into an earlier request's SSE stream
  fails with `Cannot perform I/O on behalf of a different request`. We hit that
  while building this step, which is why the delivered path is the
  request-scoped `ctx.mcpReq.notify`.
- Real cross-request fan-out therefore needs something that outlives the
  request: a **Durable Object** holding the subscribers (step 11), or a
  `ServerEventBus` implementation passed to `createMcpHandler` that publishes
  through an external message service.

**Why that is fine for this step.** A list-changed notification is advisory.
Clients re-list when they reconnect and when a person opens the resource
picker, so a missed notification costs a refresh, never data. The step's tests
prove the notification is sent, ordered before the result, and absent when
nothing changed; step 11 is where state that outlives a request is introduced.

## Tool, resource or prompt? (prompt 5)

| Feature | Primitive | Why | Move? |
| --- | --- | --- | --- |
| `list_notes` | Tool | Returns a computed, filtered, paginated view that depends on arguments the model chooses. | Keep. Also useful to find ids for resources. |
| `get_note` | Tool | The model needs a body mid-task, for example to answer "what did Ali ask for?". | Keep, even though the same text is a resource: not every client lets the model read resources. |
| `create_note` | Tool | A write with side effects; only the model decides when the user has asked for one. | Keep. |
| `delete_note` | Tool | Destructive, idempotent false, must go through a confirmation. | Keep. |
| `note://<id>` | Resource | Read-only data a person wants to attach deliberately. Addressable and stable. | Correct as is. |
| `summarize_notes` | Prompt | A task a manager starts on purpose, once a week. | Keep for this step; replace with a skill in step 10. |

Two things I would not move:

- **`list_notes` should not become a resource.** It has arguments and returns a
  view, not one addressable piece of data. A "list all notes" resource would
  have to embed every body, which clients would show as one huge attachment.
- **`get_note` should not become resource-only.** Resources are host-controlled;
  the model cannot fetch one on its own in most clients. Keeping the read tool
  is what makes the `summarize_notes` flow work.

One change to make later: from step 4 the server is per user, so the resource
template and the resource list must be scoped to the authenticated company and
user. Nothing here takes an id from the client, which is the habit step 7
builds on.

## How it is put together

- `src/notes.ts` — KV storage from step 2 (`note:<uuid>` keys, summary in KV
  metadata, one `list()` call to list).
- `src/tools.ts` — the four tools, unchanged in shape, now sending the
  list-changed notification after a real write.
- `src/resources.ts` — the `note://{id}` template, its `resources/list`
  callback, and `resources/read`.
- `src/prompts.ts` — `summarize_notes` and its optional `tag` argument.
- `src/index.ts` — `createMcpHandler` created once at module level, matching
  Cloudflare's stateless pattern. Bindings come from `cloudflare:workers`
  rather than a captured `env`, so one handler can serve every request without
  leaking one request's bindings into another. (Step 2 built the handler per
  request instead, for the same reason; this is the cleaner form.)
- `test/` — 25 tests in five files: tools and schemas, resources, prompts,
  notifications, and the 20-concurrent-writes statelessness test.

## How the clients show resources and prompts today

- **Claude (claude.ai and Desktop):** custom connectors expose the tools in the
  conversation. There is no resource picker or prompt menu for a remote
  connector, so a note is reached by asking for it (`get_note`) rather than
  attached from a list. If your Claude version does show prompts, they appear
  as a slash command such as `/summarize_notes`.
- **ChatGPT (custom connector / Plugins developer mode):** same shape: the
  tools are available, resources and prompts are not surfaced in the composer.
- **MCP Inspector:** shows all three primitives, so this is where the resource
  and the prompt are demonstrated; the screenshots in this folder include the
  Inspector's resource read and prompt result.

This is exactly why the step keeps one small prompt and why step 10 ships
reusable procedures as skills (resources) instead: resources and tools are what
clients actually show.

## Run, test, deploy

```bash
npm install
npm run dev        # local Worker on http://localhost:8787/mcp
npm test           # 25 tests in the Workers runtime
npm run typecheck  # wrangler types && tsc
npm run deploy     # publishes learn-mcp-step-03
```

## Snags worth remembering

- Sending a notification changes a tool response from JSON to SSE. Any test or
  script that parses the response must handle both. `test/helpers.ts` does.
- Prompt arguments arrive as strings; `tag` is optional, and a blank string is
  treated as no tag.
- Not every client shows resources or prompts. The MCP Inspector is the way to
  check the server's own behaviour before blaming the client.
- Steps 2 to 4 share the notes KV namespace on purpose, so the same notes show
  up in each step's server: it is the same client data, not a leak. Each step
  still deploys as its own Worker.

## Reflection

- **What I learned:** I learned that a note can be reached three ways without duplicating data: a tool call, a `note://` resource, or the `summarize_notes` prompt.
- **What was hard and how I got past it:** The hardest part was the notification: I expected a listener to be notified from another request, and learned that a Worker stream belongs to the request that opened it.
- **What I will learn next on my own:** Next I will read about Durable Objects, because they are the answer to cross-request state like live notifications.
