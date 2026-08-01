import axios from "axios";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";

const BASE_URL = "https://remoteok.com/api";

interface RemoteOkJobResult {
  id: string;
  slug: string;
  epoch: number;
  date: string;
  company: string;
  company_logo: string;
  position: string;
  tags: string[];
  description: string;
  location: string;
  apply_url: string;
  salary_min: number;
  salary_max: number;
  logo: string;
  url: string;
}

/**
 * RemoteOK remote-only job source.
 * Free public API — no authentication required.
 * Returns all remote jobs. First array element is the terms notice.
 */
export function createRemoteOkSource(): JobSource {
  return {
    name: "remoteok",
    label: "RemoteOK",
    requiresAuth: false,
    available: true,

    async search(params: SearchParams): Promise<SourceResult> {
      const limit = params.limit || 10;
      const queryLower = params.query?.toLowerCase() || "";

      logger.debug("remoteok", `Searching: "${params.query}"`);

      try {
        const response = await axios.get<unknown[]>(BASE_URL, {
          timeout: 15_000,
          headers: {
            Accept: "application/json",
          },
        });

        const raw = response.data || [];

        // First element is the terms/legal notice — skip it
        const jobItems = (raw.slice(1) as RemoteOkJobResult[]) || [];

        const allJobs: Job[] = jobItems.map((item: RemoteOkJobResult) => {
          // Detect remote location vs in-person
          const location = item.location || "";
          const isRemote =
            !location ||
            location.toLowerCase().includes("remote") ||
            location.toLowerCase().includes("anywhere");

          return {
            id: makeJobId("remoteok", item.id),
            title: item.position || "Unknown Position",
            company: item.company || "Unknown Company",
            location: item.location || null,
            salaryMin: item.salary_min > 0 ? item.salary_min : null,
            salaryMax: item.salary_max > 0 ? item.salary_max : null,
            salaryRaw:
              item.salary_min > 0 && item.salary_max > 0
                ? `$${item.salary_min.toLocaleString()} - $${item.salary_max.toLocaleString()}`
                : item.salary_min > 0
                  ? `$${item.salary_min.toLocaleString()}+`
                  : item.salary_max > 0
                    ? `Up to $${item.salary_max.toLocaleString()}`
                    : null,
            description: truncate(
              item.description?.replace(/<[^>]*>/g, "") || "",
              500
            ),
            descriptionFull: item.description || null,
            url: item.url || item.apply_url,
            publishedAt: item.date || null,
            source: "remoteok",
            isRemote,
            category: null,
            tags: item.tags || [],
            raw: item as unknown as Record<string, unknown>,
          };
        });

        // Filter by query keywords (client-side — RemoteOK has no server-side search)
        const keywords = queryLower
          .split(/\s+/)
          .filter(Boolean);
        const filtered =
          keywords.length > 0
            ? allJobs.filter((job) => {
                const text = [
                  job.title.toLowerCase(),
                  job.company.toLowerCase(),
                  job.description?.toLowerCase() || "",
                  ...job.tags.map((t) => t.toLowerCase()),
                ].join(" ");
                return keywords.some((kw) => text.includes(kw));
              })
            : allJobs;

        // Sort by epoch (newest first)
        filtered.sort((a, b) => {
          const aEpoch = (a.raw?.epoch as number) || 0;
          const bEpoch = (b.raw?.epoch as number) || 0;
          return bEpoch - aEpoch;
        });

        const jobs = filtered.slice(0, limit);

        logger.info(
          "remoteok",
          `Found ${jobs.length} jobs for "${params.query}" (${filtered.length} matched, ${allJobs.length} total)`
        );

        return {
          jobs,
          total: allJobs.length,
          source: "remoteok",
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        logger.error("remoteok", `Search failed: ${message}`, error);
        return {
          jobs: [],
          total: 0,
          source: "remoteok",
          error: message,
        };
      }
    },
  };
}
