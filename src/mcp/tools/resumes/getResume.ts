import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { ResumeService } from "../../../services/resumeService.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the get_resume tool.
 *
 * Retrieves a stored resume by name. Returns the full text content.
 */
export function registerGetResumeTool(
  server: McpServer,
  resumeService: ResumeService
): void {
  server.registerTool(
    "get_resume",
    {
      description:
        "Retrieve your stored resume. If no name is provided, returns the default resume. " +
        "Use list_resumes to see all stored resumes.",
      inputSchema: z.object({
        name: z
          .string()
          .optional()
          .default("default")
          .describe("Resume name to retrieve (defaults to 'default')"),
      }),
    },
    async (args: { name?: string }) => {
      try {
        const resume = await resumeService.getResume(args.name ?? "default");

        if (!resume) {
          return {
            content: [
              {
                type: "text" as const,
                text:
                  args.name && args.name !== "default"
                    ? `No resume found with name "${args.name}". Use store_resume to save one first, or call get_resume without a name to check for the default.`
                    : "No resume stored yet. Use store_resume to save one first.",
              },
            ],
            isError: true,
          };
        }

        logger.info("tools/getResume", `Returning resume "${resume.name}"`);

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `## Resume: "${resume.name}"`,
                `Last updated: ${resume.updatedAt}`,
                ``,
                resume.content,
              ].join("\n"),
            },
          ],
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text" as const, text: `Error retrieving resume: ${message}` },
          ],
          isError: true,
        };
      }
    }
  );
}
