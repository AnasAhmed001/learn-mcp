import { reset } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { getPrompt, listPrompts } from "./helpers";

beforeEach(async () => {
  await reset();
});

describe("the summarize_notes prompt", () => {
  it("is listed with an optional tag argument", async () => {
    const prompts = await listPrompts();

    expect(prompts.map((prompt) => prompt.name)).toEqual(["summarize_notes"]);
    expect(prompts[0]?.title).toBe("Summarize notes");
    expect(prompts[0]?.description).toBeTruthy();

    const tag = prompts[0]?.arguments?.find((argument) => argument.name === "tag");
    expect(tag).toBeDefined();
    expect(tag?.required).toBe(false);
  });

  it("produces a message that points the model at the notes tools", async () => {
    const body = await getPrompt("summarize_notes");

    expect(body.error).toBeUndefined();
    const text = body.result?.messages[0]?.content.text ?? "";
    expect(body.result?.messages[0]?.role).toBe("user");
    expect(text).toContain("list_notes");
    expect(text).toContain("get_note");
    expect(text).toContain("note://");
    expect(text).toContain("seven days");
    expect(text).not.toContain("Karachi");
  });

  it("narrows the request when a tag is supplied", async () => {
    const body = await getPrompt("summarize_notes", { tag: "Karachi" });

    const text = body.result?.messages[0]?.content.text ?? "";
    expect(text).toContain('"Karachi"');
    expect(text).toContain("title or body");
    expect(text).toContain("say so");
  });

  it("treats a blank tag as no tag", async () => {
    const body = await getPrompt("summarize_notes", { tag: "   " });

    const text = body.result?.messages[0]?.content.text ?? "";
    expect(text).toContain("seven days");
    expect(text).not.toContain('""');
  });
});
