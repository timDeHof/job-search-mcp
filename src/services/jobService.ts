import { eq, like, desc, and, or, sql, inArray } from "drizzle-orm";
import { getDatabase } from "../db/client.js";
import { jobs, applications } from "../db/schema.js";
import type { Job, SearchParams, Application, ApplicationStatus } from "../types/job.js";
import { logger } from "../utils/logger.js";

/** Default row limit for searchLocal when the caller does not specify one. */
const DEFAULT_LIMIT = 100;

/** Max IDs per inArray query, kept below SQLite's variable limit (999). */
const BATCH_SIZE = 500;

/**
 * JobService handles persistence and retrieval of jobs and applications
 * from the local SQLite database.
 */
export class JobService {
  /**
   * Save a job to the database (upsert by id).
   */
  async saveJob(job: Job): Promise<Job> {
    const db = getDatabase();

    const data = {
      id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      salaryRaw: job.salaryRaw,
      description: job.description,
      descriptionFull: job.descriptionFull,
      url: job.url,
      publishedAt: job.publishedAt,
      source: job.source,
      isRemote: job.isRemote,
      category: job.category,
      tags: JSON.stringify(job.tags),
      raw: JSON.stringify(job.raw),
      updatedAt: new Date().toISOString(),
    };

    // Upsert: insert or update on conflict. jobs.id is a globally unique
    // primary key, so it is the sole conflict target.
    await db
      .insert(jobs)
      .values(data)
      .onConflictDoUpdate({
        target: jobs.id,
        set: {
          title: data.title,
          company: data.company,
          location: data.location,
          salaryMin: data.salaryMin,
          salaryMax: data.salaryMax,
          salaryRaw: data.salaryRaw,
          description: data.description,
          descriptionFull: data.descriptionFull,
          url: data.url,
          publishedAt: data.publishedAt,
          isRemote: data.isRemote,
          category: data.category,
          tags: data.tags,
          raw: data.raw,
          updatedAt: data.updatedAt,
        },
      });

    logger.debug("jobService", `Saved job ${job.id}`);
    return job;
  }

  /**
   * Batch save multiple jobs.
   */
  async saveJobs(jobList: Job[]): Promise<number> {
    let count = 0;
    for (const job of jobList) {
      await this.saveJob(job);
      count++;
    }
    return count;
  }

  /**
   * Get a job by ID.
   */
  async getJob(id: string): Promise<Job | null> {
    const db = getDatabase();
    const result = await db.select().from(jobs).where(eq(jobs.id, id)).limit(1);
    return result.length > 0 ? mapRowToJob(result[0]) : null;
  }

  /**
   * Get multiple jobs by ID.
   *
   * ID arrays are split into fixed-size chunks below SQLite's variable
   * limit (999) so very large batches never exceed it.
   */
  async getJobsByIds(ids: string[]): Promise<Job[]> {
    if (ids.length === 0) return [];
    const db = getDatabase();
    const rows = [];
    for (const chunk of chunkArray(ids, BATCH_SIZE)) {
      rows.push(...(await db.select().from(jobs).where(inArray(jobs.id, chunk))));
    }
    return rows.map(mapRowToJob);
  }

