import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { JobService } from "../../../services/jobService.js";
import { ApplicationStatusSchema, type ApplicationStatus } from "../../../types/job.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the update_application_status tool.
 *
 * Tracks a user's progress on a saved job application.
 */
export function registerUpdateApplicationStatusTool(
  server: McpServer,
  jobService: JobService
): string[] {
  server.registerTool(
    "update_application_status",
    {
      description:
        "Track your application progress for a saved job. " +
        "Use this to mark jobs as applied, interviewing, offer, rejected, or archived.",
      inputSchema: z.object({
        job_id: z.string().describe("The job ID from search results or saved jobs"),
        status: ApplicationStatusSchema.describe("New application status"),
        notes: z.string().optional().describe("Optional notes about this application"),
      }),
    },
    async (args: {
      job_id: string;
      status: ApplicationStatus;
      notes?: string;
    }) => {
      try {
        // Ensure the job exists in the database first
        const existing = await jobService.getJob(args.job_id);
        if (!existing) {
          return {
            content: [
              {
                type: "text" as const,
                text:
                  `Job "${args.job_id}" is not in your saved jobs. ` +
                  "Use save_job first to save it to your database.",
              },
            ],
            isError: true,
          };
        }

        const app = await jobService.saveApplication({
          jobId: args.job_id,
          status: args.status,
          ...(args.notes !== undefined ? { notes: args.notes } : {}),
        });

        logger.info(
          "tools/updateApplicationStatus",
          `Updated ${args.job_id} → ${args.status}`
        );

        return {
          content: [
            {
              type: "text" as const,
              text:
                `Application status updated to "${args.status}"\n\n` +
                JSON.stringify(app, null, 2),
            },
          ],
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            {
              type: "text" as const,
              text: `Error updating application status: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  return ["update_application_status"];
}
