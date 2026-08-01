import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { sql, eq } from "drizzle-orm";
import { JobService } from "../src/services/jobService.js";
import { initDatabase, closeDatabase, getDatabase } from "../src/db/client.js";
import { jobs } from "../src/db/schema.js";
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

describe("JobService", () => {
  let service: JobService;

  beforeAll(() => {
    initDatabase(":memory:");
    service = new JobService();
  });

  afterAll(() => {
    closeDatabase();
  });

  beforeEach(() => {
    // Isolated state per test: clear all tables (FK-aware order)
    const db = getDatabase();
    db.run(sql`DELETE FROM applications`);
    db.run(sql`DELETE FROM jobs`);
  });

  describe("instantiation", () => {
    it("should be instantiable", () => {
      expect(service).toBeInstanceOf(JobService);
    });

    it("should have expected methods", () => {
      expect(typeof service.saveJob).toBe("function");
      expect(typeof service.getJob).toBe("function");
      expect(typeof service.searchLocal).toBe("function");
      expect(typeof service.saveApplication).toBe("function");
      expect(typeof service.listApplications).toBe("function");
    });
  });

  describe("saveJob / getJob", () => {
    it("saves and retrieves a job by id", async () => {
      const job = makeJob({ id: "job_1", title: "Engineer", company: "Acme" });
      await service.saveJob(job);
      const found = await service.getJob("job_1");
      expect(found).not.toBeNull();
      expect(found?.title).toBe("Engineer");
      expect(found?.company).toBe("Acme");
      expect(found?.location).toBe("San Francisco, CA");
    });

    it("upserts rather than duplicating on conflict", async () => {
      await service.saveJob(makeJob({ id: "job_2", title: "V1" }));
      await service.saveJob(makeJob({ id: "job_2", title: "V2" }));
      const found = await service.getJob("job_2");
      expect(found?.title).toBe("V2");
      const { total } = await service.searchLocal({ query: "" });
      expect(total).toBe(1);
    });

    it("persists tags and raw payload", async () => {
      const job = makeJob({
        id: "job_3",
        tags: ["remote", "react"],
        raw: { custom: { nested: true } },
      });
      await service.saveJob(job);
      const found = await service.getJob("job_3");
      expect(found?.tags).toEqual(["remote", "react"]);
      expect(found?.raw).toEqual({ custom: { nested: true } });
    });

    it("returns null for a missing job", async () => {
      expect(await service.getJob("nope")).toBeNull();
    });

    it("returns the number of jobs saved in batch", async () => {
      const count = await service.saveJobs([
        makeJob({ id: "batch_1" }),
        makeJob({ id: "batch_2" }),
        makeJob({ id: "batch_3" }),
      ]);
      expect(count).toBe(3);
    });
  });

  describe("searchLocal", () => {
    it("matches by title, company, and description", async () => {
      await service.saveJobs([
        makeJob({ id: "s1", title: "React Developer", company: "Foo", description: "aaa" }),
        makeJob({ id: "s2", title: "Plumber", company: "Bar", description: "We use react here" }),
        makeJob({ id: "s3", title: "Chef", company: "React Corp", description: "aaa" }),
        makeJob({ id: "s4", title: "Chef", company: "Beta", description: "aaa" }),
      ]);

      const { jobs, total } = await service.searchLocal({ query: "react" });
      expect(total).toBe(3);
      expect(jobs.map((j) => j.id).sort()).toEqual(["s1", "s2", "s3"]);
    });

    it("filters by location substring", async () => {
      await service.saveJobs([
        makeJob({ id: "loc1", location: "New York, NY" }),
        makeJob({ id: "loc2", location: "London, UK" }),
      ]);
      const { total, jobs } = await service.searchLocal({ query: "", location: "new york" });
      expect(total).toBe(1);
      expect(jobs[0].id).toBe("loc1");
    });

    it("filters remote-only", async () => {
      await service.saveJobs([
        makeJob({ id: "r1", isRemote: true }),
        makeJob({ id: "r2", isRemote: false }),
      ]);
      const { total, jobs } = await service.searchLocal({ query: "", remoteOnly: true });
      expect(total).toBe(1);
      expect(jobs[0].id).toBe("r1");
    });

    it("filters by source", async () => {
      await service.saveJobs([
        makeJob({ id: "src1", source: "adzuna" }),
        makeJob({ id: "src2", source: "remotive" }),
      ]);
      const { total, jobs } = await service.searchLocal({ query: "", sources: ["remotive"] });
      expect(total).toBe(1);
      expect(jobs[0].id).toBe("src2");
    });

    it("paginates with limit and page", async () => {
      await service.saveJobs([
        makeJob({ id: "p1" }),
        makeJob({ id: "p2" }),
        makeJob({ id: "p3" }),
        makeJob({ id: "p4" }),
        makeJob({ id: "p5" }),
      ]);

      const db = getDatabase();
      const ids = ["p1", "p2", "p3", "p4", "p5"];
      for (let i = 0; i < ids.length; i++) {
        await db
          .update(jobs)
          .set({ createdAt: `2026-07-0${i + 1}T00:00:00.000Z` })
          .where(eq(jobs.id, ids[i]));
      }

      const page1 = await service.searchLocal({ query: "", limit: 2, page: 1 });
      const page2 = await service.searchLocal({ query: "", limit: 2, page: 2 });
      expect(page1.jobs).toHaveLength(2);
      expect(page2.jobs).toHaveLength(2);
      const page1Ids = page1.jobs.map((j) => j.id).sort();
      const page2Ids = page2.jobs.map((j) => j.id).sort();
      expect(page1Ids.filter((id) => page2Ids.includes(id))).toHaveLength(0);
      expect(page1.total).toBe(5);
    });

    it("returns empty results when nothing matches", async () => {
      const { jobs, total } = await service.searchLocal({ query: "zzzznomatch" });
      expect(jobs).toHaveLength(0);
      expect(total).toBe(0);
    });
  });

  describe("deleteJob", () => {
    it("deletes a job and reports success", async () => {
      await service.saveJob(makeJob({ id: "del_1" }));
      expect(await service.deleteJob("del_1")).toBe(true);
      expect(await service.getJob("del_1")).toBeNull();
      expect(await service.deleteJob("del_1")).toBe(false);
    });
  });

  describe("application tracking", () => {
    // Applications have a FK to jobs(id) — save the parent job first.
    async function saveParentJob(jobId: string): Promise<void> {
      await service.saveJob(makeJob({ id: jobId, title: `Job ${jobId}` }));
    }

    it("creates an application with 'saved' status and empty notes", async () => {
      await saveParentJob("appjob_1");
      const app = await service.saveApplication({ jobId: "appjob_1", status: "saved" });
      expect(app.id).toBe("app_appjob_1");
      expect(app.jobId).toBe("appjob_1");
      expect(app.status).toBe("saved");
      expect(app.notes).toBe("");
      expect(app.appliedAt).toBeNull();
    });

    it("sets appliedAt when transitioning to applied", async () => {
      await saveParentJob("appjob_2");
      const app = await service.saveApplication({ jobId: "appjob_2", status: "applied" });
      expect(app.status).toBe("applied");
      expect(app.appliedAt).not.toBeNull();
    });

    it("updates status and notes on an existing application", async () => {
      await saveParentJob("appjob_3");
      await service.saveApplication({ jobId: "appjob_3", status: "saved", notes: "initial" });
      const updated = await service.saveApplication({
        jobId: "appjob_3",
        status: "interviewing",
        notes: "phone screen scheduled",
      });
      expect(updated.status).toBe("interviewing");
      expect(updated.notes).toBe("phone screen scheduled");
    });

    it("does not overwrite appliedAt when transitioning from applied to interviewing", async () => {
      await saveParentJob("appjob_4");
      const first = await service.saveApplication({ jobId: "appjob_4", status: "applied" });
      const second = await service.saveApplication({ jobId: "appjob_4", status: "interviewing" });
      expect(second.appliedAt).toBe(first.appliedAt);
    });

    it("lists applications and filters by status", async () => {
      await saveParentJob("a_1");
      await saveParentJob("a_2");
      await saveParentJob("a_3");
      await service.saveApplication({ jobId: "a_1", status: "saved" });
      await service.saveApplication({ jobId: "a_2", status: "applied" });
      await service.saveApplication({ jobId: "a_3", status: "applied" });

      const all = await service.listApplications();
      expect(all).toHaveLength(3);

      const applied = await service.listApplications("applied");
      expect(applied).toHaveLength(2);
      expect(applied.every((a) => a.status === "applied")).toBe(true);
    });

    it("gets a single application by jobId", async () => {
      await saveParentJob("a_4");
      await service.saveApplication({ jobId: "a_4", status: "offer" });
      const app = await service.getApplication("a_4");
      expect(app?.status).toBe("offer");
      expect(await service.getApplication("a_missing")).toBeNull();
    });
  });
});
