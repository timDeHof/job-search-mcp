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
