import { z } from "zod/v4";

/**
 * Core domain types for the job-search-mcp system.
 *
 * A `Job` represents a unified job listing regardless of source.
 * Source-specific fields are preserved in the `raw` property.
 */

/** Standardized job record used across all services and tools. */
export interface Job {
  /** Unique identifier (source-prefixed, e.g. "adzuna_abc123") */
  id: string;

  /** Job title */
  title: string;

  /** Employer name */
  company: string;

  /** Location display string */
  location: string | null;

  /** Minimum salary (annual, USD-equivalent where possible) */
  salaryMin: number | null;

  /** Maximum salary (annual, USD-equivalent where possible) */
  salaryMax: number | null;

  /** Salary string as originally returned by the source */
  salaryRaw: string | null;

  /** Truncated description (first ~500 chars) */
  description: string;

  /** Full description (if available) */
  descriptionFull: string | null;

  /** Application/listing URL */
  url: string;

  /** ISO-8601 publication date */
  publishedAt: string | null;

  /** ISO-8601 timestamp of when the job was saved locally */
  createdAt: string;

  /** Source identifier (e.g. "adzuna", "remotive", "indeed") */
  source: string;

  /** Remote-friendly flag */
  isRemote: boolean;

  /** Job category / industry tag */
  category: string | null;

  /** Tags or keywords from the source */
  tags: string[];

  /** Original source payload (for debugging / extension) */
  raw: Record<string, unknown>;
}

/** Tracking state for jobs a user has saved and applied to. */
export const ApplicationStatusSchema = z.enum([
  "saved",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "archived",
]);

export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

/** Persisted application record. */
export interface Application {
  id: string;
  jobId: string;
  status: ApplicationStatus;
  notes: string;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Parameters for searching jobs across sources. */
export interface SearchParams {
  query: string;
  location?: string;
  country?: string;
  remoteOnly?: boolean;
  sources?: string[];
  jobIds?: string[];
  limit?: number;
  page?: number;
  /** When true, ignore the default limit and return every matching row. */
  unbounded?: boolean;
}

/** A stored resume record. */
export interface Resume {
  id: string;
  name: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

/** Result of analyzing a resume against a job description. */
export interface ResumeAnalysis {
  matchScore: number;
  subScores: {
    yearsOfExp: number;
    domainAlignment: number;
    seniorLanguage: number;
    careerNarrative: number;
    keywordDensity: number;
    formatting: number;
  };
  missingKeywords: Array<{ keyword: string; importance: "required" | "preferred" }>;
  matchedKeywords: string[];
  weakAlignment: string[];
  domainAlignment: { score: number; notes: string };
  experienceGap: { yearsRequired: number; yearsInResume: number; note: string };
  atsRisks: string[];
  senioritySignals: { level: string; evidence: string[] };
  recommendedSkills: string[];
}

/** A scored job result after deduplication and ranking. */
export interface ScoredJob extends Job {
  score: number;
  matchReasons: string[];
}
