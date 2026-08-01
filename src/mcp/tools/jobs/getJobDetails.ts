import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import type { JobSource } from "../../../sources/types.js";
import { getAvailableSources } from "../../../sources/index.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the get_job_details tool.
 *
 * Fetches full details for a specific job from its source.
 * Falls back to returning what was already fetched during search.
 */
export function registerGetJobDetailsTool(
  server: McpServer,
  sourceRegistry: Map<string, JobSource>
): string[] {
  server.registerTool(
    "get_job_details",
    {
      description:
        "Get full details for a specific job listing. " +
        "Use the job ID returned by search_jobs.",
      inputSchema: z.object({
        job_id: z.string().describe("Job ID (e.g. 'adzuna_abc123' or 'remotive_456')"),
      }),
    },
    async (args: { job_id: string }) => {
      const { job_id } = args;
      logger.info("tools/getJobDetails", `Fetching details for ${job_id}`);

      // Parse source prefix from job ID
      const sourceName = job_id.split("_")[0];
      const source = getAvailableSources(sourceRegistry).find(
        (s) => s.name === sourceName
      );

      if (!source) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Unknown source "${sourceName}". Job ID must start with a valid source name.`,
            },
          ],
          isError: true,
        };
      }

      if (!source.getDetails) {
        return {
          content: [
            {
              type: "text" as const,
              text:
                `The "${sourceName}" source does not support individual job detail lookups. ` +
                "The search results already contain the available details.",
            },
          ],
          isError: true,
        };
      }

      try {
        const job = await source.getDetails(job_id);

        if (!job) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Job "${job_id}" not found in ${sourceName}.`,
              },
            ],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(job, null, 2),
            },
          ],
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            { type: "text" as const, text: `Error fetching job details: ${message}` },
          ],
          isError: true,
        };
      }
    }
  );

  return ["get_job_details"];
}
