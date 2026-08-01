import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { ResumeService } from "../../../services/resumeService.js";
import { logger } from "../../../utils/logger.js";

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
): void {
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
        let resumeContent = args.resume_text?.trim();

        if (!resumeContent) {
          const stored = await resumeService.getResume();
          if (!stored) {
            return {
              content: [
                {
                  type: "text" as const,
                  text:
                    "No resume found. Either pass resume_text directly or save a resume " +
                    "first using store_resume.",
                },
              ],
              isError: true,
            };
          }
          resumeContent = stored.content;
        }

        const analysis = await resumeService.analyzeResume(
          resumeContent,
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
}

function formatAnalysisReport(analysis: {
  matchScore: number;
  subScores: {
    yearsOfExp: number;
    domainAlignment: number;
    seniorLanguage: number;
    careerNarrative: number;
    keywordDensity: number;
    formatting: number;
  };
  missingKeywords: Array<{ keyword: string; importance: string }>;
  weakAlignment: string[];
  domainAlignment: { score: number; notes: string };
  experienceGap: { yearsRequired: number; yearsInRole: number; note: string };
  atsRisks: string[];
  senioritySignals: { level: string; evidence: string[] };
  recommendedSkills: string[];
}): string {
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
  sections.push(
    `## Score Breakdown`,
    ``,
    `| Dimension | Score | Weight | Weighted |`,
    `|-----------|-------|--------|----------|`,
    `| Years of Experience | ${analysis.subScores.yearsOfExp}/100 | 20% | ${Math.round(analysis.subScores.yearsOfExp * 0.2)} |`,
    `| Domain Alignment | ${analysis.subScores.domainAlignment}/100 | 20% | ${Math.round(analysis.subScores.domainAlignment * 0.2)} |`,
    `| Senior-Level Language | ${analysis.subScores.seniorLanguage}/100 | 15% | ${Math.round(analysis.subScores.seniorLanguage * 0.15)} |`,
    `| Career Narrative | ${analysis.subScores.careerNarrative}/100 | 15% | ${Math.round(analysis.subScores.careerNarrative * 0.15)} |`,
    `| ATS Keyword Density | ${analysis.subScores.keywordDensity}/100 | 15% | ${Math.round(analysis.subScores.keywordDensity * 0.15)} |`,
    `| Formatting | ${analysis.subScores.formatting}/100 | 15% | ${Math.round(analysis.subScores.formatting * 0.15)} |`,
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
    `- **Resume shows:** ~${analysis.experienceGap.yearsInRole}+ years`,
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
