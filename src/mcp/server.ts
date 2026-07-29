import { McpServer } from "@modelcontextprotocol/server";
import type { EnvConfig } from "../config/env.js";
import { createSourceRegistry } from "../sources/index.js";
import { JobService } from "../services/jobService.js";
import { DedupeService } from "../services/dedupeService.js";
import { ScoringService } from "../services/scoringService.js";
import { logger } from "../utils/logger.js";

// Tool registration imports
import { registerSearchJobsTool } from "./tools/searchJobs.js";
import { registerGetJobDetailsTool } from "./tools/getJobDetails.js";
import { registerSaveJobTool } from "./tools/saveJob.js";
import { registerListSavedJobsTool } from "./tools/listSavedJobs.js";
import { registerUpdateApplicationStatusTool } from "./tools/updateApplicationStatus.js";

export interface ServerDependencies {
  config: EnvConfig;
  sourceRegistry: Map<string, import("../sources/types.js").JobSource>;
  jobService: JobService;
  dedupeService: DedupeService;
  scoringService: ScoringService;
}

/**
 * Create and configure the MCP server with all tool registrations.
 */
export function createMcpServer(
  deps: ServerDependencies
): McpServer {
  const server = new McpServer({
    name: "job-search-server",
    version: "1.0.0",
  });

  // Register all tools
  registerSearchJobsTool(server, deps.sourceRegistry);
  registerGetJobDetailsTool(server, deps.sourceRegistry);
  registerSaveJobTool(server, deps.jobService);
  registerListSavedJobsTool(server, deps.jobService);
  registerUpdateApplicationStatusTool(server, deps.jobService);

  logger.info(
    "server",
    "MCP server configured with tools: search_jobs, get_job_details, save_job, list_saved_jobs, update_application_status"
  );

  return server;
}
