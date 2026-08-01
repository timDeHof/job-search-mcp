import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";
import { logger } from "../utils/logger.js";

let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;
let _sqlite: Database.Database | null = null;

/**
 * Initialize the database connection. Call once at startup.
 */
export function initDatabase(dbPath: string): ReturnType<typeof drizzle<typeof schema>> {
  if (_db) {
    logger.warn("db", "Database already initialized, returning existing instance");
    return _db;
  }

  logger.info("db", `Opening SQLite database at ${dbPath}`);

  _sqlite = new Database(dbPath);
  _sqlite.pragma("journal_mode = WAL");
  _sqlite.pragma("foreign_keys = ON");

  _db = drizzle(_sqlite, { schema });

  // Auto-create tables on first run
  createTables();

  return _db;
}

/**
 * Get the existing database instance. Throws if not initialized.
 */
export function getDatabase(): ReturnType<typeof drizzle<typeof schema>> {
  if (!_db) {
    throw new Error(
      "Database not initialized. Call initDatabase(dbPath) first."
    );
  }
  return _db;
}

/**
 * Close the database connection gracefully.
 */
export function closeDatabase(): void {
  if (_sqlite) {
    _sqlite.close();
    _sqlite = null;
    _db = null;
    logger.info("db", "Database connection closed");
  }
}

function createTables(): void {
  if (!_sqlite) return;

  logger.info("db", "Ensuring database tables exist");

  _sqlite.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT,
      salary_min REAL,
      salary_max REAL,
      salary_raw TEXT,
      description TEXT NOT NULL DEFAULT '',
      description_full TEXT,
      url TEXT NOT NULL,
      published_at TEXT,
      source TEXT NOT NULL,
      is_remote INTEGER NOT NULL DEFAULT 0,
      category TEXT,
      tags TEXT DEFAULT '[]',
      raw TEXT DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_source_id ON jobs(source, id);
    CREATE INDEX IF NOT EXISTS idx_jobs_title ON jobs(title);
    CREATE INDEX IF NOT EXISTS idx_jobs_company ON jobs(company);
    CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at);

    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'saved'
        CHECK(status IN ('saved','applied','interviewing','offer','rejected','archived')),
      notes TEXT DEFAULT '',
      applied_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_applications_job_id ON applications(job_id);
    CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);

    CREATE TABLE IF NOT EXISTS resumes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT 'default' UNIQUE,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Enforce unique resume names. The UNIQUE column constraint above handles
  // new tables; this index covers databases created before that constraint.
  // IF NOT EXISTS only creates a missing index — it does not rebuild one that
  // already exists, so duplicate rows (if any) surface here and are logged
  // rather than crashing startup.
  try {
    _sqlite.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_resumes_name ON resumes(name);
    `);
  } catch (err) {
    logger.warn(
      "db",
      `Could not create unique index idx_resumes_name: ${(err as Error).message}`
    );
  }
}
