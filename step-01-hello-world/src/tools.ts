import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";

// Zod 4 schemas do three jobs at once: they give us the TypeScript type, check
// the arguments at runtime, and produce the JSON Schema the model reads in
// tools/list. One schema, so the three can never drift apart.

const GreetInput = z.object({
  name: z
    .string()
    .min(1)
    .max(80)
    .describe("The person or team to greet, for example \"Ayesha\" or \"the Stockroom sales team\"."),
});

const GreetOutput = z.object({
  greeting: z.string(),
  name: z.string(),
});

const GetTimeInput = z.object({
  timezone: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      "An IANA timezone name, for example \"Asia/Karachi\" or \"America/New_York\". Omit it to get UTC.",
    ),
});

const GetTimeOutput = z.object({
  iso: z.string().describe("The current time in ISO 8601 format, always in UTC."),
  formatted: z.string().describe("The current time written out in the requested timezone."),
  timezone: z.string().describe("The IANA timezone the time was written out in."),
});

/**
 * Returns the timezone to use, or null if the caller gave a name that is not
 * a real IANA zone. Intl knows every valid zone, so we let it do the checking
 * instead of keeping our own list.
 */
function resolveTimeZone(timezone: string | undefined): string | null {
  if (timezone === undefined) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return timezone;
  } catch {
    return null;
  }
}

export function registerTools(server: McpServer): void {
  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Return a friendly greeting for a person or team by name. Use this when the user asks you to greet, welcome or say hello to someone.",
      inputSchema: GreetInput,
      outputSchema: GreetOutput,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const output = { greeting: `Hello, ${name}!`, name };
      return {
        content: [{ type: "text" as const, text: output.greeting }],
        structuredContent: output,
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Return the current date and time, in UTC by default or in a timezone the user names. Use this when the user asks what time or date it is.",
      inputSchema: GetTimeInput,
      outputSchema: GetTimeOutput,
      annotations: {
        readOnlyHint: true,
        // Every call returns a different time, so this is not idempotent.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const zone = resolveTimeZone(timezone);
      if (zone === null) {
        // A bad timezone name is the caller's mistake, not a server fault, so
        // return a result the model can read and retry instead of throwing.
        return {
          content: [
            {
              type: "text" as const,
              text: `Unknown timezone "${timezone}". Use an IANA name such as "Asia/Karachi", or omit the timezone for UTC.`,
            },
          ],
          isError: true,
        };
      }

      const now = new Date();
      const output = {
        iso: now.toISOString(),
        formatted: new Intl.DateTimeFormat("en-US", {
          dateStyle: "full",
          timeStyle: "long",
          timeZone: zone,
        }).format(now),
        timezone: zone,
      };
      return {
        content: [{ type: "text" as const, text: `${output.formatted} (${zone})` }],
        structuredContent: output,
      };
    },
  );
}
