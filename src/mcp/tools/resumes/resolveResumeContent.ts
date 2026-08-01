import { ResumeService } from "../../../services/resumeService.js";

export type ResolvedResume =
  | { ok: true; content: string }
  | { ok: false; error: string };

/**
 * Resolve resume text for tools that accept inline text but fall back to the
 * stored default resume. Returns a discriminated result so callers can render
 * a consistent error when no resume is available.
 */
export async function resolveResumeContent(
  resumeService: ResumeService,
  resumeText?: string,
  resumeName?: string
): Promise<ResolvedResume> {
  const inline = resumeText?.trim();
  if (inline) {
    return { ok: true, content: inline };
  }

  const stored = await resumeService.getResume(resumeName);
  if (!stored) {
    const label = resumeName ? `"${resumeName}"` : "No resume found";
    return {
      ok: false,
      error: `${label}. Either pass resume_text directly or save a resume first using store_resume.`,
    };
  }

  return { ok: true, content: stored.content };
}
