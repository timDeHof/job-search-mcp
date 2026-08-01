import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { JobService } from "../src/services/jobService.js";
import { ResumeService } from "../src/services/resumeService.js";
import { initDatabase, closeDatabase } from "../src/db/client.js";
import type { Job } from "../src/types/job.js";

function makeJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "test_1",
    title: "Software Engineer",
    company: "Acme Corp",
    location: "San Francisco, CA",
    salaryMin: null,
    salaryMax: null,
    salaryRaw: null,
    description: "A great job",
    descriptionFull: null,
    url: "https://example.com/job/1",
    publishedAt: "2026-07-01T00:00:00Z",
    source: "test",
    isRemote: false,
    category: null,
    tags: [],
    raw: {},
    ...overrides,
  };
}

const STRONG_RESUME = `SENIOR SOFTWARE ENGINEER

SUMMARY
Senior software engineer with 8+ years of experience building SaaS platforms. Led cross-functional teams and owned the architecture roadmap for a fintech product serving 2M+ users. Reduced infrastructure costs by 30%.

EXPERIENCE
Acme Corp — Senior Software Engineer (2020 - 2025)
- Led design of event-driven microservices on AWS
- Mentored 5 junior engineers and managed quarterly roadmap
- Built real-time payment systems with Node.js, TypeScript, React

Beta Inc — Software Engineer (2017 - 2020)
- Developed React and Node.js features for B2B marketplace
- Designed REST APIs and PostgreSQL schemas
- Improved test coverage with vitest and jest

EDUCATION
B.S. Computer Science, State University`;

const WEAK_RESUME = `FRONT DESK ASSOCIATE

Worked as a front desk associate at a hotel for 2 years. Answered phone calls and checked in guests. I enjoy cooking and gardening in my free time.`;

const JD_DESCRIPTION = `Senior Software Engineer — SaaS platform

We are looking for a Senior Software Engineer with 5+ years of experience building cloud-based SaaS products.

Required skills: React, TypeScript, Node.js, AWS. Must have experience with microservices and event-driven architecture.

Nice to have: PostgreSQL, Docker, Kubernetes, CI/CD, GraphQL.

We operate in the fintech domain with a focus on payments, compliance, and real-time systems.`;

