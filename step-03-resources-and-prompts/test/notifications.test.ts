import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { callTool } from "./helpers";

const MISSING_ID = "99999999-9999-4999-8999-999999999999";
const LIST_CHANGED = "notifications/resources/list_changed";

beforeEach(async () => {
  await reset();
});

/**
 * The notification travels on the response to the write that caused it, so it
 * is observable without a second connection: the response becomes a short SSE
 * stream, notification first, result last.
 */
describe("list-changed notifications", () => {
  it("announces a created note before returning the result", async () => {
    const body = await callTool<{ id: string }>("create_note", {
      title: "Karachi Foods call",
      body: "Ali wants the price list.",
    });

    expect(body.error).toBeUndefined();
    expect(body.notifications?.map((notification) => notification.method)).toEqual([LIST_CHANGED]);
    expect(body.result?.structuredContent?.id).toBeTruthy();

    // Order matters: the client hears about the change before it reads the
    // id, so a client that re-lists on notification already sees the note.
    const methods = (body.messages ?? []).map((message) => message.method ?? "result");
    expect(methods).toEqual([LIST_CHANGED, "result"]);
  });

  it("announces a deleted note", async () => {
    const created = await callTool<{ id: string }>("create_note", {
      title: "Delete me",
      body: "Temporary.",
    });
    const id = created.result?.structuredContent?.id;

    const deleted = await callTool("delete_note", { id });
    expect(deleted.notifications?.map((notification) => notification.method)).toEqual([LIST_CHANGED]);
    expect(deleted.result?.structuredContent).toMatchObject({ id, deleted: true });
  });

  it("stays quiet when the delete found nothing", async () => {
    const body = await callTool("delete_note", { id: MISSING_ID });

    expect(body.result?.isError).toBe(true);
    expect(body.notifications).toEqual([]);
    expect(body.messages).toHaveLength(1);
  });

  it("stays quiet for reads and for failed writes", async () => {
    const listed = await callTool("list_notes", {});
    expect(listed.notifications).toEqual([]);

    const rejected = await callTool("create_note", { title: "   ", body: "A real body." });
    expect(rejected.result?.isError).toBe(true);
    expect(rejected.notifications).toEqual([]);
  });
});
