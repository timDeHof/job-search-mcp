import type { McpServer } from "@modelcontextprotocol/server";
import type { JobSource } from "../../../sources/types.js";
import type { JobService } from "../../../services/jobService.js";
import type { DedupeService } from "../../../services/dedupeService.js";
import { registerSearchJobsTool } from "./searchJobs.js";
import { registerGetJobDetailsTool } from "./getJobDetails.js";
import { registerSaveJobTool } from "./saveJob.js";
import { registerListSavedJobsTool } from "./listSavedJobs.js";

export interface JobsToolDependencies {
  sourceRegistry: Map<string, JobSource>;
  jobService: JobService;
  dedupeService: DedupeService;
}

/**
 * Register all job listing tools (search, details, save, list).
 */
export function registerJobsTools(
  server: McpServer,
  deps: JobsToolDependencies
): void {
  registerSearchJobsTool(server, deps.sourceRegistry, deps.dedupeService);
  registerGetJobDetailsTool(server, deps.sourceRegistry);
  registerSaveJobTool(server, deps.jobService);
  registerListSavedJobsTool(server, deps.jobService);
}
