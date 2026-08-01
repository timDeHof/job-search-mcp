import { describe, it, expect } from "vitest";
import { DedupeService } from "../src/services/dedupeService.js";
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

describe("DedupeService", () => {
  it("should keep unique jobs", () => {
    const service = new DedupeService("exact");
    const jobs = [
      makeJob({ id: "1", title: "Engineer", company: "Acme" }),
      makeJob({ id: "2", title: "Designer", company: "Beta" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });

  it("should remove exact duplicates by title + company", () => {
    const service = new DedupeService("exact");
    const jobs = [
      makeJob({ id: "1", title: "Engineer", company: "Acme" }),
      makeJob({ id: "2", title: "Engineer", company: "Acme" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("1");
  });

  it("should be case-insensitive", () => {
    const service = new DedupeService("exact");
    const jobs = [
      makeJob({ id: "1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", title: "software engineer", company: "acme corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should not deduplicate when strategy is 'none'", () => {
    const service = new DedupeService("none");
    const jobs = [
      makeJob({ id: "1", title: "Engineer", company: "Acme" }),
      makeJob({ id: "2", title: "Engineer", company: "Acme" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });

  it("should return empty array for empty input", () => {
    const service = new DedupeService("exact");
    const result = service.deduplicate([]);
    expect(result).toHaveLength(0);
  });

  it("should keep jobs with different titles", () => {
    const service = new DedupeService("exact");
    const jobs = [
      makeJob({ id: "1", title: "Frontend Engineer", company: "Acme" }),
      makeJob({ id: "2", title: "Backend Engineer", company: "Acme" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });
});

// ── Fuzzy strategy ──

describe("DedupeService (fuzzy)", () => {
  it("should detect same title + company with different location as duplicate", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp", location: "San Francisco, CA" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Acme Corp", location: "Austin, TX" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("1");
  });

  it("should match titles with abbreviations (Sr. → Senior)", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Senior Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Sr. Software Engineer", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should match titles with common expansions (SWE → Software Engineer)", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "SWE", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should match similar titles (Engineer vs Developer)", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Developer", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should normalize company suffixes (Corp vs Corporation)", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Acme Corporation" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should not deduplicate different titles at same company", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Frontend Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "DevOps Engineer", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });

  it("should not deduplicate same title at different companies", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Beta Inc" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });

  it("should handle null locations gracefully", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp", location: null }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Acme Corp", location: null }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should handle empty locations gracefully", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp", location: "" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Acme Corp", location: "" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should treat noise-word-only locations (e.g. Remote) as compatible", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Senior Software Engineer", company: "Acme Corp", location: "Remote" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Acme Corp", location: "Remote" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should be case-insensitive with company normalization", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Technologies" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "software engineer", company: "acme tech" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should keep jobs with significantly different titles", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Marketing Manager", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });

  it("should keep jobs with slightly different company names", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Globex Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });

  it("should match role with slightly different wording but same core", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer, Platform", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer - Platform", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
  });

  it("should keep the first occurrence", () => {
    const service = new DedupeService("fuzzy");
    const jobs = [
      makeJob({ id: "first", url: "https://example.com/job/first", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "second", url: "https://example.com/job/second", title: "Software Engineer", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("first");
  });

  it("should return empty array for empty input", () => {
    const service = new DedupeService("fuzzy");
    const result = service.deduplicate([]);
    expect(result).toHaveLength(0);
  });

  it("should handle single job", () => {
    const service = new DedupeService("fuzzy");
    const result = service.deduplicate([makeJob({ id: "1" })]);
    expect(result).toHaveLength(1);
  });
});

// ── None strategy ──

describe("DedupeService (none)", () => {
  it("should handle 'none' strategy as passthrough", () => {
    const service = new DedupeService("none");
    const jobs = [
      makeJob({ id: "1", url: "https://example.com/job/1", title: "Software Engineer", company: "Acme Corp" }),
      makeJob({ id: "2", url: "https://example.com/job/2", title: "Software Engineer", company: "Acme Corp" }),
    ];
    const result = service.deduplicate(jobs);
    expect(result).toHaveLength(2);
  });
});
