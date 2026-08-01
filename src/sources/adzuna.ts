import axios from "axios";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate, normalizeLocation } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";
import type { EnvConfig } from "../config/env.js";

const BASE_URL = "https://api.adzuna.com/v1/api/jobs";

interface AdzunaJobResult {
  id: string;
  title: string;
  company: { display_name?: string };
  location: { display_name?: string };
  salary_min: number | null;
  salary_max: number | null;
  description: string;
  redirect_url: string;
  created: string;
  category: { label?: string; tag?: string };
}

interface AdzunaApiResponse {
  results: AdzunaJobResult[];
  count: number;
  __CLASS__: string;
}

/**
 * Adzuna job search source.
 * Requires ADZUNA_APP_ID and ADZUNA_APP_KEY environment variables.
 */
export function createAdzunaSource(config: EnvConfig): JobSource {
  const hasCredentials = Boolean(config.ADZUNA_APP_ID && config.ADZUNA_APP_KEY);

  return {
    name: "adzuna",
    label: "Adzuna",
    requiresAuth: true,
    available: hasCredentials,

    async search(params: SearchParams): Promise<SourceResult> {
      if (!hasCredentials) {
        return {
          jobs: [],
          total: 0,
          source: "adzuna",
          error: "Adzuna API credentials not configured",
        };
      }

      const country = params.country || config.DEFAULT_COUNTRY || "us";
      const page = params.page || 1;
      const limit = params.limit || 10;
      const url = `${BASE_URL}/${country}/search/${page}`;

      logger.debug("adzuna", `Searching: "${params.query}" in ${country}`, {
        url,
        limit,
      });

      try {
        const response = await axios.get<AdzunaApiResponse>(url, {
          params: {
            app_id: config.ADZUNA_APP_ID,
            app_key: config.ADZUNA_APP_KEY,
            what: params.query,
            where: params.location,
            results_per_page: limit,
            "content-type": "application/json",
          },
          timeout: 15_000,
        });

        const jobs: Job[] = (response.data.results || []).map(
          (item: AdzunaJobResult) => ({
            id: makeJobId("adzuna", item.id),
            title: item.title || "Unknown Position",
            company: item.company?.display_name || "Unknown Company",
            location: normalizeLocation(item.location?.display_name),
            salaryMin: item.salary_min ?? null,
            salaryMax: item.salary_max ?? null,
            salaryRaw: null,
            description: truncate(item.description || "", 500),
            descriptionFull: item.description || null,
            url: item.redirect_url,
            publishedAt: item.created || null,
            createdAt: new Date().toISOString(),
            source: "adzuna",
            isRemote: false,
            category: item.category?.label || item.category?.tag || null,
            tags: [],
            raw: item as unknown as Record<string, unknown>,
          })
        );

        logger.info(
          "adzuna",
          `Found ${jobs.length} jobs for "${params.query}"`
        );

        return {
          jobs,
          total: response.data.count || jobs.length,
          source: "adzuna",
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        logger.error("adzuna", `Search failed: ${message}`, error);
        return {
          jobs: [],
          total: 0,
          source: "adzuna",
          error: message,
        };
      }
    },
  };
}
