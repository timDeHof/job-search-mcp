import { z } from "zod/v4";
import * as dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config();

const envSchema = z.object({
  // Adzuna API
  ADZUNA_APP_ID: z.string().min(1, "ADZUNA_APP_ID is required"),
  ADZUNA_APP_KEY: z.string().min(1, "ADZUNA_APP_KEY is required"),

  // Defaults
  DEFAULT_COUNTRY: z.string().default("us"),

  // Deduplication
  // exact: title + company, fuzzy: title similarity + normalized company + location
  DEDUPE_STRATEGY: z.enum(["exact", "fuzzy", "none"]).default("exact"),

  // Database
  DATABASE_PATH: z.string().default("./data/jobs.sqlite"),

  // Logging
  LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error"])
    .default("info"),
});

export type EnvConfig = z.infer<typeof envSchema>;

/**
 * Parse and validate environment variables at startup.
 * Exits with a clear error message if required vars are missing.
 */
export function loadConfig(): EnvConfig & { DATABASE_PATH: string } {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const missing = result.error.issues
      .map((i) => i.path.join("."))
      .join(", ");
    console.error(`[job-search-mcp] Configuration error: ${missing}`);
    console.error(
      "[job-search-mcp] Please check your .env file or environment variables."
    );
    process.exit(1);
  }

  // Resolve relative database path to absolute
  const dbPath = result.data.DATABASE_PATH;
  const resolvedDbPath = path.isAbsolute(dbPath)
    ? dbPath
    : path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../..",
        dbPath
      );

  return {
    ...result.data,
    DATABASE_PATH: resolvedDbPath,
  };
}
