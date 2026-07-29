import type { SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { logger } from "../utils/logger.js";

/**
 * LinkedIn job search source — STUB.
 *
 * LinkedIn does not offer a free public API for job search.
 * To implement this source, you will need either:
 *   1. LinkedIn Marketing/Recruiter API access (paid enterprise product)
 *   2. A scraping solution (e.g. Puppeteer, Playwright, or a scraping service)
 *
 * Architecture reference:
 * - Implement the `search(params)` method returning `SourceResult`
 * - Normalize LinkedIn's job format into the shared `Job` type
 * - Register the source in `sources/index.ts`
 */
export function createLinkedInSource(): JobSource {
  return {
    name: "linkedin",
    label: "LinkedIn",
    requiresAuth: true,
    available: false,

    async search(_params: SearchParams): Promise<SourceResult> {
      logger.warn("linkedin", "LinkedIn source is not yet implemented");
      return {
        jobs: [],
        total: 0,
        source: "linkedin",
        error:
          "LinkedIn source is not implemented. " +
          "See src/sources/linkedin.ts for implementation instructions.",
      };
    },
  };
}
