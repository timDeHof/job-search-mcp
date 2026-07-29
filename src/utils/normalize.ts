import type { Job } from "../types/job.js";

/**
 * Generate a stable, source-prefixed job ID.
 */
export function makeJobId(source: string, sourceId: string | number): string {
  return `${source}_${sourceId}`;
}

/**
 * Truncate text to a maximum length, appending ellipsis if cut.
 */
export function truncate(text: string, max = 500): string {
  if (!text) return "";
  if (text.length <= max) return text;
  return text.slice(0, max).trimEnd() + "...";
}

/**
 * Parse a salary range from a raw salary string or min/max values.
 */
export function parseSalary(
  min: number | null | undefined,
  max: number | null | undefined,
  raw: string | null | undefined
): { salaryMin: number | null; salaryMax: number | null; salaryRaw: string | null } {
  return {
    salaryMin: min ?? null,
    salaryMax: max ?? null,
    salaryRaw: raw ?? null,
  };
}

/**
 * Normalize a location string (basic cleaning).
 */
export function normalizeLocation(location: string | null | undefined): string | null {
  if (!location) return null;
  return location.trim().replace(/\s+/g, " ");
}

/**
 * Deduplicate jobs by a composite key (source + title + company).
 * Keeps the first occurrence.
 */
export function deduplicateJobs(jobs: Job[]): Job[] {
  const seen = new Set<string>();
  const result: Job[] = [];

  for (const job of jobs) {
    const key = `${job.source}|${job.title.toLowerCase()}|${job.company.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(job);
    }
  }

  return result;
}
