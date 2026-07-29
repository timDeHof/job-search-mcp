import type { SearchParams } from "../types/job.js";
import type { JobSource, SourceResult } from "./types.js";
import { logger } from "../utils/logger.js";

/**
 * Indeed job search source — STUB.
 *
 * Indeed does not offer a free public API for job search.
 * To implement this source, you will need either:
 *   1. An Indeed Publisher API key (paid/partner program)
 *   2. A scraping solution (e.g. Puppeteer, Playwright, or a scraping service)
 *
 * Architecture reference:
 * - Implement the `search(params)` method returning `SourceResult`
 * - Normalize Indeed's job format into the shared `Job` type
 * - Register the source in `sources/index.ts`
 */
export function createIndeedSource(): JobSource {
  return {
    name: "indeed",
    label: "Indeed",
    requiresAuth: true,
    available: false,

    async search(_params: SearchParams): Promise<SourceResult> {
      logger.warn("indeed", "Indeed source is not yet implemented");
      return {
        jobs: [],
        total: 0,
        source: "indeed",
        error:
          "Indeed source is not implemented. " +
          "See src/sources/indeed.ts for implementation instructions.",
      };
    },
  };
}
