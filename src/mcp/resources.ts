import { McpServer, ResourceTemplate, UriTemplate } from "@modelcontextprotocol/server";
import type { ReadResourceCallback, ReadResourceTemplateCallback, ResourceMetadata, ListResourcesCallback } from "@modelcontextprotocol/server";
import type { JobSource } from "../sources/types.js";
import { getAvailableSources } from "../sources/index.js";
import { JobService } from "../services/jobService.js";
import { ApplicationStatusSchema } from "../types/job.js";
import type { Application, Job } from "../types/job.js";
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
): number {
  registerStatsResources(server, deps);
  registerSavedJobResources(server, deps);
  registerApplicationResources(server, deps);
  registerSourceResources(server, deps);

  const resourceCount = 6;
  logger.info(
    "resources",
    `Registered ${resourceCount} resources: stats/summary, saved/list, saved/{id}, applications/list, applications/by-status/{status}, sources/list`
  );
  return resourceCount;
}

/**
 * Run a resource build function and wrap its result (or error) in an MCP
 * content block, so every resource fails gracefully instead of throwing.
 */
async function toResourceResponse(
  uri: { href: string },
  build: () => Promise<unknown> | unknown
): Promise<{
  contents: Array<{ uri: string; mimeType: string; text: string }>;
}> {
  try {
    const payload = await build();
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(payload, null, 2),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("resources", `Failed to read resource ${uri.href}: ${message}`);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify({ error: message }),
        },
      ],
    };
  }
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
    (async (uri) =>
      toResourceResponse(uri, async () =>
        buildStatsSummary(deps.jobService)
      )) satisfies ReadResourceCallback,
  );
}

async function buildStatsSummary(
  jobService: JobService
): Promise<Record<string, unknown>> {
  const [stats, apps] = await Promise.all([
    jobService.getStats(),
    jobService.listApplications(),
  ]);

  // Count by status
  const byStatus: Record<string, number> = {};
  for (const app of apps) {
    byStatus[app.status] = (byStatus[app.status] || 0) + 1;
  }

  return {
    totalSavedJobs: stats.totalJobs,
    totalApplications: apps.length,
    bySource: stats.bySource,
    byStatus,
    remoteCount: stats.remoteCount,
    onSiteCount: stats.totalJobs - stats.remoteCount,
    jobsWithSalary: stats.jobsWithSalary,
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
    (async (uri) =>
      toResourceResponse(uri, async () => {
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
            savedAt: job.createdAt ?? null,
            applicationStatus: app?.status ?? null,
          };
        });

        return { total: result.total, jobs: enriched };
      })) satisfies ReadResourceCallback,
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
    (async (uri, variables) =>
      toResourceResponse(uri, async () => {
        const id = Array.isArray(variables.id) ? variables.id[0] : variables.id;
        if (!id) {
          return { error: "Missing job ID" };
        }

        const job = await deps.jobService.getJob(id);
        if (!job) {
          return { error: `Job "${id}" not found` };
        }

        const app = await deps.jobService.getApplication(id);
        return { job, application: app };
      })) satisfies ReadResourceTemplateCallback,
  );
}

// ── Applications ──

interface EnrichedApplication {
  id: string;
  jobId: string;
  status: Application["status"];
  notes: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  job: {
    title: string;
    company: string;
    url: string;
    source: string;
  } | null;
}

function enrichApplications(
  apps: Application[],
  jobsById: Map<string, Job>
): EnrichedApplication[] {
  return apps.map((app) => {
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
}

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
    (async (uri) =>
      toResourceResponse(uri, async () => {
        const apps = await deps.jobService.listApplications();

        // Enrich with job details
        const jobsById = new Map(
          (
            await deps.jobService.getJobsByIds(apps.map((app) => app.jobId))
          ).map((job) => [job.id, job])
        );
        const enriched = enrichApplications(apps, jobsById);

        return { total: enriched.length, applications: enriched };
      })) satisfies ReadResourceCallback,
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
    (async (uri, variables) =>
      toResourceResponse(uri, async () => {
        const status = Array.isArray(variables.status)
          ? variables.status[0]
          : variables.status;
        const validStatuses = ApplicationStatusSchema.options;

        const parsed = status ? ApplicationStatusSchema.safeParse(status) : null;
        if (!parsed || !parsed.success) {
          return {
            error: `Invalid status "${status}". Valid statuses: ${validStatuses.join(", ")}`,
          };
        }

        const apps = await deps.jobService.listApplications(parsed.data);

        // Enrich with job details
        const jobsById = new Map(
          (
            await deps.jobService.getJobsByIds(apps.map((app) => app.jobId))
          ).map((job) => [job.id, job])
        );
        const enriched = enrichApplications(apps, jobsById);

        return {
          status: parsed.data,
          total: enriched.length,
          applications: enriched,
        };
      })) satisfies ReadResourceTemplateCallback,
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
    (async (uri) =>
      toResourceResponse(uri, async () => {
        const available = getAvailableSources(deps.sourceRegistry);
        const allSources = Array.from(deps.sourceRegistry.values());

        const sources = allSources.map((s) => ({
          name: s.name,
          label: s.label,
          requiresAuth: s.requiresAuth,
          available: s.available,
        }));

        return {
          total: allSources.length,
          available: available.length,
          unavailable: allSources.length - available.length,
          sources,
        };
      })) satisfies ReadResourceCallback,
  );
}
