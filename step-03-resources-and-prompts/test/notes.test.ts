import { env } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { callTool, listTools, textOf } from "./helpers";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING_ID = "99999999-9999-4999-8999-999999999999";

beforeEach(async () => {
  // Drop everything the previous test wrote to KV, so each test starts clean.
  await reset();
});

describe("the tool catalogue", () => {
  it("advertises the four notes tools", async () => {
    const tools = await listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "get_note",
      "list_notes",
    ]);
  });

  it("gives every tool a title and both safety annotations", async () => {
    const tools = await listTools();

    for (const tool of tools) {
      expect(tool.title, `${tool.name} needs a title`).toBeTruthy();
      expect(typeof tool.annotations?.readOnlyHint, `${tool.name}.readOnlyHint`).toBe("boolean");
      expect(typeof tool.annotations?.destructiveHint, `${tool.name}.destructiveHint`).toBe("boolean");
      expect(tool.description, `${tool.name} needs a description`).toBeTruthy();
    }

    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    expect(byName.get_note.annotations?.readOnlyHint).toBe(true);
    expect(byName.list_notes.annotations?.readOnlyHint).toBe(true);
    expect(byName.create_note.annotations?.readOnlyHint).toBe(false);
    expect(byName.delete_note.annotations?.destructiveHint).toBe(true);
  });

  it("publishes a tight schema for list_notes", async () => {
    const tools = await listTools();
    const list = tools.find((tool) => tool.name === "list_notes");
    const properties = (list?.inputSchema?.properties ?? {}) as Record<string, Record<string, unknown>>;

    expect(properties.limit?.maximum).toBe(100);
    expect(properties.limit?.minimum).toBe(1);
    expect(properties.sort?.enum).toEqual(["newest", "oldest"]);
  });
});

describe("notes round trip", () => {
  it("creates a note and reads it back", async () => {
    const created = await callTool<{ id: string; title: string; createdAt: string }>("create_note", {
      title: "Karachi Foods call",
      body: "Called Ali about the price list; he wants it by Friday.",
    });

    expect(created.error).toBeUndefined();
    const note = created.result?.structuredContent;
    expect(note?.title).toBe("Karachi Foods call");
    expect(note?.id).toMatch(UUID);

    const fetched = await callTool<{ id: string; title: string; body: string }>("get_note", {
      id: note!.id,
    });
    expect(fetched.result?.isError).toBeFalsy();
    expect(fetched.result?.structuredContent?.body).toContain("price list");

    const listed = await callTool<{ notes: Array<{ id: string; title: string }>; count: number; total: number }>(
      "list_notes",
      {},
    );
    expect(listed.result?.structuredContent?.total).toBe(1);
    expect(listed.result?.structuredContent?.count).toBe(1);
    expect(listed.result?.structuredContent?.notes[0]?.id).toBe(note!.id);
  });

  it("lists newest first and honours limit", async () => {
    const seeded = [
      { id: "11111111-1111-4111-8111-111111111111", title: "Oldest", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "22222222-2222-4222-8222-222222222222", title: "Middle", createdAt: "2026-02-01T00:00:00.000Z" },
      { id: "33333333-3333-4333-8333-333333333333", title: "Newest", createdAt: "2026-03-01T00:00:00.000Z" },
    ];

    // Seeding through the binding is the same shape create_note writes: the
    // value is the full note, and the metadata is the summary list_notes reads.
    for (const note of seeded) {
      await env.NOTES.put(
        `note:${note.id}`,
        JSON.stringify({ ...note, body: `${note.title} body` }),
        { metadata: { title: note.title, createdAt: note.createdAt } },
      );
    }

    const newest = await callTool<{ notes: Array<{ title: string }>; total: number }>("list_notes", {
      limit: 2,
      sort: "newest",
    });
    expect(newest.result?.structuredContent?.notes.map((note) => note.title)).toEqual(["Newest", "Middle"]);
    expect(newest.result?.structuredContent?.total).toBe(3);

    const oldest = await callTool<{ notes: Array<{ title: string }> }>("list_notes", {
      limit: 2,
      sort: "oldest",
    });
    expect(oldest.result?.structuredContent?.notes.map((note) => note.title)).toEqual(["Oldest", "Middle"]);
  });

  it("deletes a note and then reports it missing", async () => {
    const created = await callTool<{ id: string }>("create_note", {
      title: "Delete me",
      body: "This note is temporary.",
    });
    const id = created.result?.structuredContent?.id;

    const deleted = await callTool<{ id: string; deleted: boolean }>("delete_note", { id });
    expect(deleted.result?.structuredContent?.deleted).toBe(true);

    const fetched = await callTool("get_note", { id });
    expect(fetched.error).toBeUndefined();
    expect(fetched.result?.isError).toBe(true);

    const listed = await callTool<{ total: number }>("list_notes", {});
    expect(listed.result?.structuredContent?.total).toBe(0);
  });
});

describe("recoverable errors", () => {
  it("explains a missing note and points at list_notes", async () => {
    const body = await callTool("get_note", { id: MISSING_ID });

    expect(body.error).toBeUndefined();
    expect(body.result?.isError).toBe(true);
    expect(textOf(body)).toContain(MISSING_ID);
    expect(textOf(body)).toContain("list_notes");
  });

  it("explains a malformed id using the schema's own message", async () => {
    const body = await callTool("get_note", { id: "not-a-uuid" });

    expect(body.error).toBeUndefined();
    expect(body.result?.isError).toBe(true);
    expect(textOf(body)).toContain("UUID");
  });

  it("refuses a whitespace-only title without throwing", async () => {
    const body = await callTool("create_note", { title: "   ", body: "A real body." });

    expect(body.error).toBeUndefined();
    expect(body.result?.isError).toBe(true);
    expect(textOf(body)).toContain("non-blank");
  });

  it("reports deleting a note that is not there", async () => {
    const body = await callTool("delete_note", { id: MISSING_ID });

    expect(body.error).toBeUndefined();
    expect(body.result?.isError).toBe(true);
    expect(textOf(body)).toContain("list_notes");
  });
});
