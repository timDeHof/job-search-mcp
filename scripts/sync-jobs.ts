#!/usr/bin/env tsx

/**
 * sync-jobs.ts — CLI script to search for jobs and save them to the local database.
 *
 * Usage:
 *   pnpm sync --query "software engineer" --location "New York" --limit 25
 *
 * Environment: requires .env with ADZUNA_APP_ID and ADZUNA_APP_KEY
 */

import { loadConfig } from "../src/config/env.js";
import { createSourceRegistry } from "../src/sources/index.js";
import { JobService } from "../src/services/jobService.js";
import { DedupeService } from "../src/services/dedupeService.js";
import { ScoringService } from "../src/services/scoringService.js";
import { initDatabase, closeDatabase } from "../src/db/client.js";
import { logger, setLogLevel } from "../src/utils/logger.js";

interface CliArgs {
  query: string;
  location?: string;
  country?: string;
  remoteOnly: boolean;
  sources?: string[];
  limit: number;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { query: "", limit: 10, remoteOnly: false };

  for (let i = 2; i < argv.length; i++) {
    switch (argv[i]) {
      case "--query":
      case "-q":
        args.query = argv[++i] ?? "";
        break;
      case "--location":
      case "-l":
        args.location = argv[++i];
        break;
      case "--country":
      case "-c":
        args.country = argv[++i];
        break;
      case "--remote":
      case "-r":
        args.remoteOnly = true;
        break;
      case "--sources":
        args.sources = (argv[++i] ?? "").split(",").map((s) => s.trim());
        break;
      case "--limit":
      case "-n":
        args.limit = parseInt(argv[++i] ?? "10", 10);
        break;
      case "--help":
      case "-h":
        console.log(`
Usage: pnpm sync --query <search> [options]

Options:
  --query, -q <text>       Job search query (required)
  --location, -l <place>   Location filter
  --country, -c <code>     Country code (default: us)
  --remote, -r             Remote-only positions
  --sources <list>         Comma-separated source names
  --limit, -n <number>     Results per source (default: 10)
  --help, -h               Show this help
`);
        process.exit(0);
    }
  }

  if (!args.query) {
    console.error("Error: --query is required");
    process.exit(1);
  }

  return args;
}

async function main(): Promise<void> {
  const cli = parseArgs(process.argv);
  const config = loadConfig();

  setLogLevel("info");
  initDatabase(config.DATABASE_PATH);

  const sourceRegistry = createSourceRegistry(config);
  const jobService = new JobService();
  const dedupe = new DedupeService(config.DEDUPE_STRATEGY);
  const scorer = new ScoringService();

  const sources = cli.sources
    ? cli.sources
        .map((name) => sourceRegistry.get(name))
        .filter(Boolean)
    : Array.from(sourceRegistry.values()).filter((s) => s.available);

  if (sources.length === 0) {
    logger.error("sync", "No available job sources found");
    process.exit(1);
  }

  logger.info("sync", `Searching "${cli.query}" across ${sources.length} sources`);

  const results = await Promise.all(
    sources.map((s) =>
      s!.search({
        query: cli.query,
        location: cli.location,
        country: cli.country,
        remoteOnly: cli.remoteOnly,
        limit: cli.limit,
      })
    )
  );

  const allJobs = results.flatMap((r) => r.jobs);
  const uniqueJobs = dedupe.deduplicate(allJobs);
  const scored = scorer.score(uniqueJobs, { query: cli.query, location: cli.location });

  logger.info("sync", `Saving ${scored.length} jobs to database...`);
  const saved = await jobService.saveJobs(scored);

  logger.info("sync", `Done. Saved ${saved} jobs.`);

  closeDatabase();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
