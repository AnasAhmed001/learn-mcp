import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * One prompt: `summarize_notes`.
 *
 * A prompt is a message template the *user* picks (a slash command or menu
 * entry), not something the model calls. So it contains no data and returns no
 * side effects: it just writes the request the user would otherwise type, and
 * points the model at the notes tools and resources.
 *
 * Prompts are still in the spec, but few clients surface them, which is why
 * this step keeps a single small one. Step 10 shows the modern replacement:
 * skills served as resources, which the model loads when it needs them.
 */

const SummarizeNotesArgs = z.object({
  tag: z
    .string()
    .max(60)
    .optional()
    .describe(
      'Optional tag or topic to focus on, for example "pricing" or "Karachi". Leave it out to summarize every recent note.',
    ),
});

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize notes",
      description:
        "Summarize the account notes from the last seven days, optionally only those about one tag or topic. Produces a short brief with the open follow-ups.",
      argsSchema: SummarizeNotesArgs,
    },
    ({ tag }) => {
      const topic = tag?.trim();
      const scope = topic ? `that mention "${topic}" in the title or body` : "from the last seven days";

      const text = [
        `Give me a short brief of my account notes ${scope}.`,
        "",
        "How to do it:",
        "1. Call list_notes, newest first, to see the notes and their ids. The same data is also available as note://<id> resources if this client lets you read resources.",
        "2. Call get_note for each note the brief covers; list_notes returns titles and dates only.",
        "3. Skip anything older than seven days, using each note's createdAt.",
        "4. If no note matches, say so in one sentence instead of inventing a summary.",
        "",
        "Answer in this shape, in under 200 words:",
        "- one bullet per note: the title, the date, and the one thing that matters",
        "- **Open follow-ups:** what someone still has to do, with the note title beside each item",
      ].join("\n");

      return {
        messages: [
          {
            role: "user" as const,
            content: { type: "text" as const, text },
          },
        ],
      };
    },
  );
}
