import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";

/**
 * Jobs table — stores normalized job listings from all sources.
 */
export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    company: text("company").notNull(),
    location: text("location"),
    salaryMin: real("salary_min"),
    salaryMax: real("salary_max"),
    salaryRaw: text("salary_raw"),
    description: text("description").notNull().default(""),
    descriptionFull: text("description_full"),
    url: text("url").notNull(),
    publishedAt: text("published_at"),
    source: text("source").notNull(),
    isRemote: integer("is_remote", { mode: "boolean" }).notNull().default(false),
    category: text("category"),
    tags: text("tags").default("[]"), // JSON array stored as string
    raw: text("raw").default("{}"), // JSON blob
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    uniqueIndex("idx_jobs_source_id").on(table.source, table.id),
    index("idx_jobs_title").on(table.title),
    index("idx_jobs_company").on(table.company),
    index("idx_jobs_created_at").on(table.createdAt),
  ]
);

/**
 * Resumes table — stored resumes for analysis and tailoring.
 */
export const resumes = sqliteTable(
  "resumes",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull().default("default"),
    content: text("content").notNull(),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    uniqueIndex("idx_resumes_name").on(table.name),
  ]
);

/**
 * Applications table — user application tracking.
 */
export const applications = sqliteTable(
  "applications",
  {
    id: text("id").primaryKey(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: ["saved", "applied", "interviewing", "offer", "rejected", "archived"],
    })
      .notNull()
      .default("saved"),
    notes: text("notes").default(""),
    appliedAt: text("applied_at"),
    createdAt: text("created_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at")
      .notNull()
      .$defaultFn(() => new Date().toISOString()),
  },
  (table) => [
    index("idx_applications_job_id").on(table.jobId),
    index("idx_applications_status").on(table.status),
  ]
);
