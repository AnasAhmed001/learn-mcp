import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { callTool } from "./helpers";

beforeEach(async () => {
  await reset();
});

describe("stateless MCP server", () => {
  it("keeps 20 concurrent create_note calls apart", async () => {
    const titles = Array.from({ length: 20 }, (_, index) => `Note ${index}`);

    // All 20 are in flight at once. If any per-request value lived in module
    // scope, responses would cross over and carry another caller's title.
    const responses = await Promise.all(
      titles.map((title, index) =>
        callTool<{ id: string; title: string }>(
          "create_note",
          { title, body: `Body for ${title}` },
          index + 1,
        ),
      ),
    );

    responses.forEach((body, index) => {
      expect(body.error).toBeUndefined();
      expect(body.result?.structuredContent?.title).toBe(titles[index]);
    });

    const ids = responses.map((body) => body.result?.structuredContent?.id);
    expect(new Set(ids).size).toBe(ids.length);

    // Every write reached KV, so a later request answers from the shared store
    // rather than from the memory of the copy that served the write.
    const listed = await callTool<{ total: number; notes: Array<{ title: string }> }>("list_notes", {
      limit: 100,
    });
    expect(listed.result?.structuredContent?.total).toBe(20);
    expect(new Set(listed.result?.structuredContent?.notes.map((note) => note.title)).size).toBe(20);
  });
});
