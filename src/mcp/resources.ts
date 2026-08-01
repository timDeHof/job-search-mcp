import { McpServer, ResourceTemplate, UriTemplate } from "@modelcontextprotocol/server";
import type { ReadResourceCallback, ReadResourceTemplateCallback, ResourceMetadata, ListResourcesCallback } from "@modelcontextprotocol/server";
import type { JobSource } from "../sources/types.js";
import { getAvailableSources } from "../sources/index.js";
import { JobService } from "../services/jobService.js";
import { logger } from "../utils/logger.js";

export interface ResourceDependencies {
  jobService: JobService;
  sourceRegistry: Map<string, JobSource>;
}

/**
 * Register all MCP resources for the job-search server.
 *
 * Resources provide read-only views of the server's data:
 * - Stats / analytics
 * - Saved jobs
 * - Application pipeline
 * - Source health / status
 */
export function registerResources(
  server: McpServer,
  deps: ResourceDependencies
): void {
  registerStatsResources(server, deps);
  registerSavedJobResources(server, deps);
  registerApplicationResources(server, deps);
  registerSourceResources(server, deps);

  logger.info(
    "resources",
    "Registered resources: stats/summary, saved/list, saved/{id}, applications/list, applications/by-status/{status}, sources/list"
  );
}

// ── Stats ──

function registerStatsResources(
  server: McpServer,
  deps: ResourceDependencies
): void {
  server.registerResource(
    "stats-summary",
    "jobs://stats/summary",
    {
      title: "Job Search Statistics",
      description:
        "Aggregate statistics about saved jobs and applications across all sources",
      mimeType: "application/json",
    } satisfies ResourceMetadata,
    (async (uri) => {
      const stats = await buildStatsSummary(deps.jobService);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(stats, null, 2),
          },
        ],
      };
    }) satisfies ReadResourceCallback,
  );
}

async function buildStatsSummary(
  jobService: JobService
): Promise<Record<string, unknown>> {
  const allJobs = await jobService.searchLocal({ query: "" });
  const apps = await jobService.listApplications();

  // Count by source
  const bySource: Record<string, number> = {};
  for (const job of allJobs.jobs) {
    bySource[job.source] = (bySource[job.source] || 0) + 1;
  }

  // Count by status
  const byStatus: Record<string, number> = {};
  for (const app of apps) {
    byStatus[app.status] = (byStatus[app.status] || 0) + 1;
  }

  // Remote vs on-site
  const remoteCount = allJobs.jobs.filter((j) => j.isRemote).length;

  // Jobs with salary data
  const withSalary = allJobs.jobs.filter(
    (j) => j.salaryMin !== null || j.salaryMax !== null
  ).length;

  return {
    totalSavedJobs: allJobs.total,
    totalApplications: apps.length,
    bySource,
    byStatus,
    remoteCount,
    onSiteCount: allJobs.total - remoteCount,
    jobsWithSalary: withSalary,
    lastUpdated: new Date().toISOString(),
  };
}

// ── Saved Jobs ──

function registerSavedJobResources(
  server: McpServer,
  deps: ResourceDependencies
): void {
  // List all saved jobs
  server.registerResource(
    "saved-jobs-list",
    "jobs://saved/list",
    {
      title: "Saved Jobs",
      description: "All job listings saved to the local database",
      mimeType: "application/json",
    } satisfies ResourceMetadata,
    (async (uri) => {
      const result = await deps.jobService.searchLocal({ query: "" });

      // Enrich with application status
      const apps = await deps.jobService.getApplicationsByJobIds(
        result.jobs.map((job) => job.id)
      );
      const appByJob = new Map(apps.map((app) => [app.jobId, app]));
      const enriched = result.jobs.map((job) => {
        const app = appByJob.get(job.id);
        return {
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location,
          source: job.source,
          isRemote: job.isRemote,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          url: job.url,
          publishedAt: job.publishedAt,
          savedAt: (job.raw as Record<string, unknown>)?.createdAt ?? null,
          applicationStatus: app?.status ?? null,
        };
      });

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              { total: result.total, jobs: enriched },
              null,
              2
            ),
          },
        ],
      };
    }) satisfies ReadResourceCallback,
  );

  // Single saved job by ID
  server.registerResource(
    "saved-job",
    new ResourceTemplate("jobs://saved/{id}", { list: undefined }),
    {
      title: "Saved Job Detail",
      description: "Full details for a specific saved job listing",
      mimeType: "application/json",
    } satisfies ResourceMetadata,
    (async (uri, variables) => {
      const id = Array.isArray(variables.id) ? variables.id[0] : variables.id;
      if (!id) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({ error: "Missing job ID" }),
            },
          ],
        };
      }

      const job = await deps.jobService.getJob(id);
      if (!job) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({ error: `Job "${id}" not found` }),
            },
          ],
        };
      }

      const app = await deps.jobService.getApplication(id);

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({ job, application: app }, null, 2),
          },
        ],
      };
    }) satisfies ReadResourceTemplateCallback,
  );
}

