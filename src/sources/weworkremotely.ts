import axios from "axios";
import { XMLParser } from "fast-xml-parser";
import type { Job, SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { makeJobId, truncate } from "../utils/normalize.js";
import { logger } from "../utils/logger.js";

const RSS_URL = "https://weworkremotely.com/remote-jobs.rss";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  isArray: (name) => name === "item",
});

/**
 * Parse "Company: Position" title format into company and title.
 * Falls back gracefully if no separator is found.
 */
function parseWwrTitle(rawTitle: string): { company: string; title: string } {
  const colonIdx = rawTitle.indexOf(": ");
  if (colonIdx > 0) {
    return {
      company: rawTitle.slice(0, colonIdx).trim(),
      title: rawTitle.slice(colonIdx + 2).trim(),
    };
  }
  // No separator found — use whole string as title
  return { company: "Unknown Company", title: rawTitle.trim() };
}

/**
 * We Work Remotely — RSS-based remote-only job board.
 * Returns ~100 remote jobs across design, programming, marketing, and more.
 * Free public RSS feed — no authentication required.
 */
export function createWeworkremotelySource(): JobSource {
  return {
    name: "weworkremotely",
    label: "We Work Remotely",
    requiresAuth: false,
    available: true,

    async search(params: SearchParams): Promise<SourceResult> {
      const limit = params.limit || 10;
      const queryLower = params.query?.toLowerCase() || "";

      logger.debug("weworkremotely", `Searching: "${params.query}"`);

      try {
        const response = await axios.get<string>(RSS_URL, {
          timeout: 15_000,
          headers: {
            Accept: "application/rss+xml, application/xml, text/xml",
          },
        });

        const rawXml = response.data;
        if (!rawXml) {
          return { jobs: [], total: 0, source: "weworkremotely" };
        }

        const parsed = parser.parse(rawXml);
        const items = parsed?.rss?.channel?.item || [];

        const allJobs: Job[] = items.map((item: Record<string, unknown>) => {
          const rawTitle = (item.title as string) || "";
          const { company, title } = parseWwrTitle(rawTitle);
          const link = (item.link as string) || "";
          const rawHtmlDesc = (item.description as string) || "";
          const category = (item.category as string) || null;
          const region = (item.region as string) || null;
          const jobType = (item.type as string) || null;
          const pubDate = (item.pubDate as string) || null;
          const guid = (item.guid as string) || link;

          // Derive ID from the URL slug (last segment of the URL path)
          const idSlug = guid.split("/").pop() || guid;

          // Parse pubDate defensively — some feed items carry a malformed date
          const parsedPubDate = pubDate ? new Date(pubDate) : null;
          const publishedAt =
            parsedPubDate && !Number.isNaN(parsedPubDate.getTime())
              ? parsedPubDate.toISOString()
              : null;

          // Strip HTML for the truncated description
          const plainDesc = rawHtmlDesc.replace(/<[^>]*>/g, "").trim();

          return {
            id: makeJobId("weworkremotely", idSlug),
            title,
            company,
            location: region || null,
            salaryMin: null,
            salaryMax: null,
            salaryRaw: null,
            description: truncate(plainDesc, 500),
            descriptionFull: plainDesc || null,
            url: link,
            publishedAt,
            source: "weworkremotely",
            isRemote: true, // All We Work Remotely listings are remote
            category,
            tags: [category, jobType].filter(Boolean) as string[],
            raw: {
              region,
              type: jobType,
              category,
              guid,
            },
          };
        });

        // Client-side keyword filtering
        const keywords = queryLower.split(/\s+/).filter(Boolean);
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
          "weworkremotely",
          `Found ${jobs.length} jobs for "${params.query}" (${filtered.length} matched, ${allJobs.length} total)`
        );

        return {
          jobs,
          total: allJobs.length,
          source: "weworkremotely",
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        logger.error("weworkremotely", `Search failed: ${message}`, error);
        return {
          jobs: [],
          total: 0,
          source: "weworkremotely",
          error: message,
        };
      }
    },
  };
}
