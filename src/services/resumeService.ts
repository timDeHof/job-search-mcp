import { eq, desc } from "drizzle-orm";
import { getDatabase } from "../db/client.js";
import { resumes } from "../db/schema.js";
import type { Resume, ResumeAnalysis } from "../types/job.js";
export type { ResumeAnalysis } from "../types/job.js";
import { JobService } from "./jobService.js";
import { logger } from "../utils/logger.js";

export const SCORE_WEIGHTS = {
  yearsOfExp: 0.2,
  domainAlignment: 0.2,
  seniorLanguage: 0.15,
  careerNarrative: 0.15,
  keywordDensity: 0.15,
  formatting: 0.15,
} as const;

/**
 * ResumeService handles storage, retrieval, and analysis of resumes
 * against job descriptions for tailoring and gap analysis.
 */
export class ResumeService {
  constructor(private jobService: JobService) {}

  // ── CRUD ──

  /**
   * Store or update a resume. If a resume with the same name exists, it's updated.
   */
  async storeResume(content: string, name = "default"): Promise<Resume> {
    const db = getDatabase();
    const now = new Date().toISOString();

    const id = `resume_${name}_${Date.now()}`;
    const rows = await db
      .insert(resumes)
      .values({ id, name, content, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: resumes.name,
        set: { content, updatedAt: now },
      })
      .returning();

    const row = rows[0];

    if (!row) {
      throw new Error(`Failed to store resume "${name}": no row returned`);
    }

    logger.info("resumeService", `Stored resume "${name}"`);

    return {
      id: row.id,
      name: row.name,
      content: row.content,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * Get the stored resume by name (defaults to "default").
   */
  async getResume(name = "default"): Promise<Resume | null> {
    const db = getDatabase();
    const rows = await db
      .select()
      .from(resumes)
      .where(eq(resumes.name, name))
      .orderBy(desc(resumes.updatedAt))
      .limit(1);

    if (rows.length === 0) return null;

    const row = rows[0];
    return {
      id: row.id,
      name: row.name,
      content: row.content,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * List all stored resumes.
   */
  async listResumes(): Promise<Resume[]> {
    const db = getDatabase();
    const rows = await db
      .select()
      .from(resumes)
      .orderBy(desc(resumes.updatedAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      content: row.content,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  /**
   * Delete a resume by name.
   */
  async deleteResume(name = "default"): Promise<boolean> {
    const db = getDatabase();
    const result = await db
      .delete(resumes)
      .where(eq(resumes.name, name));
    return (result.changes ?? 0) > 0;
  }

  // ── Analysis ──

  /**
   * Analyze a resume against a job description.
   *
   * Returns a structured gap analysis with scores across multiple dimensions,
   * keyword matching, and actionable recommendations.
   */
  async analyzeResume(
    resumeContent: string,
    jobId: string
  ): Promise<ResumeAnalysis> {
    const job = await this.jobService.getJob(jobId);
    if (!job) {
      throw new Error(`Job "${jobId}" not found in saved jobs`);
    }

    const jdText = `${job.title}\n${job.description}\n${job.descriptionFull ?? ""}`;

    // ── Build keyword sets ──

    const { requiredKeywords, preferredKeywords } =
      extractKeywords(jdText);

    const matchedRequired = requiredKeywords.filter((kw) =>
      containsKeyword(resumeContent, kw)
    );
    const matchedPreferred = preferredKeywords.filter((kw) =>
      containsKeyword(resumeContent, kw)
    );
    const missingRequired = requiredKeywords.filter(
      (kw) => !containsKeyword(resumeContent, kw)
    );
    const missingPreferred = preferredKeywords.filter(
      (kw) => !containsKeyword(resumeContent, kw)
    );

    const matchedRequiredCount = matchedRequired.length;

    // ── Experience gap ──

    const yearsRequired = extractYearsOfExp(jdText);
    const yearsInResume = estimateYearsOfExp(resumeContent);
    const expGapNote =
      yearsInResume >= yearsRequired
        ? `Resume shows ~${yearsInResume}+ years — meets the ~${yearsRequired}+ year requirement`
        : `Resume shows ~${yearsInResume}+ years but JD asks for ~${yearsRequired}+. Consider emphasizing total engineering/adjacent experience.`;

    // ── Domain alignment ──

    const domainKeywords = extractDomainTerms(jdText);
    const matchedDomains = domainKeywords.filter((d) =>
      containsKeyword(resumeContent, d)
    );
    const domainScore = Math.min(
      100,
      20 * matchedDomains.length
    );

    // ── Seniority signals ──

    const seniorPhrases = [
      "lead", "senior", "principal", "staff", "architect",
      "manage", "mentor", "owned", "designed", "strategy",
      "cross-functional", "stakeholder", "roadmap", "direct",
      "head of", "vp", "director", "tech lead",
    ];
    const juniorPhrases = [
      "junior", "entry-level", "intern", "associate",
      "assisted", "helped", "basic", "learning",
      "under supervision", "trainee",
    ];
    const seniorFound = seniorPhrases.filter((p) =>
      containsKeyword(resumeContent, p)
    );
    const juniorFound = juniorPhrases.filter((p) =>
      containsKeyword(resumeContent, p)
    );

    let seniorityLevel = "mid-level";
    const netSeniority =
      seniorFound.length - juniorFound.length;
    if (netSeniority >= 3) seniorityLevel = "senior";
    else if (netSeniority <= -1) seniorityLevel = "junior";

    // ── ATS risks ──

    const atsRisks: string[] = [];
    const specialChars = /[★✦→◆■●◇◆]/;
    if (specialChars.test(resumeContent)) {
      atsRisks.push(
        "Unicode decorative characters (★, ✦, →, etc.) may not extract cleanly in ATS"
      );
    }
    if (/<table/i.test(resumeContent)) {
      atsRisks.push("HTML table layout — some ATS systems struggle with tables");
    }
    if (/<img/i.test(resumeContent)) {
      atsRisks.push("HTML images — ATS cannot read text inside images");
    }
    if (resumeContent.includes("|") && resumeContent.split("\n").filter(l => l.includes("|")).length > 3) {
      atsRisks.push("Pipe characters detected — may indicate multi-column layout that confuses ATS");
    }

    // ── Score computation ──

    // Years-of-exp perception (20%)
    const yearsScore = Math.min(
      100,
      Math.floor(100 * (yearsInResume / Math.max(yearsRequired, 1)))
    );

    // Domain alignment (20%)
    const domainAlignmentScore = domainScore;

    // Senior-level language (15%)
    const seniorScore = Math.max(
      0,
      Math.min(100, 50 + 10 * netSeniority)
    );

    // Career narrative (15%) — heuristic based on resume length and section structure
    const sections = resumeContent.split(/\n\s*\n/).length;
    const hasMetrics = /\d+%|\d+x|\$\d+|\d+\s*(users|customers|clients|revenue|savings)/i.test(
      resumeContent
    );
    const narrativeScore = Math.min(
      100,
      40 + (sections >= 4 ? 20 : 0) + (hasMetrics ? 20 : 0) + (yearsInResume >= 3 ? 20 : 0)
    );

    // ATS keyword density (15%)
    const keywordScore =
      requiredKeywords.length === 0
        ? 100
        : Math.min(
            100,
            Math.floor(100 * (matchedRequiredCount / requiredKeywords.length))
          );

    // Formatting (15%)
    let formatScore = 85;
    if (specialChars.test(resumeContent)) formatScore -= 10;
    if (atsRisks.length > 0) formatScore -= 5 * atsRisks.length;
    formatScore = Math.max(20, formatScore);

    const overallScore = Math.round(
      yearsScore * SCORE_WEIGHTS.yearsOfExp +
        domainAlignmentScore * SCORE_WEIGHTS.domainAlignment +
        seniorScore * SCORE_WEIGHTS.seniorLanguage +
        narrativeScore * SCORE_WEIGHTS.careerNarrative +
        keywordScore * SCORE_WEIGHTS.keywordDensity +
        formatScore * SCORE_WEIGHTS.formatting
    );

    return {
      matchScore: overallScore,
      subScores: {
        yearsOfExp: yearsScore,
        domainAlignment: domainAlignmentScore,
        seniorLanguage: seniorScore,
        careerNarrative: narrativeScore,
        keywordDensity: keywordScore,
        formatting: formatScore,
      },
      missingKeywords: [
        ...missingRequired.map((kw) => ({
          keyword: kw,
          importance: "required" as const,
        })),
        ...missingPreferred.slice(0, 10).map((kw) => ({
          keyword: kw,
          importance: "preferred" as const,
        })),
      ],
      matchedKeywords: [
        ...new Set([...matchedRequired, ...matchedPreferred]),
      ],
      weakAlignment: buildWeakAlignment(
        matchedDomains,
        matchedRequired,
        requiredKeywords,
        domainKeywords
      ),
      domainAlignment: {
        score: domainAlignmentScore,
        notes:
          matchedDomains.length > 0
            ? `Matched ${matchedDomains.length} domain terms: ${matchedDomains.slice(0, 5).join(", ")}${matchedDomains.length > 5 ? "..." : ""}`
            : "No domain-specific terms matched. Consider adding relevant domain context from projects or experience.",
      },
      experienceGap: {
        yearsRequired,
        yearsInResume,
        note: expGapNote,
      },
      atsRisks,
      senioritySignals: {
        level: seniorityLevel,
        evidence:
          seniorFound.length > 0
            ? seniorFound.map(
                (p) => `Senior signal found: "${p}"`
              )
            : juniorFound.length > 0
              ? juniorFound.map(
                  (p) => `Junior signal found: "${p}"`
                )
              : ["No strong seniority signals detected"],
      },
      recommendedSkills: [
        ...missingRequired,
        ...missingPreferred,
      ].slice(0, 10),
    };
  }
}

// ── Keyword extraction helpers ──

// Common tech keywords used across software engineering roles
const TECH_KEYWORDS = [
  // Languages
  "javascript", "typescript", "python", "java", "go", "golang", "rust",
  "c++", "c#", "ruby", "php", "swift", "kotlin", "scala", "perl",
  "dart", "elixir", "clojure", "haskell", "lua", "r", "matlab",
  // Frontend
  "react", "vue", "angular", "svelte", "next.js", "nuxt", "remix",
  "html", "css", "sass", "less", "tailwind", "bootstrap", "jquery",
  "redux", "mobx", "zustand", "graphql", "apollo", "relay",
  "webpack", "vite", "esbuild", "rollup", "npm", "yarn", "pnpm",
  // Backend
  "node.js", "express", "django", "flask", "fastapi", "spring", "rails",
  "asp.net", "laravel", "symfony", "gin", "echo", "actix",
  "rest", "restful", "grpc", "graphql", "websocket",
  // Database
  "sql", "postgresql", "postgres", "mysql", "sqlite", "mongodb",
  "redis", "elasticsearch", "dynamodb", "cassandra", "couchdb",
  "oracle", "mariadb", "supabase", "firebase", "prisma", "drizzle",
  "typeorm", "sequelize", "knex",
  // Cloud / DevOps
  "aws", "gcp", "azure", "docker", "kubernetes", "k8s", "terraform",
  "ansible", "pulumi", "ci/cd", "jenkins", "github actions", "gitlab ci",
  "circleci", "argocd", "helm", "prometheus", "grafana", "datadog",
  "cloudflare", "vercel", "netlify", "heroku", "fly.io",
  // Testing
  "jest", "vitest", "mocha", "cypress", "playwright", "selenium",
  "testing library", "pytest", "junit", "rspec", "cucumber",
  // Architecture
  "microservices", "monolith", "event-driven", "cqrs", "event sourcing",
  "ddd", "domain-driven", "soa", "serverless", "lambda",
  "message queue", "kafka", "rabbitmq", "nats", "pub/sub",
  // Data / ML
  "machine learning", "deep learning", "nlp", "llm", "openai",
  "tensorflow", "pytorch", "scikit-learn", "pandas", "numpy",
  "spark", "hadoop", "airflow", "dbt", "data pipeline", "etl",
  // Mobile
  "react native", "flutter", "expo", "android", "ios", "swiftui",
  "jetpack compose", "xamarin",
  // Methodologies
  "agile", "scrum", "kanban", "tdd", "test-driven", "ci/cd",
  "devops", "sre", "lean", "waterfall",
  // Tools
  "git", "github", "gitlab", "bitbucket", "jira", "confluence",
  "notion", "figma", "sketch", "postman", "insomnia",
  "vscode", "intellij", "webstorm", "vim", "neovim",
  // Soft skills
  "leadership", "mentoring", "communication", "collaboration",
  "problem-solving", "critical thinking", "ownership",
];

const DOMAIN_TERMS = [
  "saas", "fintech", "healthtech", "edtech", "e-commerce", "ecommerce",
  "marketplace", "platform", "api", "b2b", "b2c", "enterprise",
  "startup", "scale-up", "cloud", "security", "cybersecurity",
  "data engineering", "data science", "analytics", "mlops",
  "iot", "blockchain", "web3", "crypto", "gaming", "proptech",
  "insurtech", "legaltech", "hrtech", "martech", "adtech",
  "cleantech", "climate", "biotech", "medtech",
  "real-time", "streaming", "collaboration", "automation",
  "compliance", "regulation", "hipaa", "gdpr", "soc2", "pci",
  "accessibility", "a11y", "internationalization", "i18n",
  "authentication", "authorization", "oauth", "saml", "sso",
  "payment", "stripe", "billing", "subscription", "invoicing",
];

const keywordRegexCache = new Map<string, RegExp>();

/**
 * Case-insensitive keyword match with Unicode word boundaries, so "junior"
 * does not match "juniors" and "java" does not match "javascript".
 */
function containsKeyword(text: string, keyword: string): boolean {
  let pattern = keywordRegexCache.get(keyword);
  if (!pattern) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`,
      "iu"
    );
    keywordRegexCache.set(keyword, pattern);
  }
  return pattern.test(text);
}

/**
 * Extract tech keywords and domain terms from a job description.
 */
function extractKeywords(
  jdText: string
): {
  requiredKeywords: string[];
  preferredKeywords: string[];
  allJdKeywords: string[];
} {
  const foundKeywords = TECH_KEYWORDS.filter((kw) => containsKeyword(jdText, kw));

  // Identify "must-have" vs "nice-to-have" keywords
  // Keywords near "required", "must", "need" are classified as required
  const sentences = jdText.split(/\n+|!+|\?+|\.+(?=[ \t]+[A-Z0-9]|$)/);
  const requiredKeywords: string[] = [];
  const preferredKeywords: string[] = [];

  for (const kw of foundKeywords) {
    // Check if any sentence containing this keyword also has requirement language
    const inRequiredContext = sentences.some((s) =>
      containsKeyword(s, kw) &&
      /(required|must have|must-have|need|essential|prerequisite|minimum|require)/.test(
        s.toLowerCase()
      )
    );

    if (inRequiredContext) {
      requiredKeywords.push(kw);
    } else {
      preferredKeywords.push(kw);
    }
  }

  // If no keywords were in a "required" context, treat top keywords as required
  if (requiredKeywords.length === 0 && foundKeywords.length > 0) {
    // First 1/3 are "required", rest "preferred"
    const split = Math.max(1, Math.floor(foundKeywords.length / 3));
    requiredKeywords.push(...foundKeywords.slice(0, split));
    preferredKeywords.push(...foundKeywords.slice(split));
  }

  return {
    requiredKeywords: [...new Set(requiredKeywords)],
    preferredKeywords: [...new Set(preferredKeywords)],
    allJdKeywords: [...new Set(foundKeywords)],
  };
}

/**
 * Extract domain terms from a job description.
 */
function extractDomainTerms(jdText: string): string[] {
  return DOMAIN_TERMS.filter((term) => containsKeyword(jdText, term));
}

/**
 * Estimate years of experience from resume text.
 * Looks for patterns like "20XX - 20XX", "N years", etc.
 */
function estimateYearsOfExp(resumeText: string): number {
  const text = resumeText;

  // Try "N+ years of experience" patterns
  const yearPatterns = [
    /(\d+)\+?\s*(?:plus\s*)?years?\s*(?:of\s*)?(?:experience|exp)/i,
    /(\d+)\+?\s*yr\s*(?:of\s*)?exp/i,
    /experience\s*(?:of\s*)?(\d+)\+?\s*years?/i,
  ];

  for (const pattern of yearPatterns) {
    const match = text.match(pattern);
    if (match) return parseInt(match[1], 10);
  }

  // Try date ranges (e.g. 2020 - 2024, 2020-2024, 2020-present, 2020–present)
  const dateRangePattern = /(?:20\d{2})\s*[–\-]\s*(?:20\d{2}|present|current|now)/gi;
  const ranges = text.match(dateRangePattern);

  if (ranges && ranges.length > 0) {
    // Build [start, end] intervals (end = last listed year, or current year
    // for "present"/"current"/"now").
    const intervals: Array<[number, number]> = [];
    for (const range of ranges) {
      const years = range.match(/20\d{2}/g);
      const start = years ? parseInt(years[0], 10) : 0;
      const end =
        years && years.length >= 2
          ? parseInt(years[years.length - 1], 10)
          : new Date().getFullYear();
      intervals.push([start, end]);
    }

    // Sort by start, then merge overlapping/adjacent intervals so shared
    // employment periods are not double-counted.
    intervals.sort((a, b) => a[0] - b[0]);
    const merged: Array<[number, number]> = [];
    for (const [start, end] of intervals) {
      const last = merged[merged.length - 1];
      if (last && start <= last[1] + 1) {
        last[1] = Math.max(last[1], end);
      } else {
        merged.push([start, end]);
      }
    }

    const totalYears = merged.reduce(
      (sum, [start, end]) => sum + Math.max(0, end - start),
      0
    );
    return Math.max(1, Math.round(totalYears));
  }

  return 1; // fallback — assume junior
}

/**
 * Extract years of experience required from a job description.
 */
function extractYearsOfExp(jdText: string): number {
  const patterns = [
    /(\d+)\+?\s*(?:years?|yrs)\s*(?:of\s*)?(?:experience|exp)/i,
    /(?:experience|exp)\s*(?:of\s*)?(\d+)\+?\s*(?:years?|yrs)/i,
    /(\d+)\+?\s*(?:plus\s*)?years?\s*(?:of\s*)?(?:progressive\s*)?experience/i,
    /minimum\s*(?:of\s*)?(\d+)\+?\s*years?/i,
    /at\s*least\s*(\d+)\+?\s*years?/i,
  ];

  for (const pattern of patterns) {
    const match = jdText.match(pattern);
    if (match) return parseInt(match[1], 10);
  }

  return 2; // default floor for most software roles
}

/**
 * Build weak alignment list — areas where the resume has the skill but it's
 * understated relative to the JD emphasis.
 */
function buildWeakAlignment(
  matchedDomains: string[],
  matchedRequired: string[],
  allRequired: string[],
  allDomains: string[]
): string[] {
  const weak: string[] = [];

  const domainRatio =
    allDomains.length > 0
      ? matchedDomains.length / allDomains.length
      : 1;

  if (domainRatio < 0.5 && allDomains.length > 0) {
    weak.push(
      `Only ${matchedDomains.length}/${allDomains.length} domain terms matched. Consider adding more domain-specific context.`
    );
  }

  if (matchedRequired.length < 3 && allRequired.length > 0) {
    weak.push(
      `Only ${matchedRequired.length} required keywords found in resume. Consider incorporating more JD keywords.`
    );
  }

  return weak;
}