describe("ResumeService", () => {
  let jobService: JobService;
  let resumeService: ResumeService;

  beforeAll(() => {
    initDatabase(":memory:");
    jobService = new JobService();
    resumeService = new ResumeService(jobService);
  });

  afterAll(() => {
    closeDatabase();
  });

  beforeEach(async () => {
    // Reset state between tests: delete all stored resumes
    for (const r of await resumeService.listResumes()) {
      await resumeService.deleteResume(r.name);
    }
  });

  describe("CRUD", () => {
    it("stores a resume under the default name", async () => {
      const resume = await resumeService.storeResume("hello world");
      expect(resume.name).toBe("default");
      expect(resume.content).toBe("hello world");
      expect(resume.id).toMatch(/^resume_default_/);
      expect(resume.createdAt).toBeTruthy();
      expect(resume.updatedAt).toBeTruthy();
    });

    it("updates an existing resume with the same name instead of duplicating", async () => {
      const first = await resumeService.storeResume("v1", "myresume");
      const updated = await resumeService.storeResume("v2", "myresume");
      const resumes = await resumeService.listResumes();
      expect(resumes).toHaveLength(1);
      expect(resumes[0].content).toBe("v2");
      expect(updated.createdAt).toBe(first.createdAt);
    });

    it("keeps multiple named resumes separate", async () => {
      await resumeService.storeResume("A", "a");
      await resumeService.storeResume("B", "b");
      const resumes = await resumeService.listResumes();
      expect(resumes).toHaveLength(2);
      expect(resumes.map((r) => r.name).sort()).toEqual(["a", "b"]);
    });

    it("gets a resume by name", async () => {
      await resumeService.storeResume("content!", "work");
      const resume = await resumeService.getResume("work");
      expect(resume?.content).toBe("content!");
    });

    it("returns null for a missing resume", async () => {
      expect(await resumeService.getResume("nope")).toBeNull();
    });

    it("deletes a resume and reports whether it existed", async () => {
      await resumeService.storeResume("x", "gone");
      expect(await resumeService.deleteResume("gone")).toBe(true);
      expect(await resumeService.deleteResume("gone")).toBe(false);
    });
  });

  describe("analyzeResume", () => {
    it("throws when the job does not exist", async () => {
      await expect(
        resumeService.analyzeResume("anything", "missing_job")
      ).rejects.toThrow(/not found/i);
    });

    it("returns a well-formed analysis structure", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_1",
          title: "Senior Software Engineer",
          description: JD_DESCRIPTION.slice(0, 500),
          descriptionFull: JD_DESCRIPTION,
        })
      );

      const analysis = await resumeService.analyzeResume(STRONG_RESUME, "jd_1");

      // Structure
      expect(analysis.matchScore).toBeGreaterThanOrEqual(0);
      expect(analysis.matchScore).toBeLessThanOrEqual(100);
      for (const [key, value] of Object.entries(analysis.subScores)) {
        expect(value, `subScore ${key} out of range`).toBeGreaterThanOrEqual(0);
        expect(value, `subScore ${key} out of range`).toBeLessThanOrEqual(100);
      }
      expect(Array.isArray(analysis.missingKeywords)).toBe(true);
      expect(Array.isArray(analysis.weakAlignment)).toBe(true);
      expect(Array.isArray(analysis.atsRisks)).toBe(true);
      expect(Array.isArray(analysis.recommendedSkills)).toBe(true);
      expect(analysis.domainAlignment).toHaveProperty("score");
      expect(analysis.domainAlignment).toHaveProperty("notes");
      expect(analysis.experienceGap).toHaveProperty("yearsRequired");
      expect(analysis.experienceGap).toHaveProperty("yearsInResume");
      expect(analysis.senioritySignals).toHaveProperty("level");
      expect(analysis.senioritySignals).toHaveProperty("evidence");
    });

    it("scores a matching resume higher than a non-matching one", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_2",
          title: "Senior Software Engineer",
          description: JD_DESCRIPTION.slice(0, 500),
          descriptionFull: JD_DESCRIPTION,
        })
      );

      const strong = await resumeService.analyzeResume(STRONG_RESUME, "jd_2");
      const weak = await resumeService.analyzeResume(WEAK_RESUME, "jd_2");

      expect(strong.matchScore).toBeGreaterThan(weak.matchScore);
    });

    it("flags missing required keywords on a weak resume", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_3",
          title: "Senior Software Engineer",
          description: JD_DESCRIPTION.slice(0, 500),
          descriptionFull: JD_DESCRIPTION,
        })
      );

      const analysis = await resumeService.analyzeResume(WEAK_RESUME, "jd_3");
      expect(analysis.missingKeywords.length).toBeGreaterThan(0);
      expect(analysis.missingKeywords.some((k) => k.importance === "required")).toBe(true);
    });

    it("detects years-of-experience gap between JD and resume", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_4",
          title: "Engineer",
          description: "Requires 5+ years of experience.",
        })
      );

      const analysis = await resumeService.analyzeResume(WEAK_RESUME, "jd_4");
      expect(analysis.experienceGap.yearsRequired).toBe(5);
      expect(analysis.experienceGap.yearsInResume).toBeLessThan(5);
      expect(analysis.experienceGap.note).toContain("but JD asks for");
    });

    it("detects ATS risks from unicode decorative characters", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_5",
          title: "Engineer",
          description: "Some job",
        })
      );

      const analysis = await resumeService.analyzeResume(
        "Resume with ★ star and → arrow chars",
        "jd_5"
      );
      expect(analysis.atsRisks.length).toBeGreaterThan(0);
      expect(analysis.atsRisks.join(" ").toLowerCase()).toContain("unicode");
    });

    it("classifies seniority level as senior for a senior-heavy resume", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_6",
          title: "Engineer",
          description: "A generic job",
        })
      );

      const seniorText = `Senior engineer. Lead teams. Owned roadmap. Designed architecture. Mentored juniors. Directed strategy. Tech lead.`;
      const analysis = await resumeService.analyzeResume(seniorText, "jd_6");
      expect(analysis.senioritySignals.level).toBe("senior");
    });

    it("includes matched and missing keywords in recommendations", async () => {
      await jobService.saveJob(
        makeJob({
          id: "jd_7",
          title: "Engineer",
          description: "Required: React, TypeScript. Preferred: Go.",
        })
      );

      const analysis = await resumeService.analyzeResume(
        "I know React and TypeScript well.",
        "jd_7"
      );
      // Go is preferred and missing → should appear in recommended skills
      expect(analysis.recommendedSkills).toContain("go");
    });
  });
});
