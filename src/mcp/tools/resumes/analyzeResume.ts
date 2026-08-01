import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import {
  ResumeService,
  SCORE_WEIGHTS,
  type ResumeAnalysis,
} from "../../../services/resumeService.js";
import { resolveResumeContent } from "./resolveResumeContent.js";
import { logger } from "../../../utils/logger.js";

const DIMENSION_LABELS: Record<string, string> = {
  yearsOfExp: "Years of Experience",
  domainAlignment: "Domain Alignment",
  seniorLanguage: "Senior-Level Language",
  careerNarrative: "Career Narrative",
  keywordDensity: "ATS Keyword Density",
  formatting: "Formatting",
};

/**
 * Register the analyze_resume tool.
 *
 * Analyzes a resume against a specific saved job and returns a structured
 * gap analysis with scores, missing keywords, and recommendations.
 *
 * Uses the stored resume by default, or accepts inline resume text.
 */
export function registerAnalyzeResumeTool(
  server: McpServer,
  resumeService: ResumeService
): string[] {
  server.registerTool(
    "analyze_resume",
    {
      description:
        "Analyze a resume against a specific saved job. Returns a structured " +
        "gap analysis including match score (0-100), keyword gaps, experience " +
        "alignment, seniority signals, ATS risks, and domain alignment. " +
        "Uses the stored default resume unless resume_text is provided.",
      inputSchema: z.object({
        job_id: z
          .string()
          .describe("Job ID of a saved job to analyze against (e.g. 'adzuna_abc123')"),
        resume_text: z
          .string()
          .optional()
          .describe(
            "Optional inline resume text. If omitted, uses the stored default resume."
          ),
      }),
    },
    async (args: { job_id: string; resume_text?: string }) => {
      try {
        // Resolve resume text
        const resolved = await resolveResumeContent(
          resumeService,
          args.resume_text
        );
        if (!resolved.ok) {
          return {
            content: [{ type: "text" as const, text: resolved.error }],
            isError: true,
          };
        }

        const analysis = await resumeService.analyzeResume(
          resolved.content,
          args.job_id
        );

        logger.info(
          "tools/analyzeResume",
          `Analysis complete: score ${analysis.matchScore}`
        );

        // Format the analysis as a readable report
        return {
          content: [
            {
              type: "text" as const,
              text: formatAnalysisReport(analysis),
            },
          ],
        };
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unknown error";
        return {
          content: [
            {
              type: "text" as const,
              text: `Error analyzing resume: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  return ["analyze_resume"];
}

function formatAnalysisReport(analysis: ResumeAnalysis): string {
  const sections: string[] = [];

  // Overall score with visual indicator
  const scoreEmoji =
    analysis.matchScore >= 80 ? "🟢" : analysis.matchScore >= 60 ? "🟡" : "🔴";
  sections.push(
    `# Resume Analysis`,
    ``,
    `${scoreEmoji} **Overall Match Score: ${analysis.matchScore}/100**`,
    ``,
  );

  // Score breakdown table
  const scoreRows = Object.entries(SCORE_WEIGHTS).map(([key, weight]) => {
    const score = analysis.subScores[key as keyof typeof analysis.subScores];
    const label = DIMENSION_LABELS[key] ?? key;
    return `| ${label} | ${score}/100 | ${Math.round(weight * 100)}% | ${Math.round(score * weight)} |`;
  });
  sections.push(
    `## Score Breakdown`,
    ``,
    `| Dimension | Score | Weight | Weighted |`,
    `|-----------|-------|--------|----------|`,
    ...scoreRows,
    `| **Total** | | **100%** | **${analysis.matchScore}/100** |`,
    ``,
  );

  // Missing keywords
  if (analysis.missingKeywords.length > 0) {
    const required = analysis.missingKeywords.filter(
      (k) => k.importance === "required"
    );
    const preferred = analysis.missingKeywords.filter(
      (k) => k.importance === "preferred"
    );

    sections.push(`## Missing Keywords`);
    if (required.length > 0) {
      sections.push(
        ``,
        `**Required (must-have):**`,
        required.map((k) => `- ${k.keyword}`).join("\n"),
      );
    }
    if (preferred.length > 0) {
      sections.push(
        ``,
        `**Preferred (nice-to-have):**`,
        preferred.map((k) => `- ${k.keyword}`).join("\n"),
      );
    }
    sections.push(``);
  }

  // Experience gap
  sections.push(
    `## Experience Gap`,
    ``,
    `- **JD requires:** ~${analysis.experienceGap.yearsRequired}+ years`,
    `- **Resume shows:** ~${analysis.experienceGap.yearsInResume}+ years`,
    `- **Assessment:** ${analysis.experienceGap.note}`,
    ``,
  );

  // Domain alignment
  sections.push(
    `## Domain Alignment`,
    ``,
    `**Score: ${analysis.domainAlignment.score}/100**`,
    ``,
    analysis.domainAlignment.notes,
    ``,
  );

  // Weak alignment
  if (analysis.weakAlignment.length > 0) {
    sections.push(
      `## Weak Alignment Areas`,
      ``,
      analysis.weakAlignment.map((w) => `- ${w}`).join("\n"),
      ``,
    );
  }

  // Seniority signals
  sections.push(
    `## Seniority Signals`,
    ``,
    `**Detected level:** ${analysis.senioritySignals.level}`,
    ...(analysis.senioritySignals.evidence.length > 0
      ? analysis.senioritySignals.evidence.map((e) => `- ${e}`)
      : ["- No strong seniority signals detected"]),
    ``,
  );

  // ATS risks
  if (analysis.atsRisks.length > 0) {
    sections.push(
      `## ATS Risks`,
      ``,
      analysis.atsRisks.map((r) => `- ⚠️ ${r}`).join("\n"),
      ``,
    );
  }

  // Recommended skills to add
  if (analysis.recommendedSkills.length > 0) {
    sections.push(
      `## Recommended Skills to Add`,
      ``,
      analysis.recommendedSkills.map((s) => `- ${s}`).join("\n"),
      ``,
    );
  }

  sections.push(
    `---`,
    `_Use tailor_resume to generate a version optimized for this job._`,
  );

  return sections.join("\n");
}
