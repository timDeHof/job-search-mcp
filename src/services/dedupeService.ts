import type { Job } from "../types/job.js";
import { logger } from "../utils/logger.js";

/**
 * Deduplication strategies for job listings.
 */
export type DedupeStrategy = "exact" | "fuzzy" | "none";

/**
 * Fuzzy matching threshold — minimum Jaccard similarity for title tokens
 * to consider two jobs as the same.
 */
const FUZZY_TITLE_THRESHOLD = 0.65;

/**
 * Strong-title fallback threshold — when locations aren't compatible, a title
 * match this strong is still treated as a duplicate (location data is often
 * poor or missing).
 */
const FUZZY_STRONG_TITLE_THRESHOLD = 0.9;

/**
 * A job with its fuzzy-match inputs normalized once up front.
 */
interface NormalizedJob {
  job: Job;
  company: string;
  titleTokens: Set<string>;
}

/**
 * DedupeService removes duplicate job listings from combined results.
 *
 * Strategies:
 * - `exact`: title + company (case-insensitive, trimmed)
 * - `fuzzy`: title similarity + normalized company + location proximity
 * - `none`: pass-through, no deduplication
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

    if (this.strategy === "exact") {
      return this.deduplicateExact(jobs);
    }

    return this.deduplicateFuzzy(jobs);
  }

  /**
   * Set the deduplication strategy at runtime.
   */
  setStrategy(strategy: DedupeStrategy): void {
    this.strategy = strategy;
    logger.debug("dedupeService", `Strategy set to "${strategy}"`);
  }

  // ── Exact strategy ──

  private deduplicateExact(jobs: Job[]): Job[] {
    const seen = new Set<string>();
    const result: Job[] = [];

    for (const job of jobs) {
      const key = this.makeExactKey(job);

      if (!seen.has(key)) {
        seen.add(key);
        result.push(job);
      } else {
        this.logRemoved(job);
      }
    }

    this.logCount(jobs.length, result.length);
    return result;
  }

  private makeExactKey(job: Job): string {
    const title = job.title.toLowerCase().trim();
    const company = stripCompanySuffixes(job.company);
    return `${title}|${company}`;
  }

  // ── Fuzzy strategy ──

  private deduplicateFuzzy(jobs: Job[]): Job[] {
    // Normalize each job once up front so fuzzy comparisons stay cheap and consistent.
    const normalized: NormalizedJob[] = jobs.map((job) => ({
      job,
      company: normalizeCompany(job.company),
      titleTokens: tokenizeTitle(normalizeTitle(job.title)),
    }));

    // Group by normalized company so candidates are only compared within the same company.
    const groups = new Map<string, NormalizedJob[]>();
    for (const entry of normalized) {
      const group = groups.get(entry.company);
      if (group) {
        group.push(entry);
      } else {
        groups.set(entry.company, [entry]);
      }
    }

    const result: Job[] = [];

    for (const group of groups.values()) {
      const seen: NormalizedJob[] = [];

      for (const entry of group) {
        const isDuplicate = seen.some((existing) =>
          this.isFuzzyDuplicate(entry, existing)
        );

        if (!isDuplicate) {
          seen.push(entry);
          result.push(entry.job);
        } else {
          this.logRemoved(entry.job);
        }
      }
    }

    this.logCount(jobs.length, result.length);
    return result;
  }

  /**
   * Compare two jobs using fuzzy criteria:
   * 1. Normalized company must match
   * 2. Title Jaccard similarity must meet threshold
   * 3. Locations must be compatible (token overlap or at least one unknown)
   */
  private isFuzzyDuplicate(a: NormalizedJob, b: NormalizedJob): boolean {
    // Company must match after normalization
    if (a.company !== b.company) return false;

    // Title must meet similarity threshold
    const titleSim = jaccardFromSets(a.titleTokens, b.titleTokens);
    if (titleSim < FUZZY_TITLE_THRESHOLD) return false;

    // Location compatibility — tokens should overlap or one is unknown
    if (this.locationsAreCompatible(a.job.location, b.job.location)) return true;

    // If locations aren't compatible, check if the title match is very strong
    // (>= 0.9) to still consider it a duplicate — sometimes location data is poor
    return titleSim >= 0.9;
  }

  /**
   * Check whether two job locations are compatible.
   * Two locations are compatible if:
   * - At least one is null/empty, OR
   * - They share at least one significant token after normalization
   */
  private locationsAreCompatible(
    locA: string | null,
    locB: string | null
  ): boolean {
    if (!locA || !locB) return true;

    const tokensA = tokenizeLocation(locA);
    const tokensB = tokenizeLocation(locB);

    if (tokensA.length === 0 && tokensB.length === 0) return true;

    return tokensA.some((t) => tokensB.includes(t));
  }

  private logRemoved(job: Job): void {
    logger.debug(
      "dedupeService",
      `Removed duplicate: "${job.title}" at ${job.company} (${job.source}:${job.id})`
    );
  }

  private logCount(total: number, kept: number): void {
    const removed = total - kept;
    if (removed > 0) {
      logger.info("dedupeService", `Removed ${removed} duplicate jobs (${kept}/${total} kept)`);
    }
  }
}

