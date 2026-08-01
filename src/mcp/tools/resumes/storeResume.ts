import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { ResumeService } from "../../../services/resumeService.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the store_resume tool.
 *
 * Saves a resume (as plain text or markdown) to the local database
 * for later analysis and tailoring against job postings.
 */
export function registerStoreResumeTool(
  server: McpServer,
  resumeService: ResumeService
): void {
  server.registerTool(
    "store_resume",
    {
      description:
        "Save your resume to the local database for analysis and tailoring. " +
        "Provide the full text of your resume. You can optionally name it " +
        "(defaults to 'default'). Storing a new resume with the same name overwrites the old one.",
      inputSchema: z.object({
        resume_text: z
          .string()
          .describe(
            "Full text of your resume (plain text or markdown format preferred)"
          ),
        name: z
          .string()
          .optional()
          .default("default")
          .describe("Optional label for this resume (e.g. 'default', 'v2', 'frontend-focus')"),
      }),
    },
    async (args: { resume_text: string; name?: string }) => {
      try {
        const trimmed = args.resume_text.trim();
        if (!trimmed) {
          return {
            content: [
              { type: "text" as const, text: "Resume text cannot be empty." },
            ],
            isError: true,
          };
        }

        const resume = await resumeService.storeResume(
          trimmed,
          args.name ?? "default"
        );

        logger.info("tools/storeResume", `Stored resume "${resume.name}"`);

        const wordCount = trimmed.split(/\s+/).length;

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `✅ Resume "${resume.name}" saved successfully.`,
                ``,
                `**Summary:**`,
                `- Name: ${resume.name}`,
                `- Word count: ~${wordCount}`,
                `- Characters: ${trimmed.length}`,
                `- Last updated: ${resume.updatedAt}`,
                ``,
                `Ready to analyze. Try: analyze_resume(job_id="<id>")`,
              ].join("\n"),
            },
          ],
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text" as const, text: `Error storing resume: ${message}` },
          ],
          isError: true,
        };
      }
    }
  );
}
