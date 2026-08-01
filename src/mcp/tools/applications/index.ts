import type { McpServer } from "@modelcontextprotocol/server";
import type { JobService } from "../../../services/jobService.js";
import { registerUpdateApplicationStatusTool } from "./updateApplicationStatus.js";

export interface ApplicationToolDependencies {
  jobService: JobService;
}

/**
 * Register all application tracking tools.
 */
export function registerApplicationTools(
  server: McpServer,
  deps: ApplicationToolDependencies
): string[] {
  return registerUpdateApplicationStatusTool(server, deps.jobService);
}
