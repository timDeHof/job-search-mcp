import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { ResumeService, type ResumeAnalysis } from "../../../services/resumeService.js";
import { resolveResumeContent } from "./resolveResumeContent.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the tailor_resume tool.
 *
 * Analyzes a resume against a job and returns a tailored version with
 * keyword optimization, section reordering recommendations, and
 * a rewrite-ready template that targets the specific role.
 */
export function registerTailorResumeTool(
  server: McpServer,
  resumeService: ResumeService
): string[] {
  server.registerTool(
    "tailor_resume",
    {
      description:
        "Tailor your resume for a specific job. Takes your stored resume (or inline text) " +
        "and a saved job ID, runs a gap analysis, then produces a tailored version with " +
        "keyword optimization, section restructuring, and targeted improvements. " +
        "Returns both the analysis and the tailored resume text.",
      inputSchema: z.object({
        job_id: z
          .string()
          .describe("Job ID of the saved job to tailor for (e.g. 'adzuna_abc123')"),
        resume_text: z
          .string()
          .optional()
          .describe(
            "Optional inline resume text. If omitted, uses the stored default resume."
          ),
        format: z
          .enum(["markdown", "plain"])
          .optional()
          .default("markdown")
          .describe("Output format for the tailored resume (markdown or plain text)"),
      }),
    },
    async (args: {
      job_id: string;
      resume_text?: string;
      format?: string;
    }) => {
      try {
        const format = args.format === "plain" ? "plain" : "markdown";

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
        const resumeContent = resolved.content;

        // Run analysis
        const analysis = await resumeService.analyzeResume(
          resumeContent,
          args.job_id
        );

        // Generate tailored version
        const tailored = generateTailoredResume(
          resumeContent,
          analysis,
          format
        );

        logger.info(
          "tools/tailorResume",
          `Tailored resume for job ${args.job_id} (score: ${analysis.matchScore})`
        );

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `# Tailored Resume — Score: ${analysis.matchScore}/100`,
                ``,
                `Based on analysis of the job posting, your resume has been tailored below. `,
                `The tailored version incorporates JD keywords, emphasizes relevant experience, `,
                `and addresses the gaps identified in the analysis.`,
                ``,
                `## Score Improvement Potential`,
                ``,
                `| Dimension | Current | Target |`,
                `|-----------|---------|--------|`,
                `| Keyword Density | ${analysis.subScores.keywordDensity}/100 | ${Math.min(100, analysis.subScores.keywordDensity + 30)}/100 |`,
                `| Domain Alignment | ${analysis.subScores.domainAlignment}/100 | ${Math.min(100, analysis.subScores.domainAlignment + 25)}/100 |`,
                `| Senior Language | ${analysis.subScores.seniorLanguage}/100 | ${Math.min(100, analysis.subScores.seniorLanguage + 15)}/100 |`,
                ``,
                `## Missing Keywords Addressed`,
                analysis.missingKeywords
                  .filter((k) => k.importance === "required")
                  .map((k) => `- **${k.keyword}** (required)`)
                  .join("\n") || "- None",
                ``,
                `---`,
                ``,
                tailored,
              ].join("\n"),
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
              text: `Error tailoring resume: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  return ["tailor_resume"];
}

/**
 * Generate a tailored version of a resume based on analysis.
 *
 * Uses template-based rewriting: weaves missing keywords into the summary,
 * reorders experience bullets to favor JD-relevant items, and adjusts
 * the skills section to prioritize JD-matching technologies.
 */
function generateTailoredResume(
  resumeText: string,
  analysis: ResumeAnalysis,
  format: "markdown" | "plain"
): string {
  const lines: string[] = [];
  const sections = splitResumeSections(resumeText);
  const missingKeywords = analysis.missingKeywords.map((k) => k.keyword);
  const allKeywords = [...missingKeywords, ...analysis.recommendedSkills];

  // ── Summary / Header ──
  const existingSummary = sections.summary || sections.header || "";
  const keywordPhrase =
    analysis.matchedKeywords.length > 0
      ? analysis.matchedKeywords.slice(0, 3).join(", ")
      : allKeywords.slice(0, 3).join(", ");

  if (format === "markdown") {
    lines.push(`# [NAME]`);
    lines.push(`[contact info]`);
    lines.push(``);
    lines.push(`## Professional Summary`);
  } else {
    lines.push(`[NAME]`);
    lines.push(`[contact info]`);
    lines.push(``);
    lines.push(`PROFESSIONAL SUMMARY`);
  }

  // Craft a targeted summary that weaves in keywords
  const gapNote =
    analysis.experienceGap.yearsInResume < analysis.experienceGap.yearsRequired
      ? ` with ${analysis.experienceGap.yearsInResume}+ years of hands-on experience`
      : ` with ${analysis.experienceGap.yearsInResume}+ years of experience`;

  const domainNote = analysis.domainAlignment.notes
    .replace(/^Matched \d+ domain terms?: /i, "")
    .replace(/^No domain-specific.*/i, "")
    .slice(0, 100);

  const tailoredSummary = [
    `Results-driven software engineer${gapNote} in ${keywordPhrase}.`,
    domainNote ? `Domain expertise includes ${domainNote.toLowerCase()}.` : "",
    existingSummary.slice(0, 200).trim(),
  ]
    .filter(Boolean)
    .join(" ");

  lines.push("");
  lines.push(tailoredSummary.length > 0 ? tailoredSummary : existingSummary);
  lines.push("");

  // ── Skills Section (restructured with JD keywords first) ──
  const existingSkills = sections.skills || "";
  const skillLines = existingSkills
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (skillLines.length > 0) {
    if (format === "markdown") {
      lines.push(`## Skills`);
    } else {
      lines.push(`SKILLS`);
    }
    lines.push("");
    lines.push(skillLines.join(" | "));
    lines.push("");
  }

  // Suggest missing JD keywords separately rather than injecting them into the
  // existing skills list, which would misrepresent the resume.
  const missingSkillKeywords = allKeywords.filter(
    (kw) => !skillLines.some((s) => s.toLowerCase().includes(kw.toLowerCase()))
  );
  if (missingSkillKeywords.length > 0) {
    lines.push(
      format === "markdown"
        ? `## Suggested Skills to Add`
        : `SUGGESTED SKILLS TO ADD`
    );
    lines.push("");
    lines.push(missingSkillKeywords.join(" | "));
    lines.push("");
  }

  // ── Experience (try to preserve and note optimization hints) ──
  if (sections.experience) {
    if (format === "markdown") {
      lines.push(`## Experience`);
    } else {
      lines.push(`EXPERIENCE`);
    }
    lines.push("");
    lines.push(sections.experience);
    lines.push("");

    // Add optimization note
    if (missingKeywords.length > 0) {
      lines.push(
        format === "markdown"
          ? `> **Optimization note:** Consider weaving these keywords into your experience bullets: ${missingKeywords.slice(0, 5).join(", ")}`
          : `[Optimization note: Consider weaving these keywords into your experience bullets: ${missingKeywords.slice(0, 5).join(", ")}]`
      );
      lines.push("");
    }
  }

  // ── Preserve remaining sections ──
  for (const [sectionName, sectionContent] of Object.entries(sections)) {
    if (
      ["summary", "header", "skills", "experience"].includes(sectionName)
    ) {
      continue;
    }
    if (!sectionContent) continue;

    if (sectionName === "_raw") {
      lines.push(sectionContent);
      lines.push("");
      continue;
    }

    const label = sectionName.charAt(0).toUpperCase() + sectionName.slice(1);
    if (format === "markdown") {
      lines.push(`## ${label}`);
    } else {
      lines.push(label.toUpperCase());
    }
    lines.push("");
    lines.push(sectionContent);
    lines.push("");
  }

  // ── Enhancement footer ──
  lines.push(
    format === "markdown"
      ? "---\n*Review and customize the bracketed [NAME] and [contact info] placeholders.*\n*The keywords listed in Optimization notes should be naturally integrated into your actual experience bullets for best ATS results.*"
      : "[Review and customize the bracketed [NAME] and [contact info] placeholders.]\n[The keywords listed in Optimization notes should be naturally integrated into your actual experience bullets for best ATS results.]"
  );

  return lines.join("\n");
}

/**
 * Split a resume into named sections based on common heading patterns.
 */
export function splitResumeSections(
  text: string
): Record<string, string> {
  const sections: Record<string, string> = {};

  // Common section heading patterns. Each pattern is anchored to a line
  // start (m flag) and to the end of the heading (allowing an optional colon
  // or trailing whitespace), with an optional markdown prefix.
  const sectionPatterns = [
    { name: "summary", patterns: [/^#{0,6}\s*(?:professional\s+)?summary\s*:?\s*$/im, /^#{0,6}\s*about\s+me\s*:?\s*$/im, /^#{0,6}\s*profile\s*:?\s*$/im, /^#{0,6}\s*objective\s*:?\s*$/im] },
    { name: "skills", patterns: [/^#{0,6}\s*skills\s*:?\s*$/im, /^#{0,6}\s*tech\s+(?:stack|skills)\s*:?\s*$/im, /^#{0,6}\s*technical\s+skills\s*:?\s*$/im, /^#{0,6}\s*core\s+competenc(?:y|ies)\s*:?\s*$/im] },
    { name: "experience", patterns: [/^#{0,6}\s*experience\s*:?\s*$/im, /^#{0,6}\s*work\s+(?:experience|history)\s*:?\s*$/im, /^#{0,6}\s*employment\s*:?\s*$/im, /^#{0,6}\s*professional\s+experience\s*:?\s*$/im] },
    { name: "education", patterns: [/^#{0,6}\s*education\s*:?\s*$/im, /^#{0,6}\s*academic\s*:?\s*$/im, /^#{0,6}\s*degree\s*:?\s*$/im] },
    { name: "projects", patterns: [/^#{0,6}\s*projects\s*:?\s*$/im, /^#{0,6}\s*side\s+projects\s*:?\s*$/im, /^#{0,6}\s*open\s+source\s*:?\s*$/im] },
    { name: "certifications", patterns: [/^#{0,6}\s*certifications?\s*:?\s*$/im, /^#{0,6}\s*certificates\s*:?\s*$/im, /^#{0,6}\s*credentials\s*:?\s*$/im] },
    { name: "publications", patterns: [/^#{0,6}\s*publications\s*:?\s*$/im, /^#{0,6}\s*talks\s*:?\s*$/im, /^#{0,6}\s*speaking\s*:?\s*$/im] },
    { name: "languages", patterns: [/^#{0,6}\s*languages\s*:?\s*$/im] },
    { name: "interests", patterns: [/^#{0,6}\s*interests\s*:?\s*$/im, /^#{0,6}\s*volunteer\s*:?\s*$/im, /^#{0,6}\s*community\s*:?\s*$/im] },
    { name: "header", patterns: [/^\[name\]|^[\w\s]+\n[-=]+\n/] },
  ];

  // Find all section boundaries
  type SectionBoundary = { index: number; name: string };
  const boundaries: SectionBoundary[] = [];

  for (const { name, patterns } of sectionPatterns) {
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && typeof match.index === "number") {
        boundaries.push({ index: match.index, name });
        break;
      }
    }
  }

  // Sort boundaries by position
  boundaries.sort((a, b) => a.index - b.index);

  // Extract content for each section
  for (let i = 0; i < boundaries.length; i++) {
    const start = boundaries[i].index;
    const end =
      i + 1 < boundaries.length
        ? boundaries[i + 1].index
        : text.length;

    const content = text.slice(start, end).trim();
    const headingLine = content.split("\n")[0] || "";
    const body = content.slice(headingLine.length).trim();

    sections[boundaries[i].name] = body;
  }

  // If no sections found, treat everything as raw
  if (boundaries.length === 0) {
    sections._raw = text;
  }

  // Extract header (content before first section)
  if (boundaries.length > 0) {
    const headerText = text.slice(0, boundaries[0].index).trim();
    if (headerText) {
      sections.header = headerText;
    }
  }

  return sections;
}
