import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";

/**
 * A deliberately badly designed tool.
 *
 * It is kept out of the server on purpose: `registerBadTool` is never called
 * from src/index.ts, so the model never sees it. Read it next to the real
 * create_note in src/tools.ts, then read tool-design-comparison.md for why the
 * good version gets called correctly far more often.
 */
export function registerBadTool(server: McpServer): void {
  server.registerTool(
    // A vague name: is this a list, a create, a search or a delete?
    "note",
    {
      // No title, no description, no outputSchema, no annotations.
      // The model has to guess what the tool does and what "data" should hold.
      inputSchema: z.object({ data: z.string() }),
    },
    async () => ({
      // "ok" says nothing about what happened or what was created, so the model
      // cannot reference the note in a follow-up call.
      content: [{ type: "text" as const, text: "ok" }],
    }),
  );
}
