import type { Job, SearchParams } from "../types/job.js";

/**
 * Result from a job source search.
 */
export interface SourceResult {
  jobs: Job[];
  total: number;
  source: string;
  error?: string;
}

/**
 * Every job provider implements this interface.
 * Add a new source by creating a module that implements this
 * and registering it in sources/index.ts.
 */
export interface JobSource {
  /** Unique identifier for this source (e.g. "adzuna", "remotive") */
  readonly name: string;

  /** Human-readable label */
  readonly label: string;

  /** Whether this source requires API credentials */
  readonly requiresAuth: boolean;

  /** Whether this source is currently configured/available */
  readonly available: boolean;

  /**
   * Search for jobs from this source.
   * Returns a SourceResult with normalized Job objects.
   */
  search(params: SearchParams): Promise<SourceResult>;

  /**
   * Optional: get full details for a specific job.
   * Returns null if the source doesn't support detail lookups.
   */
  getDetails?(jobId: string): Promise<Job | null>;
}