  /**
   * Search saved jobs in the local database.
   */
  async searchLocal(params: SearchParams): Promise<{ jobs: Job[]; total: number }> {
    const db = getDatabase();
    const limit = params.unbounded ? undefined : params.limit ?? DEFAULT_LIMIT;
    const page = Math.max(1, Math.floor(params.page ?? 1));

    const conditions = [];

    if (params.query) {
      const q = `%${params.query}%`;
      conditions.push(
        or(like(jobs.title, q), like(jobs.company, q), like(jobs.description, q))
      );
    }

    if (params.location) {
      conditions.push(like(jobs.location, `%${params.location}%`));
    }

    if (params.remoteOnly) {
      conditions.push(eq(jobs.isRemote, true));
    }

    if (params.sources && params.sources.length > 0) {
      conditions.push(
        or(...params.sources.map((s) => eq(jobs.source, s)))
      );
    }

    if (params.jobIds && params.jobIds.length > 0) {
      conditions.push(inArray(jobs.id, params.jobIds));
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const baseQuery = db
      .select()
      .from(jobs)
      .where(where)
      .orderBy(desc(jobs.createdAt));

    const [rows, countResult] = await Promise.all([
      limit !== undefined
        ? baseQuery.limit(limit).offset((page - 1) * limit)
        : baseQuery,
      db
        .select({ count: sql<number>`count(*)` })
        .from(jobs)
        .where(where),
    ]);

    return {
      jobs: rows.map(mapRowToJob),
      total: Number(countResult[0]?.count ?? 0),
    };
  }

  /**
   * Delete a job from the database.
   */
  async deleteJob(id: string): Promise<boolean> {
    const db = getDatabase();
    const result = await db.delete(jobs).where(eq(jobs.id, id));
    return (result.changes ?? 0) > 0;
  }

  /**
   * Aggregate statistics about saved jobs via SQL (no full-table materialization).
   */
  async getStats(): Promise<{
    totalJobs: number;
    bySource: Record<string, number>;
    remoteCount: number;
    jobsWithSalary: number;
  }> {
    const db = getDatabase();

    const [totalRow, sourceRows, remoteRow, salaryRow] = await Promise.all([
      db.select({ count: sql<number>`count(*)` }).from(jobs),
      db
        .select({ source: jobs.source, count: sql<number>`count(*)` })
        .from(jobs)
        .groupBy(jobs.source),
      db
        .select({ count: sql<number>`count(*)` })
        .from(jobs)
        .where(eq(jobs.isRemote, true)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(jobs)
        .where(
          sql`${jobs.salaryMin} IS NOT NULL OR ${jobs.salaryMax} IS NOT NULL`
        ),
    ]);

    const bySource: Record<string, number> = {};
    for (const row of sourceRows) {
      bySource[row.source] = Number(row.count ?? 0);
    }

    return {
      totalJobs: Number(totalRow[0]?.count ?? 0),
      bySource,
      remoteCount: Number(remoteRow[0]?.count ?? 0),
      jobsWithSalary: Number(salaryRow[0]?.count ?? 0),
    };
  }

  // ── Application tracking ──

  /**
   * Create or update an application record.
   */
  async saveApplication(app: {
    jobId: string;
    status: ApplicationStatus;
    notes?: string;
  }): Promise<Application> {
    const db = getDatabase();
    const now = new Date().toISOString();
    const id = `app_${app.jobId}`;

    const existing = await db
      .select()
      .from(applications)
      .where(eq(applications.id, id))
      .limit(1);

    if (existing.length > 0) {
      // Update
      await db
        .update(applications)
        .set({
          status: app.status,
          notes: app.notes ?? existing[0].notes,
          appliedAt:
            app.status === "applied" && !existing[0].appliedAt
              ? now
              : existing[0].appliedAt,
          updatedAt: now,
        })
        .where(eq(applications.id, id));

      logger.debug("jobService", `Updated application ${id} → ${app.status}`);
    } else {
      // Insert
      await db.insert(applications).values({
        id,
        jobId: app.jobId,
        status: app.status,
        notes: app.notes ?? "",
        appliedAt: app.status === "applied" ? now : null,
        createdAt: now,
        updatedAt: now,
      });

      logger.debug("jobService", `Created application ${id} → ${app.status}`);
    }

    const result = await db
      .select()
      .from(applications)
      .where(eq(applications.id, id))
      .limit(1);

    return mapRowToApplication(result[0]);
  }

  /**
   * Get all applications, optionally filtered by status.
   */
  async listApplications(status?: ApplicationStatus): Promise<Application[]> {
    const db = getDatabase();
    const conditions = status ? [eq(applications.status, status)] : [];

    const rows = await db
      .select()
      .from(applications)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(applications.updatedAt));

    return rows.map(mapRowToApplication);
  }

  /**
   * Get a specific application by job ID.
   */
  async getApplication(jobId: string): Promise<Application | null> {
    const db = getDatabase();
    const id = `app_${jobId}`;
    const result = await db
      .select()
      .from(applications)
      .where(eq(applications.id, id))
      .limit(1);
    return result.length > 0 ? mapRowToApplication(result[0]) : null;
  }

  /**
   * Get applications for multiple job IDs.
   *
   * ID arrays are split into fixed-size chunks below SQLite's variable
   * limit (999) so very large batches never exceed it.
   */
  async getApplicationsByJobIds(jobIds: string[]): Promise<Application[]> {
    if (jobIds.length === 0) return [];
    const db = getDatabase();
    const rows = [];
    for (const chunk of chunkArray(jobIds, BATCH_SIZE)) {
      rows.push(...(await db.select().from(applications).where(inArray(applications.jobId, chunk))));
    }
    return rows.map(mapRowToApplication);
  }
}

// ── Row mappers ──

function mapRowToJob(row: typeof jobs.$inferSelect): Job {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    location: row.location,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    salaryRaw: row.salaryRaw,
    description: row.description,
    descriptionFull: row.descriptionFull,
    url: row.url,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    source: row.source,
    isRemote: row.isRemote,
    category: row.category,
    tags: parseJsonArray(row.tags),
    raw: parseJsonRecord(row.raw),
  };
}

function mapRowToApplication(
  row: typeof applications.$inferSelect
): Application {
  return {
    id: row.id,
    jobId: row.jobId,
    status: row.status as ApplicationStatus,
    notes: row.notes ?? "",
    appliedAt: row.appliedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function parseJsonArray(val: string | null): string[] {
  if (!val) return [];
  try {
    return JSON.parse(val);
  } catch {
    return [];
  }
}

function parseJsonRecord(val: string | null): Record<string, unknown> {
  if (!val) return {};
  try {
    return JSON.parse(val);
  } catch {
    return {};
  }
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}