// ── Applications ──

function registerApplicationResources(
  server: McpServer,
  deps: ResourceDependencies
): void {
  // All applications
  server.registerResource(
    "applications-list",
    "jobs://applications/list",
    {
      title: "All Applications",
      description:
        "Full application pipeline with job details for each application",
      mimeType: "application/json",
    } satisfies ResourceMetadata,
    (async (uri) => {
      const apps = await deps.jobService.listApplications();

      // Enrich with job details
      const jobsById = new Map(
        (
          await deps.jobService.getJobsByIds(apps.map((app) => app.jobId))
        ).map((job) => [job.id, job])
      );
      const enriched = apps.map((app) => {
        const job = jobsById.get(app.jobId);
        return {
          id: app.id,
          jobId: app.jobId,
          status: app.status,
          notes: app.notes,
          appliedAt: app.appliedAt,
          createdAt: app.createdAt,
          updatedAt: app.updatedAt,
          job: job
            ? {
                title: job.title,
                company: job.company,
                url: job.url,
                source: job.source,
              }
            : null,
        };
      });

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              { total: enriched.length, applications: enriched },
              null,
              2
            ),
          },
        ],
      };
    }) satisfies ReadResourceCallback,
  );

  // Applications by status
  server.registerResource(
    "applications-by-status",
    new ResourceTemplate("jobs://applications/by-status/{status}", {
      list: undefined,
    }),
    {
      title: "Applications by Status",
      description: "Applications filtered by their current pipeline status",
      mimeType: "application/json",
    } satisfies ResourceMetadata,
    (async (uri, variables) => {
      const status = Array.isArray(variables.status)
        ? variables.status[0]
        : variables.status;
      const validStatuses = [
        "saved",
        "applied",
        "interviewing",
        "offer",
        "rejected",
        "archived",
      ] as const;

      if (!status || !validStatuses.includes(status as typeof validStatuses[number])) {
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify({
                error: `Invalid status "${status}". Valid statuses: ${validStatuses.join(", ")}`,
              }),
            },
          ],
        };
      }

      const apps = await deps.jobService.listApplications(
        status as typeof validStatuses[number]
      );

      // Enrich with job details
      const jobsById = new Map(
        (
          await deps.jobService.getJobsByIds(apps.map((app) => app.jobId))
        ).map((job) => [job.id, job])
      );
      const enriched = apps.map((app) => {
        const job = jobsById.get(app.jobId);
        return {
          id: app.id,
          jobId: app.jobId,
          notes: app.notes,
          appliedAt: app.appliedAt,
          createdAt: app.createdAt,
          updatedAt: app.updatedAt,
          job: job
            ? {
                title: job.title,
                company: job.company,
                url: job.url,
                source: job.source,
              }
            : null,
        };
      });

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                status,
                total: enriched.length,
                applications: enriched,
              },
              null,
              2
            ),
          },
        ],
      };
    }) satisfies ReadResourceTemplateCallback,
  );
}

// ── Sources ──

function registerSourceResources(
  server: McpServer,
  deps: ResourceDependencies
): void {
  // All sources
  server.registerResource(
    "sources-list",
    "jobs://sources/list",
    {
      title: "Job Sources",
      description: "All configured job sources and their availability status",
      mimeType: "application/json",
    } satisfies ResourceMetadata,
    ((uri) => {
      const available = getAvailableSources(deps.sourceRegistry);
      const allSources = Array.from(deps.sourceRegistry.values());

      const sources = allSources.map((s) => ({
        name: s.name,
        label: s.label,
        requiresAuth: s.requiresAuth,
        available: s.available,
      }));

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(
              {
                total: allSources.length,
                available: available.length,
                unavailable: allSources.length - available.length,
                sources,
              },
              null,
              2
            ),
          },
        ],
      };
    }) satisfies ReadResourceCallback,
  );
}
