import { McpServer, ResourceNotFoundError, ResourceTemplate } from "@modelcontextprotocol/server";
import { listNotes, getNote } from "./notes";

/**
 * Notes as resources.
 *
 * A resource is read-only data with an address. Tools are chosen by the model;
 * a resource is chosen by the host or the user ("attach this note to the
 * chat"). The two share the same KV data, so nothing is duplicated.
 *
 * Every note lives at note://<uuid>. A resource *template* (`note://{id}`)
 * describes the whole family in one registration: resources/templates/list
 * advertises the pattern, and the template's list callback lets
 * resources/list show each concrete note.
 */

const NOTE_URI_PREFIX = "note://";
const NOTE_MIME_TYPE = "text/markdown";

export function noteUri(id: string): string {
  return `${NOTE_URI_PREFIX}${id}`;
}

export function registerResources(server: McpServer, env: Env): void {
  const template = new ResourceTemplate("note://{id}", {
    // resources/list asks the template for its concrete resources. Only the
    // summary (id, title, createdAt) is needed here, so this stays one KV list
    // call; the body is not read until someone reads the resource.
    list: async () => {
      const { notes } = await listNotes(env.NOTES, { limit: 1000, sort: "newest" });

      return {
        resources: notes.map((note) => ({
          uri: noteUri(note.id),
          // `name` is what a client puts in a picker; `title` is the friendly
          // label. Both carry the note title so the resource is recognisable.
          name: note.title,
          title: note.title,
          description: `Account note created ${note.createdAt}.`,
          mimeType: NOTE_MIME_TYPE,
        })),
      };
    },
  });

  server.registerResource(
    "note",
    template,
    {
      title: "Account note",
      description:
        "One account note as Markdown, addressed as note://{id}. The id comes from list_notes, create_note, or resources/list.",
      mimeType: NOTE_MIME_TYPE,
    },
    async (uri, variables) => {
      const id = String(variables.id ?? "");
      const note = await getNote(env.NOTES, id);

      if (note === null) {
        // A resource read has no `isError` flag like a tool result, so a
        // missing note is a protocol error naming the URI the host asked for.
        throw new ResourceNotFoundError(
          uri.href,
          `No note has id "${id}". It may have been deleted; list the resources again to get a valid note:// URI.`,
        );
      }

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: NOTE_MIME_TYPE,
            text: `# ${note.title}\n\n${note.body}\n\n_Created ${note.createdAt}_\n`,
          },
        ],
      };
    },
  );
}
