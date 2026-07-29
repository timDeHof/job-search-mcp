import type { Job } from "../types/job.js";
import { logger } from "../utils/logger.js";

/**
 * Deduplication strategies for job listings.
 */
export type DedupeStrategy = "exact" | "fuzzy" | "none";

/**
 * DedupeService removes duplicate job listings from combined results.
 *
 * Deduplication is performed across sources using composite keys:
 * - `exact`: title + company (case-insensitive, trimmed)
 * - `fuzzy`: exact + normalized location comparison
 */
export class DedupeService {
  private strategy: DedupeStrategy;

  constructor(strategy: DedupeStrategy = "exact") {
    this.strategy = strategy;
  }

  /**
   * Deduplicate a list of jobs, keeping the first occurrence.
   */
  deduplicate(jobs: Job[]): Job[] {
    if (this.strategy === "none" || jobs.length <= 1) {
      return jobs;
    }

    const seen = new Map<string, Job>();
    const result: Job[] = [];

    for (const job of jobs) {
      const key = this.makeKey(job);

      if (!seen.has(key)) {
        seen.set(key, job);
        result.push(job);
      } else {
        logger.debug(
          "dedupeService",
          `Removed duplicate: "${job.title}" at ${job.company} (${job.source}:${job.id})`
        );
      }
    }

    const removed = jobs.length - result.length;
    if (removed > 0) {
      logger.info("dedupeService", `Removed ${removed} duplicate jobs`);
    }

    return result;
  }

  /**
   * Set the deduplication strategy at runtime.
   */
  setStrategy(strategy: DedupeStrategy): void {
    this.strategy = strategy;
    logger.debug("dedupeService", `Strategy set to "${strategy}"`);
  }

  private makeKey(job: Job): string {
    const title = job.title.toLowerCase().trim();
    const company = job.company.toLowerCase().trim();

    switch (this.strategy) {
      case "exact":
        return `${title}|${company}`;
      case "fuzzy": {
        const location = (job.location ?? "").toLowerCase().trim().slice(0, 20);
        return `${title}|${company}|${location}`;
      }
      default:
        return job.id;
    }
  }
}
