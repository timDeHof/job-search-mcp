import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { JobService } from "../../../services/jobService.js";
import type { ApplicationStatus } from "../../../types/job.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the list_saved_jobs tool.
 *
 * Lists jobs saved to the local database, with optional filtering
 * by search query, status, or source.
 */
export function registerListSavedJobsTool(
  server: McpServer,
  jobService: JobService
): void {
  server.registerTool(
    "list_saved_jobs",
    {
      description:
        "List jobs you've saved to your local database. " +
        "Can filter by keyword, source, application status, or remote-only.",
      inputSchema: z.object({
        query: z.string().optional().describe("Search in title, company, and description"),
        source: z.string().optional().describe("Filter by source (e.g. 'adzuna', 'remotive')"),
        status: z
          .enum(["saved", "applied", "interviewing", "offer", "rejected", "archived"])
          .optional()
          .describe("Filter by application status"),
        remote_only: z
          .boolean()
          .optional()
          .describe("Only show remote positions"),
        limit: z.number().optional().default(20).describe("Number of results to return"),
      }),
    },
    async (args: {
      query?: string;
      source?: string;
      status?: ApplicationStatus;
      remote_only?: boolean;
      limit?: number;
    }) => {
      try {
        // If a specific status is requested, list applications first
        let applicationJobIds: Set<string> | undefined;

        if (args.status) {
          const apps = await jobService.listApplications(args.status);
          applicationJobIds = new Set(apps.map((a) => a.jobId));
        }

        const result = await jobService.searchLocal({
          query: args.query ?? "",
          sources: args.source ? [args.source] : undefined,
          remoteOnly: args.remote_only,
          limit: args.limit,
        });

        // Filter by application status if specified
        let jobs = result.jobs;
        if (applicationJobIds) {
          jobs = jobs.filter((j) => applicationJobIds!.has(j.id));
        }

        // Enrich with application status
        const enriched = await Promise.all(
          jobs.map(async (job) => {
            const app = await jobService.getApplication(job.id);
            return {
              ...job,
              application_status: app?.status ?? null,
              application_notes: app?.notes ?? null,
              applied_at: app?.appliedAt ?? null,
            };
          })
        );

        logger.info(
          "tools/listSavedJobs",
          `Found ${enriched.length} saved jobs`
        );

        if (enriched.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: "No saved jobs found matching your criteria.",
              },
            ],
          };
        }

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(enriched, null, 2),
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
              text: `Error listing saved jobs: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );
}
