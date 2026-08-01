import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { JobService } from "../../../services/jobService.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the save_job tool.
 *
 * Persists a job listing to the local SQLite database for later reference.
 */
export function registerSaveJobTool(
  server: McpServer,
  jobService: JobService
): void {
  server.registerTool(
    "save_job",
    {
      description:
        "Save a job listing to your local database for later reference and application tracking.",
      inputSchema: z.object({
        job_id: z.string().describe("Job ID from search results"),
        title: z.string().describe("Job title"),
        company: z.string().describe("Company name"),
        location: z.string().optional().nullable().describe("Job location"),
        salary_min: z.number().optional().nullable().describe("Minimum salary"),
        salary_max: z.number().optional().nullable().describe("Maximum salary"),
        salary_raw: z.string().optional().nullable().describe("Raw salary string"),
        description: z.string().optional().default("").describe("Job description"),
        url: z.string().describe("Application URL"),
        published_at: z.string().optional().nullable().describe("Publication date (ISO-8601)"),
        source: z.string().describe("Source identifier (e.g. 'adzuna', 'remotive')"),
        is_remote: z.boolean().optional().default(false).describe("Whether the position is remote"),
        category: z.string().optional().nullable().describe("Job category"),
        tags: z.array(z.string()).optional().default([]).describe("Job tags"),
      }),
    },
    async (args: {
      job_id: string;
      title: string;
      company: string;
      location?: string | null;
      salary_min?: number | null;
      salary_max?: number | null;
      salary_raw?: string | null;
      description?: string;
      url: string;
      published_at?: string | null;
      source: string;
      is_remote?: boolean;
      category?: string | null;
      tags?: string[];
    }) => {
      try {
        const job = await jobService.saveJob({
          id: args.job_id,
          title: args.title,
          company: args.company,
          location: args.location ?? null,
          salaryMin: args.salary_min ?? null,
          salaryMax: args.salary_max ?? null,
          salaryRaw: args.salary_raw ?? null,
          description: args.description ?? "",
          descriptionFull: null,
          url: args.url,
          publishedAt: args.published_at ?? null,
          source: args.source,
          isRemote: args.is_remote ?? false,
          category: args.category ?? null,
          tags: args.tags ?? [],
          raw: {},
        });

        logger.info("tools/saveJob", `Saved job ${args.job_id}`);

        return {
          content: [
            {
              type: "text" as const,
              text: `Job saved successfully:\n${JSON.stringify(job, null, 2)}`,
            },
          ],
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text" as const, text: `Error saving job: ${message}` },
          ],
          isError: true,
        };
      }
    }
  );
}
