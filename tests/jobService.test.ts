import { describe, it, expect } from "vitest";
import { JobService } from "../src/services/jobService.js";

describe("JobService", () => {
  it("should be instantiable", () => {
    const service = new JobService();
    expect(service).toBeInstanceOf(JobService);
  });

  it("should have expected methods", () => {
    const service = new JobService();
    expect(typeof service.saveJob).toBe("function");
    expect(typeof service.getJob).toBe("function");
    expect(typeof service.searchLocal).toBe("function");
    expect(typeof service.saveApplication).toBe("function");
    expect(typeof service.listApplications).toBe("function");
  });
});
