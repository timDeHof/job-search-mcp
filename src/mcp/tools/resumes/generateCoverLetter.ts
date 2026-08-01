import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod/v4";
import { ResumeService, type ResumeAnalysis } from "../../../services/resumeService.js";
import { JobService } from "../../../services/jobService.js";
import { resolveResumeContent } from "./resolveResumeContent.js";
import { splitResumeSections } from "./tailorResume.js";
import { logger } from "../../../utils/logger.js";

/**
 * Register the generate_cover_letter tool.
 *
 * Generates a tailored cover letter for a specific job + resume pair.
 * Uses gap analysis to highlight the candidate's strongest alignment points.
 */
export function registerGenerateCoverLetterTool(
  server: McpServer,
  resumeService: ResumeService,
  jobService: JobService
): string[] {
  server.registerTool(
    "generate_cover_letter",
    {
      description:
        "Generate a tailored cover letter for a specific saved job. " +
        "Uses your stored resume (or inline text) and the job details to " +
        "produce a targeted cover letter highlighting your strongest alignment points.",
      inputSchema: z.object({
        job_id: z
          .string()
          .describe("Job ID of the saved job to write a cover letter for"),
        resume_text: z
          .string()
          .optional()
          .describe(
            "Optional inline resume text. If omitted, uses the stored default resume."
          ),
        tone: z
          .enum(["professional", "enthusiastic", "concise"])
          .optional()
          .default("professional")
          .describe("Tone of the cover letter"),
        format: z
          .enum(["markdown", "plain"])
          .optional()
          .default("markdown")
          .describe("Output format"),
      }),
    },
    async (args: {
      job_id: string;
      resume_text?: string;
      tone?: string;
      format?: string;
    }) => {
      try {
        const tone = args.tone ?? "professional";
        const format = args.format === "plain" ? "plain" : "markdown";

        // Get job details
        const job = await jobService.getJob(args.job_id);
        if (!job) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Job "${args.job_id}" not found. Use search_jobs or list_saved_jobs to find a valid job ID.`,
              },
            ],
            isError: true,
          };
        }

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

        // Run analysis for alignment points
        const analysis = await resumeService.analyzeResume(
          resumeContent,
          args.job_id
        );

        // Extract the best matching points from the resume
        const alignmentPoints = extractAlignmentPoints(
          resumeContent,
          analysis
        );

        // Generate the cover letter
        const coverLetter = generateCoverLetterText(
          job.title,
          job.company,
          alignmentPoints,
          tone,
          format
        );

        logger.info(
          "tools/generateCoverLetter",
          `Generated cover letter for ${job.title} @ ${job.company}`
        );

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `# Cover Letter: ${job.title} @ ${job.company}`,
                ``,
                `**Tone:** ${tone}`,
                `**Alignment score (from analysis):** ${analysis.matchScore}/100`,
                ``,
                `---`,
                ``,
                coverLetter,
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
              text: `Error generating cover letter: ${message}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  return ["generate_cover_letter"];
}

/**
 * Extract strongest alignment points from the resume analysis.
 */
function extractAlignmentPoints(
  resumeText: string,
  analysis: ResumeAnalysis
): {
  yearsExperience: number;
  seniorityLevel: string;
  topSkills: string[];
  domainMatch: string;
  domainScore: number;
} {
  // Gather top skills from the resume's skills section
  const skillsSection = splitResumeSections(resumeText).skills;

  const topSkills: string[] = [];
  if (skillsSection) {
    const raw = skillsSection;
    // Extract individual skills (comma, pipe, or bullet separated)
    const items = raw
      .split(/[,|•·\n]+/)
      .map((s) => s.trim())
      .filter(
        (s) =>
          s.length > 1 &&
          s.length < 50 &&
          !/^and$/i.test(s) &&
          !/^skills$/i.test(s)
      );
    topSkills.push(...items.slice(0, 6));
  }

  return {
    yearsExperience: analysis.experienceGap.yearsInResume,
    seniorityLevel: analysis.senioritySignals.level,
    topSkills,
    domainMatch: analysis.domainAlignment.notes || "",
    domainScore: analysis.domainAlignment.score,
  };
}

function formatDomainMatch(notes: string): string {
  return notes
    .replace(/^Matched \d+ domain terms?: /i, "")
    .replace(/\.{3}$/, "")
    .trim();
}

/**
 * Generate a cover letter using template-based composition.
 */
function generateCoverLetterText(
  jobTitle: string,
  company: string,
  alignment: {
    yearsExperience: number;
    seniorityLevel: string;
    topSkills: string[];
    domainMatch: string;
    domainScore: number;
  },
  tone: string,
  format: "markdown" | "plain"
): string {
  const lines: string[] = [];
  const topSkillsFallback = "modern software development practices";
  const skillsPhrase =
    alignment.topSkills.slice(0, 3).join(", ") || topSkillsFallback;
  const skillsPhraseFour =
    alignment.topSkills.slice(0, 4).join(", ") || topSkillsFallback;

  // Date
  const today = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  if (format === "markdown") {
    lines.push(today);
    lines.push(``);
    lines.push(`Hiring Manager`);
    lines.push(`${company}`);
    lines.push(``);
    lines.push(`**Re: ${jobTitle}**`);
    lines.push(``);
  } else {
    lines.push(today);
    lines.push(``);
    lines.push(`Hiring Manager`);
    lines.push(`${company}`);
    lines.push(``);
    lines.push(`Re: ${jobTitle}`);
    lines.push(``);
  }

  // Opening paragraph
  const openingTemplates: Record<string, string> = {
    professional: `I am writing to express my strong interest in the ${jobTitle} position at ${company}. With ${alignment.yearsExperience}+ years of experience as a ${alignment.seniorityLevel}-level engineer and expertise in ${skillsPhrase}, I am confident that my skills and experience align well with the requirements of this role.`,
    enthusiastic: `I was thrilled to come across the ${jobTitle} opportunity at ${company}. As a passionate engineer with ${alignment.yearsExperience}+ years of hands-on experience and a deep expertise in ${skillsPhrase}, I believe I would be a great fit for your team and am excited about the chance to contribute to ${company}'s success.`,
    concise: `I am applying for the ${jobTitle} position at ${company}. With ${alignment.yearsExperience}+ years of ${alignment.seniorityLevel}-level engineering experience and proficiency in ${skillsPhrase}, I am well-prepared to excel in this role and contribute immediately.`,
  };

  lines.push(openingTemplates[tone] || openingTemplates.professional);
  lines.push(``);

  // Body paragraph 1 — domain alignment
  if (alignment.domainScore > 0 && alignment.domainMatch) {
    const domainClause = formatDomainMatch(alignment.domainMatch);
    lines.push(
      `My background aligns well with the domain expertise required for this position. My experience spans ${domainClause}, where I have applied similar principles and technologies in previous roles, delivering measurable results through a combination of technical skill and domain understanding.`
    );
  } else {
    lines.push(
      `Throughout my career, I have developed a versatile skill set that enables me to quickly adapt to new domains and technologies. My experience across ${skillsPhraseFour} provides a strong foundation for contributing to ${company}'s engineering team from day one.`
    );
  }
  lines.push(``);

  // Body paragraph 2 — specific value proposition
  const skillsList =
    alignment.topSkills.length > 0
      ? alignment.topSkills.slice(0, 5).join(", ")
      : topSkillsFallback;

  lines.push(
    `What I would bring to ${company}:`.trim()
  );
  lines.push(``);
  lines.push(
    `- **Technical expertise** in ${skillsList}, enabling me to contribute across the full stack and deliver high-quality, maintainable code.`
  );
  lines.push(
    `- **${alignment.seniorityLevel === "senior" ? "Proven leadership" : "Strong collaboration"} skills** — ${
      alignment.seniorityLevel === "senior"
        ? "I have mentored team members, led technical initiatives, and driven architectural decisions that improved team velocity and code quality."
        : "I work effectively in cross-functional teams, communicate clearly with stakeholders, and take ownership of my deliverables."
    }`
  );
  lines.push(
    `- **Results orientation** — I focus on delivering impact through measurable outcomes, whether that's improving performance, reducing technical debt, or shipping features that delight users.`
  );
  lines.push(``);

  // Closing paragraph
  lines.push(
    `I would welcome the opportunity to discuss how my experience and skills align with ${company}'s needs for the ${jobTitle} role. Thank you for your time and consideration.`
  );
  lines.push(``);

  lines.push(`Best regards,`);
  lines.push(`[Your Name]`);

  return lines.join("\n");
}
