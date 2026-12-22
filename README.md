# job-search-mcp

A modular, extensible MCP (Model Context Protocol) server for searching, saving, and tracking job listings across multiple sources. Built with TypeScript, Drizzle ORM, and SQLite.

## Features

- **Multi-source job search** — Aggregate results from seven sources (Adzuna, Remotive, Remote OK, Greenhouse, Lever, We Work Remotely, and Jobicy) with a unified interface. Stub patterns for Indeed and LinkedIn provide a template for adding more sources.
- **Local persistence** — Save jobs to a local SQLite database via Drizzle ORM with automatic deduplication.
- **Application tracking** — Track jobs through your pipeline: saved → applied → interviewing → offer → rejected → archived.
- **Smart scoring** — Results are scored and ranked by relevance to your search query based on title, company, description, location, remote-friendliness, salary, and recency.
- **Deduplication** — Configurable dedup strategies (exact, fuzzy, none) to remove duplicate listings across sources.
- **Resume analysis & tailoring** — Rule-based gap analysis (keyword match, domain alignment, ATS risk detection, seniority signals), template-based resume rewriting, and cover letter generation (3 tones).
- **MCP Resources** — 6 read-only endpoints exposing stats, saved jobs, applications pipeline, and source health as MCP resources.
- **HTTP + stdio transport** — Supports both stdio (Claude Desktop, OpenCode, VS Code) and HTTP (Manus, custom connectors, hosted deployments).
- **Docker support** — Multi-stage Docker build for easy deployment.
- **Fly.io ready** — `fly.toml` and GitHub Actions workflow included for one-command deployment.

## MCP Tools

| Domain | Tool | Description |
|---|---|---|
| **Jobs** | `search_jobs` | Search across all configured job sources with dedup and relevance scoring |
| | `get_job_details` | Fetch full details for a specific job listing from its source |
| | `save_job` | Save a job to the local database |
| | `list_saved_jobs` | List saved jobs with optional status filtering |
| **Applications** | `update_application_status` | Track pipeline: saved → applied → interviewing → offer → rejected → archived |
| **Resumes** | `store_resume` | Store or update a resume by name |
| | `get_resume` | Retrieve a stored resume |
| | `analyze_resume` | Gap analysis against a job: keyword match, domain alignment, ATS risks, seniority signals |
| | `tailor_resume` | Template-based rewriting — weave keywords into summary, reorder bullets, prioritize skills |
| | `generate_cover_letter` | Generate a cover letter from resume alignment with a job (professional / enthusiastic / concise) |

## MCP Resources

Resources provide read-only views of the server's data via MCP's resource protocol:

| Resource URI | Description |
|---|---|
| `jobs://stats/summary` | Aggregate statistics: total saved, by source, by status, remote/onsite count, salary coverage |
| `jobs://saved/list` | All saved jobs enriched with application status |
| `jobs://saved/{id}` | Single job with full details + application info |
| `jobs://applications/list` | Full application pipeline with job details |
| `jobs://applications/by-status/{status}` | Applications filtered by pipeline stage (saved/applied/interviewing/offer/rejected/archived) |
| `jobs://sources/list` | Configured sources and their availability |

## Architecture

```
src/
├── config/          # Environment configuration with Zod validation
│   └── env.ts
├── db/              # Database layer (Drizzle ORM + better-sqlite3)
│   ├── client.ts    # Init, get, close — auto-creates tables on first run
│   └── schema.ts    # jobs, resumes, applications tables
├── mcp/
│   ├── server.ts    # MCP server factory — wires all tools + resources
│   ├── resources.ts # 6 read-only MCP resources (stats, jobs, apps, sources)
│   └── tools/
│       ├── jobs/          # 4 job tools
│       ├── applications/  # 1 application tracking tool
│       └── resumes/       # 5 resume analysis tools
├── services/        # Business logic layer
│   ├── jobService.ts
│   ├── resumeService.ts   # CRUD + rule-based analysis (keyword extraction, scoring, ATS checks)
│   ├── dedupeService.ts
│   └── scoringService.ts
├── sources/         # Job source adapters (plugin pattern)
│   ├── types.ts     # JobSource interface
│   ├── index.ts     # Source registry factory
│   ├── shared.ts    # Keyword filter, sort and limit for sources without a search endpoint
│   ├── adzuna.ts
│   ├── remotive.ts
│   ├── remoteok.ts
│   ├── greenhouse.ts
│   ├── lever.ts
│   ├── weworkremotely.ts
│   ├── jobicy.ts
│   ├── indeed.ts    # Stub — ready for implementation
│   └── linkedin.ts  # Stub — ready for implementation
├── types/           # Domain types
│   └── job.ts
├── utils/           # Shared utilities
│   ├── logger.ts
│   └── normalize.ts
├── index.ts         # Stdio entry point
└── http-bridge.ts   # HTTP transport entry point
```

