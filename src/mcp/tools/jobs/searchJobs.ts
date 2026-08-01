import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import type { JobSource } from "../../../sources/types.js";
import { getAvailableSources } from "../../../sources/index.js";
import type { DedupeService } from "../../../services/dedupeService.js";
import type { ScoringService } from "../../../services/scoringService.js";
import type { Job } from "../../../types/job.js";
import { logger } from "../../../utils/logger.js";

const SEARCH_TIMEOUT_MS = 30_000;

function withTimeout<T>(promise: Promise<T>, ms: number, sourceName: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Source "${sourceName}" timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Register the search_jobs tool.
 *
 * Searches across all available job sources and returns deduplicated,
 * relevance-scored results.
 */
export function registerSearchJobsTool(
  server: McpServer,
  sourceRegistry: Map<string, JobSource>,
  dedupeService: DedupeService,
  scoringService: ScoringService
): string[] {

  server.registerTool(
    "search_jobs",
    {
      description:
        "Search for job listings across multiple sources (Adzuna, Remotive, RemoteOK, Greenhouse, Lever, We Work Remotely, Jobicy). " +
        "Results are deduplicated and ranked by relevance.",
      inputSchema: z.object({
        query: z
          .string()
          .describe("Job title, keywords, or company to search for"),
        location: z
          .string()
          .optional()
          .describe("City, state, or zip code (e.g., 'New York', 'remote')"),
        country: z
          .string()
          .optional()
          .describe("Country code (us, gb, au, ca, de, fr, etc.)"),
        remote_only: z
          .boolean()
          .optional()
          .default(false)
          .describe("Only return remote-friendly positions"),
        sources: z
          .array(z.string())
          .optional()
          .describe(
            "Specific sources to search (e.g. ['adzuna', 'remotive', 'remoteok', 'greenhouse', 'lever', 'weworkremotely', 'jobicy'])"
          ),
        limit: z
          .number()
          .int()
          .positive()
          .min(1)
          .max(50)
          .optional()
          .default(10)
          .describe("Number of results per source to return"),
        page: z
          .number()
          .int()
          .positive()
          .min(1)
          .optional()
          .default(1)
          .describe("Page number of results"),
      }),
    },
    async (args: {
      query: string;
      location?: string;
      country?: string;
      remote_only?: boolean;
      sources?: string[];
      limit?: number;
      page?: number;
    }) => {
      const available = getAvailableSources(sourceRegistry);
      const activeSources = args.sources
        ? available.filter((s) => args.sources!.includes(s.name))
        : available;

      if (activeSources.length === 0) {
        const requested = args.sources ?? [];
        const hasAdzuna = requested.includes("adzuna");
        return {
          content: [
            {
              type: "text" as const,
              text: hasAdzuna
                ? "No job sources are available. " +
                  "Check that your ADZUNA_APP_ID and ADZUNA_APP_KEY are configured."
                : "No matching job sources are configured. " +
                  "Source-independent providers (remoteok, weworkremotely, jobicy) are available without API keys; " +
                  "request one of those, or configure the credentials for the sources you asked for.",
            },
          ],
          isError: true,
        };
      }

      logger.info(
        "tools/searchJobs",
        `Searching "${args.query}" across ${activeSources.length} sources`
      );

      // Search all sources in parallel
      const results = await Promise.all(
        activeSources.map((source) =>
          withTimeout(
            source.search({
              query: args.query,
              location: args.location,
              country: args.country,
              remoteOnly: args.remote_only,
              limit: args.limit,
              page: args.page,
            }),
            SEARCH_TIMEOUT_MS,
            source.name
          )
            .catch((err) => {
              const msg = err instanceof Error ? err.message : String(err);
              logger.error("tools/searchJobs", `Source "${source.name}" failed: ${msg}`);
              return {
                source: source.name,
                jobs: [] as Job[],
                total: 0,
                error: msg,
              };
            })
        )
      );

      // Collect all jobs and check for errors
      const allJobs = results.flatMap((r) => r.jobs);
      const errors = results.filter((r) => r.error).map((r) => `${r.source}: ${r.error}`);

        // Deduplicate and score
        const uniqueJobs = dedupeService.deduplicate(allJobs);
      const scored = scoringService.score(uniqueJobs, {
        query: args.query,
        location: args.location,
      });

      const formatted = scored.map((job) => ({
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
        score: job.score,
        match_reasons: job.matchReasons,
      }));

      let responseText = JSON.stringify(formatted, null, 2);

      if (errors.length > 0) {
        responseText += `\n\n---\nSource errors:\n${errors.join("\n")}`;
      }

      return {
        content: [{ type: "text" as const, text: responseText }],
      };
    }
  );

  return ["search_jobs"];
}
