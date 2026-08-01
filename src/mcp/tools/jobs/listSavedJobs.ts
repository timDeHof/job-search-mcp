import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { JobService } from "../../../services/jobService.js";
import { ApplicationStatusSchema } from "../../../types/job.js";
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
): string[] {
  server.registerTool(
    "list_saved_jobs",
    {
      description:
        "List jobs you've saved to your local database. " +
        "Can filter by keyword, source, application status, or remote-only.",
      inputSchema: z.object({
        query: z.string().optional().describe("Search in title, company, and description"),
        source: z.string().optional().describe("Filter by source (e.g. 'adzuna', 'remotive')"),
        status: ApplicationStatusSchema.optional().describe("Filter by application status"),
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
      status?: z.infer<typeof ApplicationStatusSchema>;
      remote_only?: boolean;
      limit?: number;
    }) => {
      try {
        // Load all applications once and index by job ID
        const apps = await jobService.listApplications();
        const appByJob = new Map(apps.map((a) => [a.jobId, a]));

        // When filtering by status, restrict the query to jobs that have an
        // application in that status so the database applies the limit instead
        // of loading the entire table and filtering in memory.
        const statusJobIds = args.status
          ? apps.filter((a) => a.status === args.status).map((a) => a.jobId)
          : undefined;

        const result = await jobService.searchLocal({
          query: args.query ?? "",
          sources: args.source ? [args.source] : undefined,
          remoteOnly: args.remote_only,
          jobIds: statusJobIds,
          limit: args.limit,
        });

        // Filter by application status if specified
        let jobs = result.jobs;
        if (args.status) {
          jobs = jobs.filter((j) => appByJob.get(j.id)?.status === args.status);
        }

        // Enrich with application status from the in-memory map
        const enriched = jobs.map((job) => {
          const app = appByJob.get(job.id) ?? null;
          return {
            id: job.id,
            title: job.title,
            company: job.company,
            location: job.location,
            salary_min: job.salaryMin,
            salary_max: job.salaryMax,
            source: job.source,
            is_remote: job.isRemote,
            description: job.description,
            url: job.url,
            published_at: job.publishedAt,
            application_status: app?.status ?? null,
            application_notes: app?.notes ?? null,
            applied_at: app?.appliedAt ?? null,
          };
        });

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

  return ["list_saved_jobs"];
}
