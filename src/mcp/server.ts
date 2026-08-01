import { McpServer } from "@modelcontextprotocol/server";
import type { EnvConfig } from "../config/env.js";
import { createSourceRegistry } from "../sources/index.js";
import { JobService } from "../services/jobService.js";
import { ResumeService } from "../services/resumeService.js";
import { DedupeService } from "../services/dedupeService.js";
import { ScoringService } from "../services/scoringService.js";
import { logger } from "../utils/logger.js";

// Tool registration imports (via domain barrel exports)
import { registerJobsTools } from "./tools/jobs/index.js";
import { registerApplicationTools } from "./tools/applications/index.js";
import { registerResumeTools } from "./tools/resumes/index.js";

// Resource registration import
import { registerResources } from "./resources.js";

export interface ServerDependencies {
  config: EnvConfig;
  sourceRegistry: Map<string, import("../sources/types.js").JobSource>;
  jobService: JobService;
  resumeService: ResumeService;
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

    // Register all domain tools
    const toolNames = [
      ...registerJobsTools(server, {
        sourceRegistry: deps.sourceRegistry,
        jobService: deps.jobService,
        dedupeService: deps.dedupeService,
        scoringService: deps.scoringService,
      }),
      ...registerApplicationTools(server, { jobService: deps.jobService }),
      ...registerResumeTools(server, {
        resumeService: deps.resumeService,
        jobService: deps.jobService,
      }),
    ];

    // Register all resources
    const resourceCount = registerResources(server, {
      jobService: deps.jobService,
      sourceRegistry: deps.sourceRegistry,
    });

    logger.info(
      "server",
      `MCP server configured with ${toolNames.length} tools, ${resourceCount} resources`
    );

  return server;
}
