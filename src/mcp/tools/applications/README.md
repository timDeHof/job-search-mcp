# Application Tools

1 MCP tool for tracking job application pipeline progress.

## Files

| File | Export | Description |
|---|---|---|
| `index.ts` | `registerApplicationTools(server, deps)` | Barrel export — registers the application tool |
| `updateApplicationStatus.ts` | `registerUpdateApplicationStatusTool(server, jobService)` | Update application status (saved → applied → interviewing → offer → rejected → archived) |

## Dependencies

```typescript
interface ApplicationToolDependencies {
  jobService: JobService;  // from services/jobService.ts
}
```

## Pipeline Statuses

`saved` → `applied` → `interviewing` → `offer` → `rejected` / `archived`

The tool accepts any valid status as a direct set — it does not enforce ordering. Use this to:
- Mark jobs as applied after submitting an application
- Move to interviewing after scheduling an interview
- Track offers, rejections, or archive stale leads

## Related

The applications pipeline is also exposed as MCP resources in `src/mcp/resources.ts`:
- `jobs://applications/list` — all applications with job details
- `jobs://applications/by-status/{status}` — filtered by pipeline stage