### Data Flow

Two transport paths share the same services and MCP server factory:

```
stdio MCP Host (Claude Desktop, OpenCode, VS Code)
    │
    ▼
src/index.ts ──────┐
                   │
HTTP MCP Host (Manus, custom connectors)
    │
    ▼
src/http-bridge.ts ────┐
                       │
                       ▼
                loadConfig() ──→ initDatabase()
                       │               │
                       │               ▼
                       │         src/services/*
                       │         src/sources/*
                       │
                       ▼
        src/mcp/server.ts (createMcpServer)
                       │
             ┌─────────┼─────────┐
             ▼         ▼         ▼
           jobs     apps      resumes
        4 tools    1 tool    5 tools
             └─────────┬─────────┘
                       ▼
             6 resource endpoints
                       │
    ├── Jobs:      search_jobs → sources (parallel) → dedupe → score → return
    │              get_job_details → single source lookup
    │              save_job → jobService.saveJob()
    │              list_saved_jobs → jobService.searchLocal()
    ├── Apps:      update_application_status → jobService.saveApplication()
    └── Resumes:   store/get → resumeService
                   analyze → resumeService.analyzeResume() (rule-based)
                   tailor → template-based rewrite
                   generate_cover_letter → template-based composition
```

## Prerequisites

- **Node.js** >= 18
- **pnpm** >= 9 (install with `corepack enable && corepack prepare pnpm@latest --activate`)
- An **Adzuna API key** (free tier available at [developer.adzuna.com](https://developer.adzuna.com/))

## Installation

```bash
# Clone the repository
git clone <repo-url>
cd job-search-mcp

# Install dependencies
pnpm install

# Copy the environment template
cp .env.example .env

# Edit .env with your API credentials
# (see Configuration section below)
```

## Configuration

Copy `.env.example` to `.env` and fill in the required values:

| Variable | Required | Default | Description |
|---|---|---|---|
| `ADZUNA_APP_ID` | Yes | — | Adzuna API application ID |
| `ADZUNA_APP_KEY` | Yes | — | Adzuna API key |
| `MCP_AUTH_TOKEN` | HTTP mode only | — | Bearer token for `http-bridge`, at least 32 characters |
| `DATABASE_PATH` | No | `./data/jobs.sqlite` | SQLite database path |
| `DEFAULT_COUNTRY` | No | `us` | Default country for job searches |
| `DEDUPE_STRATEGY` | No | `exact` | Duplicate detection: `exact`, `fuzzy`, or `none` |
| `LOG_LEVEL` | No | `info` | Log level: debug, info, warn, error |

```env
# Required: Adzuna API credentials
ADZUNA_APP_ID=your_app_id_here
ADZUNA_APP_KEY=your_app_key_here

# Optional: Default search country (default: "us")
DEFAULT_COUNTRY=us

# Optional: Duplicate detection strategy (default: "exact")
# exact = title + company, fuzzy = title similarity + normalized company + location, none = keep all
# DEDUPE_STRATEGY=exact

# Optional: Database path (default: "./data/jobs.sqlite")
# DATABASE_PATH=./data/jobs.sqlite

# Optional: Log level (default: "info")
# LOG_LEVEL=info
```

## Usage

### Development

```bash
# Start the MCP server in stdio mode (Claude Desktop, OpenCode, etc.)
pnpm dev

# Start the MCP server in HTTP mode (Manus, custom connectors)
pnpm dev:http

# Run the test suite
pnpm test

# Watch mode for tests
pnpm test:watch
```

### Production

```bash
# Build TypeScript
pnpm build

# Start stdio mode (compiled)
pnpm start

# Start HTTP mode (compiled)
pnpm start:http

# HTTP server listens on http://localhost:3456/mcp
# Health check at http://localhost:3456/health
```

### CLI Sync Script

The `sync-jobs` script runs a one-off search and saves results directly to the database:

```bash
pnpm sync --query "software engineer" --location "remote" --sources adzuna,remotive
```

### MCP Inspector

Use the MCP inspector to test tools interactively:

```bash
pnpm inspector
```

### Docker

**Stdio mode:**
```bash
# Build the image
docker build -t job-search-mcp .

# Run with environment variables
docker run -i --init \
  -e ADZUNA_APP_ID=your_id \
  -e ADZUNA_APP_KEY=your_key \
  -v "$(pwd)/data:/app/data" \
  job-search-mcp
```

The `-i` flag is required for stdio-based MCP communication. Mount `/app/data` to persist the SQLite database outside the container.

**HTTP mode:**
```bash
docker run -d --init --name job-search-mcp \
  -p 3456:3456 \
  -e ADZUNA_APP_ID=your_id \
  -e ADZUNA_APP_KEY=your_key \
  -e MCP_AUTH_TOKEN=your_token \
  -e PORT=3456 \
  -v "$(pwd)/data:/app/data" \
  job-search-mcp \
  node dist/http-bridge.js
```

Mount `/app/data` to persist the SQLite database outside the container.

HTTP mode refuses to start without `MCP_AUTH_TOKEN` (at least 32 characters, for example from `openssl rand -hex 32`). Every request except `GET /health` must send `Authorization: Bearer <token>`.

### Fly.io

```bash
# Deploy to Fly.io using the included fly.toml
fly launch --copy-config

# Set required secrets before the first deploy
fly secrets set ADZUNA_APP_ID=your_id ADZUNA_APP_KEY=your_key MCP_AUTH_TOKEN=your_token

fly deploy
```

The GitHub Actions workflow in `.github/workflows/fly-deploy.yml` automatically deploys on pushes to the main branch.

### MCP Host Configuration

**Stdio (Claude Desktop, VS Code, OpenCode):**
```json
{
  "mcpServers": {
    "job-search": {
      "command": "node",
      "args": ["/path/to/job-search-mcp/dist/index.js"],
      "env": {
        "ADZUNA_APP_ID": "your_app_id",
        "ADZUNA_APP_KEY": "your_app_key"
      }
    }
  }
}
```

**HTTP (hosted deployment):**
```json
{
  "mcpServers": {
    "job-search": {
      "url": "https://your-app.fly.dev/mcp",
      "headers": {
        "Authorization": "Bearer your_token"
      }
    }
  }
}
```

## Project Scripts

| Script | Description |
|---|---|
| `pnpm build` | Compile TypeScript to `dist/` |
| `pnpm dev` | Run stdio mode with `tsx` for development |
| `pnpm dev:http` | Run HTTP mode with `tsx` for development |
| `pnpm start` | Run compiled stdio production build |
| `pnpm start:http` | Run compiled HTTP production build |
| `pnpm test` | Run all tests with Vitest |
| `pnpm test:watch` | Run tests in watch mode |
| `pnpm sync` | CLI sync script (`--query "..." --sources ...`) |
| `pnpm inspector` | Launch MCP inspector UI |
| `pnpm db:generate` | Generate Drizzle SQL migrations |
| `pnpm db:push` | Push schema changes to database |
| `pnpm db:studio` | Open Drizzle Studio (GUI database browser) |

## Database

The project uses **SQLite** via `better-sqlite3` with **Drizzle ORM**.

- Database file: `./data/jobs.sqlite` (configurable via `DATABASE_PATH`)
- Tables are auto-created on first run (`CREATE TABLE IF NOT EXISTS`)
- Schema is defined in `src/db/schema.ts` with three tables:
  - **`jobs`** — Normalized job listings with indices on title, company, and source
  - **`applications`** — Application tracking records with foreign key to jobs and cascade delete
  - **`resumes`** — Stored resume content indexed by name

## Adding a New Job Source

The source system uses a plugin pattern. To add a new source:

1. Create `src/sources/your-source.ts` implementing the `JobSource` interface from `src/sources/types.ts`:

```typescript
import type { JobSource, Job } from "./types.js";

export function createYourSource(config: YourConfig): JobSource {
  return {
    name: "your-source",
    available: true, // false if credentials are missing
    async search(params): Promise<Job[]> {
      // Fetch and normalize jobs from the API
    },
    async getDetails(id: string): Promise<Job | null> {
      // Fetch a single job's full details
    },
  };
}
```

2. Register it in `src/sources/index.ts` by adding it to the `sources` array in `createSourceRegistry()`.

That's it — your source is automatically available to all MCP tools.

## Testing

Tests are written with [Vitest](https://vitest.dev/) and live in the `tests/` directory:

```bash
pnpm test        # Run all tests
pnpm test:watch  # Watch mode
```

### Test Coverage

| Test file | Coverage |
|---|---|
| `tests/dedupeService.test.ts` | Dedup strategies (exact, none), case-insensitivity, empty input, boundary cases |
| `tests/jobService.test.ts` | Job save/retrieve from database |

## Tool Reference

### search_jobs

Search for jobs across all configured sources.

**Input:**
- `query` (string, required) — Search terms
- `location` (string, optional) — Location filter
- `sources` (string, optional) — Comma-separated source names (e.g., "adzuna,remotive")
- `remoteOnly` (boolean, optional) — Filter to remote positions only
- `dedupeStrategy` (enum: "exact" | "fuzzy" | "none", optional) — Deduplication strategy (default: "exact")
- `maxResults` (number, optional) — Max results per source (default: 25)

**Output:** Array of scored job listings with relevance scores.

### get_job_details

Get full details for a specific job.

**Input:**
- `source` (string, required) — Source name
- `id` (string, required) — Job ID from the source

**Output:** Full job details including complete description.

### save_job

Save a job listing to the local database.

**Input:**
- `job` (object, required) — The job object to save

**Output:** The saved job record with timestamps.

### list_saved_jobs

List previously saved jobs from the database.

**Input:**
- `status` (string, optional) — Filter by application status
- `limit` (number, optional) — Max results (default: 50)
- `offset` (number, optional) — Pagination offset

**Output:** Array of saved jobs, enriched with application status.

### update_application_status

Update the application tracking status for a saved job.

**Input:**
- `jobId` (string, required) — The job's unique ID
- `status` (enum: "saved" | "applied" | "interviewing" | "offer" | "rejected" | "archived", required)
- `notes` (string, optional) — Application notes

**Output:** The updated application record.

### store_resume

Store or update a resume.

**Input:**
- `content` (string, required) — Full resume text
- `name` (string, optional) — Resume name (default: "default")

**Output:** The stored resume record with timestamps.

### get_resume

Retrieve a stored resume.

**Input:**
- `name` (string, optional) — Resume name (default: "default")

**Output:** Resume content with timestamps, or null if not found.

### analyze_resume

Run a gap analysis of a resume against a job description.

Analysis covers six dimensions, each scored 0-100:
- **Years of experience** — Does the resume meet the JD's years requirement?
- **Domain alignment** — How many industry/domain terms in the JD appear in the resume?
- **Senior language** — Does the resume use senior-level signals (lead, owned, designed, strategy)?
- **Career narrative** — Is the resume well-structured with sections, metrics, and progression?
- **Keyword density** — What percentage of JD-required keywords are present in the resume?
- **Formatting** — ATS-friendly? Checks for special characters, tables, images, pipe layouts.

Also detects:
- Missing keywords (required vs preferred)
- Weak alignment areas
- ATS parsing risks
- Seniority level (junior / mid-level / senior)

**Input:**
- `resumeContent` (string, required) — The resume text to analyze
- `jobId` (string, required) — The job ID from a saved job listing

**Output:** Detailed analysis report with scores, missing keywords, ATS risks, and recommendations.

### tailor_resume

Rewrite a resume to better match a job description.

Template-based approach: weaves missing keywords into the summary, reorders experience bullets to favor JD-relevant items, and adjusts the skills section to prioritize matching technologies.

**Input:**
- `resumeName` (string, optional) — Resume to use (default: "default")
- `jobId` (string, required) — Target job ID
- `format` (enum: "markdown" | "plain", optional) — Output format (default: "markdown")

**Output:** Tailored resume text with placeholders for name/contact info.

### generate_cover_letter

Generate a cover letter from a resume's alignment with a job.

**Input:**
- `resumeName` (string, optional) — Resume to use (default: "default")
- `jobId` (string, required) — Target job ID
- `tone` (enum: "professional" | "enthusiastic" | "concise", optional) — Tone (default: "professional")
- `format` (enum: "markdown" | "plain", optional) — Output format (default: "markdown")

**Output:** A complete cover letter ready for review.

## License

MIT — see LICENSE for details.

## Author

Tim DeHof
