import type { Job, ScoredJob, SearchParams } from "../types/job.js";
import { logger } from "../utils/logger.js";

/**
 * ScoringService ranks job listings by relevance to the search query.
 *
 * Scoring factors (weighted):
 * - Title keyword match (highest weight)
 * - Company reputation / familiarity
 * - Location match
 * - Recency
 * - Remote-friendly bonus
 */
export class ScoringService {
  /**
   * Score and rank a list of jobs by relevance to the search params.
   */
  score(jobs: Job[], params: SearchParams): ScoredJob[] {
    const queryTerms = this.tokenize(params.query);
    const locationTerms = params.location ? this.tokenize(params.location) : [];

    const scored = jobs.map((job) => this.scoreJob(job, queryTerms, locationTerms));

    // Sort by score descending
    scored.sort((a, b) => b.score - a.score);

    logger.debug(
      "scoringService",
      `Scored ${scored.length} jobs (top: ${scored[0]?.score ?? 0})`
    );

    return scored;
  }

  private scoreJob(
    job: Job,
    queryTerms: string[],
    locationTerms: string[]
  ): ScoredJob {
    let score = 0;
    const matchReasons: string[] = [];

    // ── Title match (weight: 50) ──
    const titleLower = job.title.toLowerCase();
    for (const term of queryTerms) {
      if (titleLower.includes(term)) {
        score += 50;
        matchReasons.push(`Title matches "${term}"`);
        break; // Only count once per term group
      }
    }

    // ── Company match (weight: 20) ──
    const companyLower = job.company.toLowerCase();
    for (const term of queryTerms) {
      if (companyLower.includes(term)) {
        score += 20;
        matchReasons.push(`Company matches "${term}"`);
        break;
      }
    }

    // ── Description match (weight: 15) ──
    const descLower = job.description.toLowerCase();
    let descMatches = 0;
    for (const term of queryTerms) {
      if (descLower.includes(term)) {
        descMatches++;
      }
    }
    if (descMatches > 0) {
      const descScore = Math.min(descMatches * 5, 15);
      score += descScore;
      matchReasons.push(`Description matches ${descMatches} terms`);
    }

    // ── Location match (weight: 10) ──
    if (locationTerms.length > 0 && job.location) {
      const locLower = job.location.toLowerCase();
      for (const term of locationTerms) {
        if (locLower.includes(term)) {
          score += 10;
          matchReasons.push(`Location matches "${term}"`);
          break;
        }
      }
    }

    // ── Remote bonus (weight: 5) ──
    if (job.isRemote) {
      score += 5;
      matchReasons.push("Remote position");
    }

    // ── Salary bonus (weight: 10) ──
    if (job.salaryMax !== null && job.salaryMax > 0) {
      score += 10;
      matchReasons.push("Salary data available");
    }

    // ── Recency bonus (weight: 5) ──
    if (job.publishedAt) {
      const daysOld = this.daysSince(job.publishedAt);
      if (daysOld <= 7) {
        score += 5;
        matchReasons.push("Posted within the last week");
      } else if (daysOld <= 30) {
        score += 2;
      }
    }

    return {
      ...job,
      score,
      matchReasons,
    };
  }

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
  }

  private daysSince(isoDate: string): number {
    const then = new Date(isoDate).getTime();
    const now = Date.now();
    return Math.floor((now - then) / (1000 * 60 * 60 * 24));
  }
}
