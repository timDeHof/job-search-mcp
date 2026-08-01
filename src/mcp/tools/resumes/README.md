# Resume Tools

5 MCP tools for storing, analyzing, tailoring, and generating cover letters from resumes.

## Files

| File | Export | Description |
|---|---|---|
| `index.ts` | `registerResumeTools(server, deps)` | Barrel export — registers all resume tools |
| `storeResume.ts` | `registerStoreResumeTool(server, resumeService)` | Store or update a resume by name |
| `getResume.ts` | `registerGetResumeTool(server, resumeService)` | Retrieve a stored resume by name |
| `analyzeResume.ts` | `registerAnalyzeResumeTool(server, resumeService)` | Run gap analysis against a job description (keyword match, domain alignment, ATS risks, seniority signals) |
| `tailorResume.ts` | `registerTailorResumeTool(server, resumeService)` | Template-based rewrite weaving JD keywords into the resume |
| `generateCoverLetter.ts` | `registerGenerateCoverLetterTool(server, resumeService, jobService)` | Template-based cover letter composition (3 tones) |

## Dependencies

```typescript
interface ResumeToolDependencies {
  resumeService: ResumeService;  // from services/resumeService.ts
  jobService: JobService;         // from services/jobService.ts
}
```

## Analysis

`analyze_resume` is rule-based (no LLM dependency). It scores the resume across 6 dimensions:

| Dimension | Weight | What it checks |
|---|---|---|
| Years of experience | 20% | Does resume meet the JD's years requirement? |
| Domain alignment | 20% | Industry/domain term overlap |
| Senior language | 15% | Senior-level signals (lead, owned, strategy, etc.) |
| Career narrative | 15% | Structure, metrics, section count |
| Keyword density | 15% | JD required keyword coverage |
| Formatting | 15% | ATS compatibility (special chars, tables, images) |

The scorer computes an overall 0-100 match score plus sub-scores. It also detects missing keywords (required vs preferred), ATS parsing risks, and seniority level.

## Tailoring

`tailor_resume` is template-based — it weaves missing keywords into the summary section, reorders experience bullets to prioritize JD-relevant items, and restructures the skills section. It does not use an LLM.

## Cover Letters

`generate_cover_letter` composes from templates with three tone options: professional, enthusiastic, concise. It extracts alignment points from the resume analysis (years, seniority, top skills, domain match) and fills template placeholders.
