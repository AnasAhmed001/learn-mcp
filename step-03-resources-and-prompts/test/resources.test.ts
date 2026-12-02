import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { callTool, listResourceTemplates, listResources, readResource } from "./helpers";

const MISSING_ID = "99999999-9999-4999-8999-999999999999";

beforeEach(async () => {
  await reset();
});

async function createNote(title: string, body: string): Promise<string> {
  const created = await callTool<{ id: string }>("create_note", { title, body });
  return created.result?.structuredContent?.id ?? "";
}

describe("notes as resources", () => {
  it("advertises the note://{id} template", async () => {
    const templates = await listResourceTemplates();

    expect(templates.map((template) => template.uriTemplate)).toContain("note://{id}");
    expect(templates[0]?.mimeType).toBe("text/markdown");
    expect(templates[0]?.description).toBeTruthy();
  });

  it("lists each note with a resource URI the host can attach", async () => {
    const id = await createNote("Karachi Foods call", "Ali wants the price list by Friday.");

    const resources = await listResources();

    expect(resources).toHaveLength(1);
    expect(resources[0]?.uri).toBe(`note://${id}`);
    expect(resources[0]?.name).toBe("Karachi Foods call");
    expect(resources[0]?.mimeType).toBe("text/markdown");
  });

  it("returns the note text from resources/read", async () => {
    const id = await createNote("Karachi Foods call", "Ali wants the price list by Friday.");

    const body = await readResource(`note://${id}`);

    expect(body.error).toBeUndefined();
    expect(body.result?.contents).toHaveLength(1);
    expect(body.result?.contents[0]?.uri).toBe(`note://${id}`);
    expect(body.result?.contents[0]?.mimeType).toBe("text/markdown");
    expect(body.result?.contents[0]?.text).toContain("Karachi Foods call");
    expect(body.result?.contents[0]?.text).toContain("price list by Friday");
  });

  it("stops listing a note once it is deleted", async () => {
    const id = await createNote("Delete me", "Temporary.");

    await callTool("delete_note", { id });

    expect(await listResources()).toEqual([]);
    expect((await readResource(`note://${id}`)).error).toBeDefined();
  });

  it("answers a missing note as a resource error naming the URI", async () => {
    const body = await readResource(`note://${MISSING_ID}`);

    expect(body.result).toBeUndefined();
    expect(body.error?.message).toContain(MISSING_ID);
    expect(body.error?.message).toContain("list the resources");
  });

  it("rejects a URI that carries no usable id", async () => {
    const body = await readResource("note://not-a-uuid");

    expect(body.result).toBeUndefined();
    expect(body.error?.message).toContain("not-a-uuid");
  });
});
