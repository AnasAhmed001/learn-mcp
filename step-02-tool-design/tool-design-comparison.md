# Bad tool, good tool: why one gets called correctly

This compares the deliberately bad tool in [`src/tools-bad.ts`](src/tools-bad.ts) with the real `create_note` in [`src/tools.ts`](src/tools.ts). The bad one is never registered, so it never reaches a model; it exists only to make the difference concrete.

## The two definitions

Bad:

```ts
server.registerTool(
  "note",
  {
    inputSchema: z.object({ data: z.string() }),
  },
  async () => ({ content: [{ type: "text", text: "ok" }] }),
);
```

Good:

```ts
server.registerTool(
  "create_note",
  {
    title: "Create a note",
    description:
      "Create a new account note, such as a call summary or a follow-up reminder, and return its id. ...",
    inputSchema: z.object({
      title: z.string().min(1).max(120),
      body: z.string().min(1).max(4000),
    }),
    outputSchema: CreateNoteOutput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async ({ title, body }) => { /* ... */ },
);
```

## What the model actually decides from

The model never reads our code. It chooses a tool from four things: the **name**, the **description**, the **input schema**, and (on the host side) the **annotations**. Each of the bad tool's four signals fails:

| Signal | Bad tool | Consequence |
| --- | --- | --- |
| Name | `note` | Fits listing, reading, creating and deleting equally well, so the model cannot tell which tool to pick for "save this call summary". |
| Description | none | Nothing says what it does, what it returns, or when to use another tool. |
| Schema | one free string, `data` | The model has to invent a format. It may send JSON, a title, or the whole note as prose, and nothing checks it. |
| Output | `"ok"` | No id comes back, so the model cannot call `get_note` or `delete_note` afterwards. |
| Annotations | none | The host assumes the worst case: it cannot auto-approve the call, and it cannot tell the user this is a write. |

## How each failure shows up in a real conversation

1. **Wrong tool, right intent.** "Show me the notes" and "save this note" both look like jobs for `note`, so the model may call it for either and be wrong half the time.
2. **Malformed arguments.** With no `title` and `body` fields, the model writes something like `{"data": "{\"title\":\"Ali call\",\"body\":\"...\"}"}` and the server has to guess whether that is JSON, YAML or prose.
3. **Dead end after success.** The reply `"ok"` gives the model nothing to work with, so "now read it back" or "delete the one you just made" cannot be completed reliably.
4. **Wrong permission prompt.** Without `readOnlyHint`, a host cannot auto-approve a harmless read, and without `destructiveHint` it cannot warn before a delete. Users then either face a confirmation for everything or none.

## Why the good version wins

- `create_note` is a **verb plus noun** with one job. `list_notes` and `get_note` are separate tools, so "read" and "write" never compete inside one schema.
- The description states **what it does, what it returns (an id), and the one thing it does not do** (there is no edit tool). That sentence removes the most likely wrong call: using `create_note` to change an existing note.
- The schema **moves the decision into the contract**: `title` and `body` are named, required, length-capped, and described individually. A call that cannot succeed fails before it touches KV.
- It returns `structuredContent: { id, title, createdAt }` plus a short text line, so the next tool call has an id to use.
- The annotations tell the host the truth: this is a write, it is not destructive, and it is not idempotent. Claude can therefore treat it differently from `list_notes` (auto-approvable) and from `delete_note` (confirm first).

## The one-line rule

A model chooses tools by **matching a request against names, descriptions and schemas**. Every vague word or loose field in those three places is a wrong call waiting to happen; every specific one is a wrong call prevented.