// ── Normalization helpers ──

/**
 * Strip only legal-entity suffixes from a company name, leaving meaningful
 * descriptors (e.g. "Software", "Solutions") intact. Used for exact matching,
 * where stripping those words would wrongly conflate distinct companies.
 */
function stripCompanySuffixes(company: string): string {
  const normalized = company
    .toLowerCase()
    .trim()
    .replace(/\./g, "")
    .replace(
      /\b(corp|corporation|inc|llc|ltd|co|incorporated|limited)\b/g,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();

  return normalized.length > 0 ? normalized : company.trim().toLowerCase();
}

/**
 * Normalize a company name by stripping legal suffixes and common noise words.
 */
function normalizeCompany(company: string): string {
  const normalized = company
    .toLowerCase()
    .trim()
    .replace(/\./g, "")
    .replace(/\b(inc|llc|ltd|corp|co|corporation|incorporated|limited|group|technologies|technology|tech|holding|holdings|saas|software|solutions|services|systems|international|intl|global|gmbh|ag|plc|sa|bv|nv|pty|lp|llp)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return normalized.length > 0 ? normalized : company.trim().toLowerCase();
}

/**
 * Normalize a job title by expanding common abbreviations and normalizing synonyms.
 *
 * Strategy:
 * 1. Strip periods (they're almost always from abbreviations like "Sr.")
 * 2. Expand abbreviated role words (swe → software engineer)
 * 3. Normalize synonyms (developer → engineer for fuzzy matching)
 */
function normalizeTitle(title: string): string {
  let t = title.toLowerCase().trim();

  // Strip periods — they're almost exclusively from abbreviations (Sr., Jr., etc.)
  t = t.replace(/\./g, "");

  // Expand common abbreviations
  const expansions: [RegExp, string][] = [
    [/\bsr\b/g, "senior"],
    [/\bjr\b/g, "junior"],
    [/\bswe\b/g, "software engineer"],
    [/\bsde\b/g, "software engineer"],
    [/\bsre\b/g, "site reliability engineer"],
    [/\bengr?\b/g, "engineer"],
    [/\bmgr\b/g, "manager"],
    [/\bdev\b/g, "developer"],
    [/\bux\b/g, "user experience"],
    [/\bui\b/g, "user interface"],
    [/\bml\b/g, "machine learning"],
    [/\bai\b/g, "artificial intelligence"],
    [/\bqa\b/g, "quality assurance"],
    [/\bpm\b/g, "project manager"],
    [/\bds\b/g, "data scientist"],
    [/\bde\b/g, "data engineer"],
    [/\bmle\b/g, "machine learning engineer"],
  ];

  for (const [pattern, replacement] of expansions) {
    t = t.replace(pattern, replacement);
  }

  // Normalize synonyms — map common role synonyms to a canonical term
  // so "Software Developer" and "Software Engineer" match each other
  const synonyms: [RegExp, string][] = [
    [/\bdeveloper\b/g, "engineer"],
  ];

  for (const [pattern, replacement] of synonyms) {
    t = t.replace(pattern, replacement);
  }

  return t;
}

/**
 * Tokenize a job title into a set of significant words for similarity comparison.
 * Removes common filler words.
 */
function tokenizeTitle(title: string): Set<string> {
  const stopWords = new Set([
    "a", "an", "the", "and", "or", "of", "in", "to", "for", "with",
    "at", "by", "on", "is", "it", "as", "be", "but", "not",
  ]);

  const tokens = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0 && !stopWords.has(t));

  return new Set(tokens);
}

/**
 * Tokenize a location string into significant words.
 * Splits on comma, spaces, and slashes; removes noise.
 */
function tokenizeLocation(location: string): string[] {
  const noise = new Set([
    "area", "greater", "metropolitan", "region", "remote",
    "usa", "united", "states", "uk", "germany", "canada",
  ]);

  return location
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/[\s,]+/)
    .filter((t) => t.length > 2 && !noise.has(t))
    .map((t) => t.trim());
}

/**
 * Compute Jaccard similarity between two strings (tokenized on words).
 */
function jaccardSimilarity(a: string, b: string): number {
  return jaccardFromSets(tokenizeTitle(a), tokenizeTitle(b));
}

/**
 * Compute Jaccard similarity between two pre-tokenized title token sets.
 */
function jaccardFromSets(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 && setB.size === 0) return 1;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }

  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
