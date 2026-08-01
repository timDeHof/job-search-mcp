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
  resumeText?: string
): Promise<ResolvedResume> {
  const inline = resumeText?.trim();
  if (inline) {
    return { ok: true, content: inline };
  }

  const stored = await resumeService.getResume();
  if (!stored) {
    return {
      ok: false,
      error:
        "No resume found. Either pass resume_text directly or save a resume " +
        "first using store_resume.",
    };
  }

  return { ok: true, content: stored.content };
}
