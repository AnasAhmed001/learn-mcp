/**
 * Notes storage on Workers KV.
 *
 * Cloudflare runs many copies of a Worker and may answer the next tool call
 * with any of them, so notes cannot live in module-level memory: another copy
 * would not see them, and a recycled copy would lose them for good. KV is the
 * shared store every copy can read.
 *
 * KV is eventually consistent: a write is usually visible immediately in the
 * region that made it, but can take up to a minute to reach distant regions.
 * That is fine for account notes, which is why step 2 uses KV and business
 * records move to Postgres in step 5.
 */

export interface Note {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface NoteSummary {
  id: string;
  title: string;
  createdAt: string;
}

/**
 * The summary list_notes needs, kept as KV metadata beside each key. KV returns
 * metadata with list(), so listing 1,000 notes costs one call instead of 1,000
 * get() calls.
 */
interface NoteMetadata {
  title: string;
  createdAt: string;
}

const NOTE_PREFIX = "note:";

/** KV list returns at most 1,000 keys per call, which is also this step's cap. */
const MAX_NOTES_SCANNED = 1000;

function noteKey(id: string): string {
  return `${NOTE_PREFIX}${id}`;
}

/** Metadata comes back as `unknown`, so check its shape before trusting it. */
function isNoteMetadata(value: unknown): value is NoteMetadata {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.title === "string" && typeof candidate.createdAt === "string";
}

export async function createNote(
  kv: KVNamespace,
  input: { title: string; body: string },
): Promise<Note> {
  const note: Note = {
    // A random UUID keeps ids unguessable and lets a note move between regions
    // without two copies picking the same key.
    id: crypto.randomUUID(),
    title: input.title,
    body: input.body,
    createdAt: new Date().toISOString(),
  };

  await kv.put(noteKey(note.id), JSON.stringify(note), {
    metadata: { title: note.title, createdAt: note.createdAt } satisfies NoteMetadata,
  });

  return note;
}

export async function getNote(kv: KVNamespace, id: string): Promise<Note | null> {
  return (await kv.get<Note>(noteKey(id), "json")) ?? null;
}

export async function listNotes(
  kv: KVNamespace,
  options: { limit: number; sort: "newest" | "oldest" },
): Promise<{ notes: NoteSummary[]; total: number }> {
  const listed = await kv.list({ prefix: NOTE_PREFIX, limit: MAX_NOTES_SCANNED });

  const summaries = await Promise.all(
    listed.keys.map(async (entry): Promise<NoteSummary | null> => {
      const id = entry.name.slice(NOTE_PREFIX.length);

      if (isNoteMetadata(entry.metadata)) {
        return { id, title: entry.metadata.title, createdAt: entry.metadata.createdAt };
      }

      // A note written without metadata (by an older tool, or by hand) still
      // lists: fall back to reading its value.
      const note = await getNote(kv, id);
      return note === null ? null : { id: note.id, title: note.title, createdAt: note.createdAt };
    }),
  );

  const present = summaries.filter((summary): summary is NoteSummary => summary !== null);

  // ISO 8601 timestamps sort correctly as plain strings. Ties break on id so
  // two notes created in the same millisecond still come back in a stable order.
  present.sort((a, b) => {
    const byDate = a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id);
    return options.sort === "newest" ? -byDate : byDate;
  });

  return { notes: present.slice(0, options.limit), total: present.length };
}

/**
 * Returns the deleted note, or null when it did not exist, so the tool can tell
 * "deleted" apart from "there was nothing to delete". KV deletes are idempotent:
 * the second delete of the same key succeeds and changes nothing.
 */
export async function deleteNote(kv: KVNamespace, id: string): Promise<Note | null> {
  const note = await getNote(kv, id);
  if (note === null) return null;

  await kv.delete(noteKey(id));
  return note;
}
