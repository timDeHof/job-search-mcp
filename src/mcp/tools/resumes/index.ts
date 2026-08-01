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
): string[] {
  const names: string[] = [];
  names.push(...registerStoreResumeTool(server, deps.resumeService));
  names.push(...registerGetResumeTool(server, deps.resumeService));
  names.push(...registerAnalyzeResumeTool(server, deps.resumeService));
  names.push(...registerTailorResumeTool(server, deps.resumeService));
  names.push(...registerGenerateCoverLetterTool(server, deps.resumeService, deps.jobService));
  return names;
}
