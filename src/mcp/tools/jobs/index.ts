import type { McpServer } from "@modelcontextprotocol/server";
import type { JobSource } from "../../../sources/types.js";
import type { JobService } from "../../../services/jobService.js";
import type { DedupeService } from "../../../services/dedupeService.js";
import type { ScoringService } from "../../../services/scoringService.js";
import { registerSearchJobsTool } from "./searchJobs.js";
import { registerGetJobDetailsTool } from "./getJobDetails.js";
import { registerSaveJobTool } from "./saveJob.js";
import { registerListSavedJobsTool } from "./listSavedJobs.js";

export interface JobsToolDependencies {
  sourceRegistry: Map<string, JobSource>;
  jobService: JobService;
  dedupeService: DedupeService;
  scoringService: ScoringService;
}

/**
 * Register all job listing tools (search, details, save, list).
 */
export function registerJobsTools(
  server: McpServer,
  deps: JobsToolDependencies
): string[] {
  const names: string[] = [];
  names.push(...registerSearchJobsTool(server, deps.sourceRegistry, deps.dedupeService, deps.scoringService));
  names.push(...registerGetJobDetailsTool(server, deps.sourceRegistry));
  names.push(...registerSaveJobTool(server, deps.jobService));
  names.push(...registerListSavedJobsTool(server, deps.jobService));
  return names;
}
