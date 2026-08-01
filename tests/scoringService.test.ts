import { describe, it, expect } from "vitest";
import { ScoringService } from "../src/services/scoringService.js";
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
    publishedAt: new Date().toISOString(),
    source: "test",
    isRemote: false,
    category: null,
    tags: [],
    raw: {},
    ...overrides,
  };
}

describe("ScoringService", () => {
  describe("title match (weight 50)", () => {
    it("adds 50 points when the query term is in the title", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "React Developer" });
      const [scored] = service.score([job], { query: "react" });
      expect(scored.score).toBeGreaterThanOrEqual(50);
      expect(scored.matchReasons).toContain('Title matches "react"');
    });

    it("does not award title points for non-matching titles", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "Plumber" });
      const [scored] = service.score([job], { query: "react" });
      expect(scored.matchReasons.some((r) => r.startsWith("Title"))).toBe(false);
    });

    it("is case-insensitive", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "React Developer" });
      const [scored] = service.score([job], { query: "REACT" });
      expect(scored.score).toBeGreaterThanOrEqual(50);
    });
  });

  describe("company match (weight 20)", () => {
    it("adds 20 points when the query term matches the company", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "Engineer", company: "Stripe" });
      const [scored] = service.score([job], { query: "stripe" });
      expect(scored.matchReasons).toContain('Company matches "stripe"');
      // 20 company + 5 recency (just posted)
      expect(scored.score).toBe(25);
    });
  });

  describe("description match (weight 15, capped)", () => {
    it("adds 5 points per matching term up to 15", () => {
      const service = new ScoringService();
      const job = makeJob({
        title: "Engineer",
        description: "We use react and typescript and node",
      });
      const [scored] = service.score([job], { query: "react typescript node" });
      const descReason = scored.matchReasons.find((r) => r.startsWith("Description"));
      expect(descReason).toContain("3 terms");
      // 15 desc + 5 recency
      expect(scored.score).toBe(20);
    });

    it("caps description match at 15 even with many terms", () => {
      const service = new ScoringService();
      // Multi-letter words that cannot appear in "Engineer" / "Acme Corp"
      const terms = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon";
      const job = makeJob({
        title: "Engineer",
        description: terms,
      });
      const [scored] = service.score([job], { query: terms });
      const descReason = scored.matchReasons.find((r) => r.startsWith("Description"));
      expect(descReason).toContain("terms");
      // Cap: desc ≤ 15, plus 5 recency
      expect(scored.score).toBe(20);
    });
  });

  describe("location match (weight 10)", () => {
    it("adds 10 points when job location contains a query location term", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "Engineer", location: "New York, NY" });
      const [scored] = service.score([job], { query: "engineer", location: "new york" });
      expect(scored.matchReasons).toContain('Location matches "new"');
      expect(scored.score).toBeGreaterThanOrEqual(10);
    });

    it("awards no location points when no location filter is given", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "Engineer", location: "New York, NY" });
      const [scored] = service.score([job], { query: "engineer" });
      expect(scored.matchReasons.some((r) => r.startsWith("Location"))).toBe(false);
    });

    it("ignores location match when job has no location", () => {
      const service = new ScoringService();
      const job = makeJob({ title: "Engineer", location: null });
      const [scored] = service.score([job], { query: "engineer", location: "new york" });
      expect(scored.matchReasons.some((r) => r.startsWith("Location"))).toBe(false);
    });
  });

  describe("bonuses", () => {
    it("adds 5 for remote positions", () => {
      const service = new ScoringService();
      const [remote] = service.score([makeJob({ isRemote: true })], { query: "" });
      const [onsite] = service.score([makeJob({ isRemote: false })], { query: "" });
      expect(remote.matchReasons).toContain("Remote position");
      expect(remote.score - onsite.score).toBe(5);
    });

    it("adds 10 when salary data is available", () => {
      const service = new ScoringService();
      const [withSalary] = service.score([makeJob({ salaryMax: 150000 })], { query: "" });
      const [noSalary] = service.score([makeJob({ salaryMax: null })], { query: "" });
      expect(withSalary.matchReasons).toContain("Salary data available");
      expect(withSalary.score - noSalary.score).toBe(10);
    });

    it("adds 5 for jobs posted within the last week", () => {
      const service = new ScoringService();
      const [fresh] = service.score(
        [makeJob({ publishedAt: new Date(Date.now() - 2 * 86400000).toISOString() })],
        { query: "" }
      );
      expect(fresh.matchReasons).toContain("Posted within the last week");
      expect(fresh.score).toBe(5);
    });

    it("adds 2 for jobs posted 8-30 days ago", () => {
      const service = new ScoringService();
      const [moderate] = service.score(
        [makeJob({ publishedAt: new Date(Date.now() - 15 * 86400000).toISOString() })],
        { query: "" }
      );
      expect(moderate.score).toBe(2);
    });

    it("adds nothing for jobs older than 30 days", () => {
      const service = new ScoringService();
      const [stale] = service.score(
        [makeJob({ publishedAt: new Date(Date.now() - 45 * 86400000).toISOString() })],
        { query: "" }
      );
      expect(stale.score).toBe(0);
    });
  });

  describe("ranking", () => {
    it("sorts results by score descending", () => {
      const service = new ScoringService();
      const strong = makeJob({ id: "1", title: "React Developer", company: "Acme" });
      const weak = makeJob({ id: "2", title: "Plumber", company: "Beta" });
      const scored = service.score([weak, strong], { query: "react" });
      expect(scored[0].id).toBe("1");
      expect(scored[0].score).toBeGreaterThan(scored[1].score);
    });

    it("returns an empty array for empty input", () => {
      const service = new ScoringService();
      expect(service.score([], { query: "anything" })).toEqual([]);
    });

    it("returns jobs with a 0 score when nothing matches", () => {
      const service = new ScoringService();
      // Old job so the recency bonus is not awarded either
      const job = makeJob({
        title: "Plumber",
        company: "Beta",
        publishedAt: new Date(Date.now() - 45 * 86400000).toISOString(),
      });
      const [scored] = service.score([job], { query: "react" });
      expect(scored.score).toBe(0);
      expect(scored.matchReasons).toEqual([]);
    });

    it("spreads the original job fields into the scored result", () => {
      const service = new ScoringService();
      const job = makeJob({ id: "abc", title: "React Dev", url: "https://x.dev/job" });
      const [scored] = service.score([job], { query: "react" });
      expect(scored.id).toBe("abc");
      expect(scored.url).toBe("https://x.dev/job");
      expect(scored.source).toBe("test");
    });
  });
});
