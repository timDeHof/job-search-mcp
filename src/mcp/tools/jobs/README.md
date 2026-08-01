# Jobs Tools

4 MCP tools for searching, fetching, saving, and listing job listings.

## Files

| File | Export | Description |
|---|---|---|
| `index.ts` | `registerJobsTools(server, deps)` | Barrel export — registers all job tools |
| `searchJobs.ts` | `registerSearchJobsTool(server, sourceRegistry, dedupeService, scoringService)` | Search across all configured sources with dedup + relevance scoring |
| `getJobDetails.ts` | `registerGetJobDetailsTool(server, sourceRegistry)` | Fetch full details for a specific job from its source |
| `saveJob.ts` | `registerSaveJobTool(server, jobService)` | Save a job listing to the local database |
| `listSavedJobs.ts` | `registerListSavedJobsTool(server, jobService)` | List saved jobs with optional status filtering and pagination |

## Dependencies

```typescript
interface JobsToolDependencies {
  sourceRegistry: Map<string, JobSource>;  // from sources/index.ts
  jobService: JobService;                   // from services/jobService.ts
  dedupeService: DedupeService;             // from services/dedupeService.ts
  scoringService: ScoringService;           // from services/scoringService.ts
}
```

## Pattern

Each tool file:
1. Imports `McpServer` from `@modelcontextprotocol/server` and `z` from `zod/v4`
2. Defines a Zod schema for input validation
3. Exports a `register*Tool` function that calls `server.registerTool()`
4. Uses `server.registerTool()` with the tool name, Zod schema, and handler callback

Tools that call external APIs (`searchJobs`, `getJobDetails`) receive the `sourceRegistry`. Tools that operate on the local database (`saveJob`, `listSavedJobs`) receive `jobService`. `searchJobs` additionally receives the `dedupeService` (strategy configured via `DEDUPE_STRATEGY` env var) to collapse duplicates across sources and the `scoringService` to rank results by relevance.
