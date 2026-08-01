import axios from "axios";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";

const BASE_URL = "https://remotive.com/api/remote-jobs";

interface RemotiveJobResult {
  id: number;
  title: string;
  company_name: string;
  candidate_required_location: string;
  salary: string;
  description: string;
  url: string;
  category: string;
  tags: string[];
  publication_date: string;
  job_type: string;
}

interface RemotiveApiResponse {
  jobs: RemotiveJobResult[];
  "job-count": number;
}

/**
 * Remotive remote-only job source.
 * Free to use — no API key required.
 */
export function createRemotiveSource(): JobSource {
  return {
    name: "remotive",
    label: "Remotive",
    requiresAuth: false,
    available: true,

    async search(params: SearchParams): Promise<SourceResult> {
      const limit = params.limit || 10;

      logger.debug("remotive", `Searching: "${params.query}"`);

      try {
        const response = await axios.get<RemotiveApiResponse>(BASE_URL, {
          params: {
            search: params.query,
          },
          timeout: 15_000,
        });

        const allJobs: Job[] = (response.data.jobs || []).map(
          (item: RemotiveJobResult) => ({
            id: makeJobId("remotive", item.id),
            title: item.title || "Unknown Position",
            company: item.company_name || "Unknown Company",
            location: item.candidate_required_location || null,
            salaryMin: null,
            salaryMax: null,
            salaryRaw: item.salary || null,
            description: truncate(item.description || "", 500),
            descriptionFull: item.description || null,
            url: item.url,
            publishedAt: item.publication_date || null,
            createdAt: new Date().toISOString(),
            source: "remotive",
            isRemote: true,
            category: item.category || null,
            tags: item.tags || [],
            raw: item as unknown as Record<string, unknown>,
          })
        );

        // Slice to requested limit
        const jobs = allJobs.slice(0, limit);

        logger.info(
          "remotive",
          `Found ${jobs.length} jobs for "${params.query}"`
        );

        return {
          jobs,
          total: allJobs.length,
          source: "remotive",
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        logger.error("remotive", `Search failed: ${message}`, error);
        return {
          jobs: [],
          total: 0,
          source: "remotive",
          error: message,
        };
      }
    },
  };
}
