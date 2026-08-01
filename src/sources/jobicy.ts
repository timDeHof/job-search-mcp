import axios from "axios";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";

const BASE_URL = "https://jobicy.com/api/v2/remote-jobs";

interface JobicyJobResult {
  id: number;
  url: string;
  jobSlug: string;
  jobTitle: string;
  companyName: string;
  companyLogo: string;
  jobIndustry: string[];
  jobType: string[];
  jobGeo: string;
  jobLevel: string;
  jobExcerpt: string;
  jobDescription: string;
  pubDate: string;
  salaryMin: number;
  salaryMax: number;
  salaryCurrency: string;
  salaryPeriod: string;
}

interface JobicyResponse {
  success: boolean;
  statusCode: number;
  jobCount: number;
  jobs: JobicyJobResult[];
}

/**
 * Jobicy — structured JSON API for remote jobs.
 * Returns jobs with salary ranges, seniority levels, and industry tags.
 * Free public API — no authentication required.
 */
export function createJobicySource(): JobSource {
  return {
    name: "jobicy",
    label: "Jobicy",
    requiresAuth: false,
    available: true,

    async search(params: SearchParams): Promise<SourceResult> {
      const limit = params.limit || 10;
      const queryLower = params.query?.toLowerCase() || "";

      logger.debug("jobicy", `Searching: "${params.query}"`);

      try {
        // Fetch up to 50 jobs; use the first keyword as a tag filter if available
        const keywords = queryLower.split(/\s+/).filter(Boolean);
        const firstKeyword = keywords.length > 0 ? keywords[0] : undefined;

        const url = firstKeyword
          ? `${BASE_URL}?count=50&tag=${encodeURIComponent(firstKeyword)}`
          : `${BASE_URL}?count=50`;

        const response = await axios.get<JobicyResponse>(url, {
          timeout: 15_000,
          headers: {
            Accept: "application/json",
          },
        });

        const raw = response.data;
        const jobItems: JobicyJobResult[] = (raw?.jobs || []).filter(
          (item) => Boolean(item.url)
        );

        const allJobs: Job[] = jobItems.map((item: JobicyJobResult) => {
          // Build a salary string from structured fields
          let salaryRaw: string | null = null;
          if (item.salaryMin > 0 || item.salaryMax > 0) {
            const currency = item.salaryCurrency || "USD";
            const period = item.salaryPeriod || "yearly";
            const minStr = item.salaryMin > 0 ? item.salaryMin.toLocaleString() : "";
            const maxStr = item.salaryMax > 0 ? item.salaryMax.toLocaleString() : "";
            if (minStr && maxStr) {
              salaryRaw = `${currency} ${minStr} - ${maxStr} / ${period}`;
            } else if (minStr) {
              salaryRaw = `${currency} ${minStr}+ / ${period}`;
            } else if (maxStr) {
              salaryRaw = `${currency} Up to ${maxStr} / ${period}`;
            }
          }

          // Detect remote from geo / description
          const geo = item.jobGeo || "";
          const isRemote =
            !geo ||
            geo.toLowerCase().includes("remote") ||
            geo.toLowerCase().includes("anywhere");

          // Strip HTML tags for truncated description
          const plainDesc = item.jobDescription
            ? item.jobDescription.replace(/<[^>]*>/g, "").trim()
            : item.jobExcerpt || "";

          return {
            id: makeJobId("jobicy", item.id),
            title: item.jobTitle || "Unknown Position",
            company: item.companyName || "Unknown Company",
            location: geo || null,
            salaryMin: item.salaryMin > 0 ? item.salaryMin : null,
            salaryMax: item.salaryMax > 0 ? item.salaryMax : null,
            salaryRaw,
            description: truncate(plainDesc, 500),
            descriptionFull: item.jobDescription || null,
            url: item.url,
            publishedAt: item.pubDate || null,
            createdAt: new Date().toISOString(),
            source: "jobicy",
            isRemote,
            category: item.jobIndustry?.[0] || null,
            tags: [
              ...(item.jobIndustry || []),
              item.jobLevel,
              ...(item.jobType || []),
            ].filter(Boolean) as string[],
            raw: item as unknown as Record<string, unknown>,
          };
        });

        // Client-side keyword filtering (refines the server-side tag filter)
        const filtered =
          keywords.length > 0
            ? allJobs.filter((job) => {
                const text = [
                  job.title.toLowerCase(),
                  job.company.toLowerCase(),
                  job.description?.toLowerCase() || "",
                  ...job.tags.map((t) => t.toLowerCase()),
                  job.location?.toLowerCase() || "",
                ].join(" ");
                return keywords.some((kw) => text.includes(kw));
              })
            : allJobs;

        const jobs = filtered.slice(0, limit);

        logger.info(
          "jobicy",
          `Found ${jobs.length} jobs for "${params.query}" (${filtered.length} matched, ${allJobs.length} total)`
        );

        return {
          jobs,
          total: allJobs.length,
          source: "jobicy",
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        logger.error("jobicy", `Search failed: ${message}`, error);
        return {
          jobs: [],
          total: 0,
          source: "jobicy",
          error: message,
        };
      }
    },
  };
}
