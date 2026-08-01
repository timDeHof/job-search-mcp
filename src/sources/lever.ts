import axios from "axios";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";

const BASE_URL = "https://api.lever.co/v0/postings";

/**
 * Display names for slugs that don't match simple capitalization.
 */
const COMPANY_NAMES: Record<string, string> = {
  dbtlabs: "dbt Labs",
  washingtonpost: "The Washington Post",
  scaleai: "Scale AI",
  netapp: "NetApp",
};

/**
 * Curated list of notable company slugs using Lever.
 * Extend this list to cover more companies.
 */
const COMPANY_SLUGS: string[] = [
  "spotify",
  "palantir",
  "ramp",
  "notion",
  "webflow",
  "vanta",
  "rippling",
  "brex",
  "benchling",
  "scaleai",
  "andela",
  "dbtlabs",
  "retool",
  "loom",
  "tandem",
  "clearbit",
  "pilot",
  "arc",
  "quora",
  "zendesk",
  "washingtonpost",
  "netapp",
  "walmart",
  "netflix",
  "redfin",
  "opendoor",
  "chime",
  "deel",
  "doordash",
  "figma",
  "gusto",
  "hopin",
  "intercom",
  "linear",
  "mixpanel",
];

interface LeverCategories {
  team: string;
  department: string;
  location: string;
  commitment: string;
}

interface LeverJobResult {
  id: string;
  text: string;
  categories: LeverCategories;
  description: string;
  descriptionPlain: string;
  hostedUrl: string;
  createdAt: number;
  workplaceType: string;
  country: string;
  lists: Record<string, unknown>[];
}

/**
 * Lever Job Board source.
 *
 * Lever's API is per-company — each company has its own public board.
 * This source queries a curated list of known company slugs in parallel
 * and filters results by keyword.
 *
 * To add a company, append its slug (from the Lever careers URL)
 * to the COMPANY_SLUGS array.
 */
export function createLeverSource(): JobSource {
  return {
    name: "lever",
    label: "Lever",
    requiresAuth: false,
    available: true,

    async search(params: SearchParams): Promise<SourceResult> {
      const limit = params.limit || 10;
      const queryLower = params.query?.toLowerCase() || "";

      logger.debug(
        "lever",
        `Searching ${COMPANY_SLUGS.length} boards for: "${params.query}"`
      );

      // Fetch all company boards in parallel
      const results = await Promise.allSettled(
        COMPANY_SLUGS.map((slug) =>
          axios
            .get<LeverJobResult[]>(`${BASE_URL}/${slug}?mode=json`, {
              timeout: 15_000,
            })
            .then((res) => ({ slug, data: res.data }))
            .catch((err: unknown) => {
              const msg =
                err instanceof Error ? err.message : "Unknown error";
              logger.debug("lever", `Board "${slug}" failed: ${msg}`);
              return { slug, data: null };
            })
        )
      );

      const allJobs: Job[] = [];

      for (const result of results) {
        if (result.status !== "fulfilled" || !result.value.data) continue;

        const { slug, data } = result.value;
        const jobItems = Array.isArray(data) ? data : [];

        for (const item of jobItems) {
          const locationName = item.categories?.location || "";
          const workplaceType = item.workplaceType || "";
          const isRemote =
            workplaceType.toLowerCase() === "remote" ||
            locationName.toLowerCase().includes("remote") ||
            locationName.toLowerCase().includes("anywhere");

          const departmentName = item.categories?.department || null;

          allJobs.push({
            id: makeJobId("lever", `${slug}_${item.id}`),
            title: item.text || "Unknown Position",
            company:
              COMPANY_NAMES[slug] ||
              slug.charAt(0).toUpperCase() + slug.slice(1),
            location: locationName || null,
            salaryMin: null,
            salaryMax: null,
            salaryRaw: null,
            description: truncate(
              item.descriptionPlain || item.description?.replace(/<[^>]*>/g, "") || "",
              500
            ),
            descriptionFull: item.description || null,
            url: item.hostedUrl,
            publishedAt: item.createdAt
              ? new Date(item.createdAt).toISOString()
              : null,
            source: "lever",
            isRemote,
            category: departmentName,
            tags: [],
            raw: item as unknown as Record<string, unknown>,
          });
        }
      }

      // Filter by query keywords (client-side — Lever has no general search endpoint)
      const keywords = queryLower.split(/\s+/).filter(Boolean);
      const filtered =
        keywords.length > 0
          ? allJobs.filter((job) => {
              const text = [
                job.title.toLowerCase(),
                job.company.toLowerCase(),
                job.description?.toLowerCase() || "",
                job.category?.toLowerCase() || "",
              ].join(" ");
              return keywords.some((kw) => text.includes(kw));
            })
          : allJobs;

      // Sort by publishedAt (newest first)
      filtered.sort((a, b) => {
        if (!a.publishedAt && !b.publishedAt) return 0;
        if (!a.publishedAt) return 1;
        if (!b.publishedAt) return -1;
        return b.publishedAt.localeCompare(a.publishedAt);
      });

      const jobs = filtered.slice(0, limit);

      logger.info(
        "lever",
        `Found ${jobs.length} jobs for "${params.query}" across ${COMPANY_SLUGS.length} boards (${filtered.length} matched, ${allJobs.length} total)`
      );

      return {
        jobs,
        total: allJobs.length,
        source: "lever",
      };
    },
  };
}
