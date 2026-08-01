import axios from "axios";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";
import { fetchBoards, filterAndRank } from "./shared.js";

const BASE_URL = "https://boards-api.greenhouse.io/v1/boards";

/**
 * Curated list of notable company board tokens using Greenhouse.
 * Extend this list to cover more companies.
 */
const COMPANY_SLUGS: string[] = [
  "gitlab",
  "stripe",
  "airbnb",
  "instacart",
  "dropbox",
  "reddit",
  "lyft",
  "coinbase",
  "datadog",
  "hubspot",
  "asana",
  "vercel",
  "calm",
  "branch",
  "fivetran",
  "outreach",
  "talkdesk",
  "checkr",
  "seatgeek",
  "duolingo",
  "eventbrite",
  "etsy",
  "zillow",
  "theguardian",
  "buzzfeed",
  "wayfair",
  "godaddy",
  "atlassian",
  "mongodb",
  "docusign",
  "snowflake",
  "confluent",
  "hashicorp",
  "databricks",
  "palantir",
  "twilio",
  "sendgrid",
  "okta",
  "splunk",
  "newrelic",
];

interface GreenhouseLocation {
  name: string;
}

interface GreenhouseDepartment {
  id: number;
  name: string;
}

interface GreenhouseOffice {
  id: number;
  name: string;
  location: string;
}

interface GreenhouseJobResult {
  id: number;
  title: string;
  company_name: string;
  location: GreenhouseLocation;
  content: string;
  absolute_url: string;
  departments: GreenhouseDepartment[];
  offices: GreenhouseOffice[];
  first_published: string;
  updated_at: string;
  metadata: Record<string, unknown>;
}

interface GreenhouseApiResponse {
  jobs: GreenhouseJobResult[];
}

/**
 * Greenhouse Job Board source.
 *
 * Greenhouse's API is per-company — there's no general search endpoint.
 * This source queries a curated list of known company board tokens
 * in parallel and filters results by keyword.
 *
 * To add a company, append its board slug (from the Greenhouse careers URL)
 * to the COMPANY_SLUGS array.
 */
export function createGreenhouseSource(): JobSource {
  return {
    name: "greenhouse",
    label: "Greenhouse",
    requiresAuth: false,
    available: true,

    async search(params: SearchParams): Promise<SourceResult> {
      const limit = params.limit || 10;

      logger.debug(
        "greenhouse",
        `Searching ${COMPANY_SLUGS.length} boards for: "${params.query}"`
      );

      const fetcher = async (
        slug: string
      ): Promise<GreenhouseApiResponse | null> => {
        try {
          const res = await axios.get<GreenhouseApiResponse>(
            `${BASE_URL}/${slug}/jobs?content=true`,
            { timeout: 15_000 }
          );
          return res.data;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : "Unknown error";
          logger.debug("greenhouse", `Board "${slug}" failed: ${msg}`);
          return null;
        }
      };

      const results = await fetchBoards(COMPANY_SLUGS, fetcher, {
        cachePrefix: "greenhouse",
      });

      const allJobs: Job[] = [];

      for (const result of results) {
        if (!result.data) continue;

        const { board: slug, data } = result;
        const jobs = data.jobs || [];

        for (const item of jobs) {
          const locationName = item.location?.name || "";
          const isRemote =
            locationName.toLowerCase().includes("remote") ||
            locationName.toLowerCase().includes("anywhere");

          const departmentNames =
            item.departments?.map((d) => d.name).join(", ") || null;

          if (!item.absolute_url) continue;

          allJobs.push({
            id: makeJobId("greenhouse", `${slug}_${item.id}`),
            title: item.title || "Unknown Position",
            company: item.company_name || slug,
            location: locationName || null,
            salaryMin: null,
            salaryMax: null,
            salaryRaw: null,
            description: truncate(
              item.content?.replace(/<[^>]*>/g, "") || "",
              500
            ),
            descriptionFull: item.content || null,
            url: item.absolute_url,
            publishedAt: item.first_published || item.updated_at || null,
            createdAt: new Date().toISOString(),
            source: "greenhouse",
            isRemote,
            category: departmentNames,
            tags: [],
            raw: item as unknown as Record<string, unknown>,
          });
        }
      }

      // Filter by query keywords (client-side — Greenhouse has no general search endpoint)
      const { jobs, matched } = filterAndRank(allJobs, params.query, limit);

      logger.info(
        "greenhouse",
        `Found ${jobs.length} jobs for "${params.query}" across ${COMPANY_SLUGS.length} boards (${matched} matched, ${allJobs.length} total)`
      );

      return {
        jobs,
        total: allJobs.length,
        source: "greenhouse",
      };
    },
  };
}
