import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { loadConfig } from "./config/env.js";
import { createSourceRegistry } from "./sources/index.js";
import { JobService } from "./services/jobService.js";
import { ResumeService } from "./services/resumeService.js";
import { DedupeService } from "./services/dedupeService.js";
import { ScoringService } from "./services/scoringService.js";
import { createMcpServer } from "./mcp/server.js";
import { initDatabase, closeDatabase } from "./db/client.js";
import { logger, setLogLevel } from "./utils/logger.js";

let _server: McpServer | null = null;

function main(): void {
  // ── 1. Load and validate configuration ──
  const config = loadConfig();

  // ── 2. Configure logging ──
  setLogLevel(config.LOG_LEVEL);
  logger.info("main", "Job Search MCP Server starting");

  // ── 3. Initialize database ──
  try {
    initDatabase(config.DATABASE_PATH);
    logger.info("main", "Database initialized");
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Unknown error";
    logger.error("main", `Failed to initialize database: ${message}`);
    process.exit(1);
  }

  // ── 4. Initialize services ──
  const jobService = new JobService();
  const resumeService = new ResumeService(jobService);
  const dedupeService = new DedupeService(config.DEDUPE_STRATEGY);
  const scoringService = new ScoringService();

  // ── 5. Initialize job sources ──
  const sourceRegistry = createSourceRegistry(config);
  const availableSources = Array.from(sourceRegistry.values())
    .filter((s) => s.available)
    .map((s) => s.name);

  logger.info("main", `Available sources: ${availableSources.join(", ") || "none"}`);

  if (availableSources.length === 0) {
    logger.warn(
      "main",
      "No job sources are available. Check your .env file for API credentials."
    );
  }

  // ── 6. Register shutdown handler ──
  process.on("SIGINT", () => {
    logger.info("main", "Shutting down...");
    closeDatabase();
    process.exit(0);
  });

  process.on("SIGTERM", () => {
    logger.info("main", "Shutting down...");
    closeDatabase();
    process.exit(0);
  });

  // ── 7. Create MCP server and start on stdio ──
  _server = createMcpServer({
    config,
    sourceRegistry,
    jobService,
    resumeService,
    dedupeService,
    scoringService,
  });

  logger.info("main", "Job Search MCP Server running on stdio");

  // serveStdio expects a factory function; our server is already fully initialized
  void serveStdio(() => _server!);
}

main();
