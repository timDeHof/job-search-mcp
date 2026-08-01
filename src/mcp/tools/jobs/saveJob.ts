import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { JobService } from "../../../services/jobService.js";
import { logger } from "../../../utils/logger.js";

const saveJobInputSchema = z.object({
  job_id: z.string().describe("Job ID from search results"),
  title: z.string().describe("Job title"),
  company: z.string().describe("Company name"),
  location: z.string().optional().nullable().describe("Job location"),
  salary_min: z.number().optional().nullable().describe("Minimum salary"),
  salary_max: z.number().optional().nullable().describe("Maximum salary"),
  salary_raw: z.string().optional().nullable().describe("Raw salary string"),
  description: z.string().optional().default("").describe("Job description"),
  url: z.url().describe("Application URL"),
  published_at: z.iso.datetime({ offset: true }).optional().nullable().describe("Publication date (ISO-8601, accepts timezone offsets e.g. 2026-07-01T12:00:00+02:00)"),
  source: z.string().describe("Source identifier (e.g. 'adzuna', 'remotive')"),
  is_remote: z.boolean().optional().default(false).describe("Whether the position is remote"),
  category: z.string().optional().nullable().describe("Job category"),
  tags: z.array(z.string()).optional().default([]).describe("Job tags"),
});

type SaveJobArgs = z.infer<typeof saveJobInputSchema>;

/**
 * Register the save_job tool.
 *
 * Persists a job listing to the local SQLite database for later reference.
 */
export function registerSaveJobTool(
  server: McpServer,
  jobService: JobService
): string[] {
  server.registerTool(
    "save_job",
    {
      description:
        "Save a job listing to your local database for later reference and application tracking.",
      inputSchema: saveJobInputSchema,
    },
    async (args: SaveJobArgs) => {
      try {
        const job = await jobService.saveJob({
          id: args.job_id,
          title: args.title,
          company: args.company,
          location: args.location ?? null,
          salaryMin: args.salary_min ?? null,
          salaryMax: args.salary_max ?? null,
          salaryRaw: args.salary_raw ?? null,
          description: args.description,
          descriptionFull: null,
          url: args.url,
          publishedAt: args.published_at ?? null,
          createdAt: new Date().toISOString(),
          source: args.source,
          isRemote: args.is_remote,
          category: args.category ?? null,
          tags: args.tags,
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

  return ["save_job"];
}
