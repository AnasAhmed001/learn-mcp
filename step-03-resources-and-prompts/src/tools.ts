import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { createNote, deleteNote, getNote, listNotes } from "./notes";

// One Zod schema per tool does three jobs at once: it gives the TypeScript
// type, checks the arguments at runtime, and produces the JSON Schema the model
// reads in tools/list. One schema, so the three can never drift apart.

const NoteId = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "A note id is a UUID, for example 4f0c2b7e-8a1d-4c3e-9f6a-2b5d8e1c7a90.",
  )
  .describe(
    'The note id, a UUID such as "4f0c2b7e-8a1d-4c3e-9f6a-2b5d8e1c7a90". Get one from list_notes or create_note.',
  );

const NoteSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string().describe("Creation time in ISO 8601 format."),
});

const NoteSchema = NoteSummarySchema.extend({
  body: z.string(),
});

const ListNotesInput = z.object({
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .describe("Maximum notes to return, from 1 to 100. Defaults to 20."),
  sort: z
    .enum(["newest", "oldest"])
    .default("newest")
    .describe('Creation-time order. "newest" is the default; "oldest" is for when the user asks for the earliest notes.'),
});

const ListNotesOutput = z.object({
  notes: z.array(NoteSummarySchema),
  count: z.number().int().describe("How many notes are in this response."),
  total: z.number().int().describe("How many notes exist in total, including any left out by limit."),
});

const GetNoteInput = z.object({ id: NoteId });
const GetNoteOutput = NoteSchema;

const CreateNoteInput = z.object({
  title: z
    .string()
    .min(1)
    .max(120)
    .describe('A short title of at most 120 characters, for example "Karachi Foods follow-up".'),
  body: z
    .string()
    .min(1)
    .max(4000)
    .describe("The note itself, at most 4,000 characters. Plain text or Markdown."),
});

const CreateNoteOutput = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string().describe("Creation time in ISO 8601 format."),
});

const DeleteNoteInput = z.object({ id: NoteId });
const DeleteNoteOutput = z.object({
  id: z.string(),
  deleted: z.boolean().describe("True when the note was found and removed."),
});

/**
 * Every "not found" answer looks the same and points at the way out. A thrown
 * exception would end the turn; this text lets the model recover by itself.
 */
function noteNotFound(id: string) {
  return {
    content: [
      {
        type: "text" as const,
        text: `No note has id "${id}". It may have been deleted. Use list_notes to see the notes that exist and get a valid id.`,
      },
    ],
    isError: true as const,
  };
}

export function registerTools(server: McpServer, env: Env): void {
  server.registerTool(
    "list_notes",
    {
      title: "List account notes",
      description:
        "List account notes without their bodies, newest first by default. Each result carries the note's id, title and creation time; pass that id to get_note to read the body. Use this to browse notes, answer what notes exist, or find the id of a note the user described by title. If the user already gave you a note id, use get_note instead.",
      inputSchema: ListNotesInput,
      outputSchema: ListNotesOutput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ limit, sort }) => {
      const { notes, total } = await listNotes(env.NOTES, { limit, sort });

      const heading =
        total === 0
          ? "No notes yet. Create the first one with create_note."
          : `Showing ${notes.length} of ${total} note${total === 1 ? "" : "s"} (${
              sort === "newest" ? "newest first" : "oldest first"
            }).`;
      const lines = notes.map(
        (note) => `- ${note.title} (id: ${note.id}, created ${note.createdAt})`,
      );

      return {
        content: [{ type: "text" as const, text: [heading, ...lines].join("\n") }],
        structuredContent: { notes, count: notes.length, total },
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get a note",
      description:
        "Read one account note in full, including its body, by id. Use this when you already have a note id from list_notes or create_note. If you only know a title or a topic, use list_notes first to find the id.",
      inputSchema: GetNoteInput,
      outputSchema: GetNoteOutput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await getNote(env.NOTES, id);
      if (note === null) return noteNotFound(id);

      return {
        content: [
          {
            type: "text" as const,
            text: `${note.title}\n\n${note.body}\n\n(id: ${note.id}, created ${note.createdAt})`,
          },
        ],
        structuredContent: note,
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create a note",
      description:
        "Create a new account note, such as a call summary or a follow-up reminder, and return its id. Use this when the user wants to record something new. There is no edit tool: a correction is a new note.",
      inputSchema: CreateNoteInput,
      outputSchema: CreateNoteOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, body }, ctx) => {
      // The schema allows "   " because it only counts characters. Whitespace
      // only is still a bad note, so check the trimmed values here.
      const trimmedTitle = title.trim();
      const trimmedBody = body.trim();
      if (trimmedTitle === "" || trimmedBody === "") {
        return {
          content: [
            {
              type: "text" as const,
              text: "A note needs a non-blank title and body. Call create_note again with real text in both fields.",
            },
          ],
          isError: true as const,
        };
      }

      const note = await createNote(env.NOTES, { title: trimmedTitle, body: trimmedBody });

      // The note is a resource too, so clients should re-list resources. The
      // notification rides on this request's own response stream: in a
      // stateless server there is no other request to deliver it to (NOTES.md
      // explains why, and why a Durable Object is the answer in step 11).
      await ctx.mcpReq.notify({ method: "notifications/resources/list_changed" });

      return {
        content: [{ type: "text" as const, text: `Created note "${note.title}" (id: ${note.id}).` }],
        structuredContent: { id: note.id, title: note.title, createdAt: note.createdAt },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete a note",
      description:
        "Permanently delete one account note by id. Deletion cannot be undone and there is no restore tool. Use this when the user asks to remove a note; list_notes returns the ids.",
      inputSchema: DeleteNoteInput,
      outputSchema: DeleteNoteOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id }, ctx) => {
      const note = await deleteNote(env.NOTES, id);
      if (note === null) return noteNotFound(id);

      // Only announce a real deletion: a miss changed nothing.
      await ctx.mcpReq.notify({ method: "notifications/resources/list_changed" });

      return {
        content: [{ type: "text" as const, text: `Deleted note "${note.title}" (id: ${note.id}).` }],
        structuredContent: { id: note.id, deleted: true },
      };
    },
  );
}
