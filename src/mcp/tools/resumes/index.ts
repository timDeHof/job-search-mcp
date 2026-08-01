import type { McpServer } from "@modelcontextprotocol/server";
import type { ResumeService } from "../../../services/resumeService.js";
import type { JobService } from "../../../services/jobService.js";
import { registerStoreResumeTool } from "./storeResume.js";
import { registerGetResumeTool } from "./getResume.js";
import { registerAnalyzeResumeTool } from "./analyzeResume.js";
import { registerTailorResumeTool } from "./tailorResume.js";
import { registerGenerateCoverLetterTool } from "./generateCoverLetter.js";

export interface ResumeToolDependencies {
  resumeService: ResumeService;
  jobService: JobService;
}

/**
 * Register all resume analysis and tailoring tools.
 */
export function registerResumeTools(
  server: McpServer,
  deps: ResumeToolDependencies
): void {
  registerStoreResumeTool(server, deps.resumeService);
  registerGetResumeTool(server, deps.resumeService);
  registerAnalyzeResumeTool(server, deps.resumeService);
  registerTailorResumeTool(server, deps.resumeService);
  registerGenerateCoverLetterTool(server, deps.resumeService, deps.jobService);
}
