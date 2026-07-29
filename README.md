# job-search-mcp

A modular, extensible MCP (Model Context Protocol) server for searching, saving, and tracking job listings across multiple sources. Built with TypeScript, Drizzle ORM, and SQLite.

## Features

- **Multi-source job search** — Aggregate results from Adzuna and Remotive APIs with a unified interface. Stub patterns for Indeed and LinkedIn provide a template for adding more sources.
- **Local persistence** — Save jobs to a local SQLite database via Drizzle ORM with automatic deduplication.
- **Application tracking** — Track jobs through your pipeline: saved → applied → interviewing → offer → rejected → archived.
- **Smart scoring** — Results are scored and ranked by relevance to your search query based on title, company, description, location, remote-friendliness, salary, and recency.
- **Deduplication** — Configurable dedup strategies (exact, fuzzy, none) to remove duplicate listings across sources.
- **MCP-compatible** — Exposes all functionality as MCP tools consumable by any MCP host (Claude, VS Code, etc.).
- **Docker support** — Multi-stage Docker build for easy deployment.

## MCP Tools

| Tool | Description |
|---|---|
| `search_jobs` | Search across all configured job sources with optional dedup and relevance scoring |
| `get_job_details` | Fetch full details for a specific job listing from its source |
| `save_job` | Save a job to the local database |
| `list_saved_jobs` | List saved jobs with optional status filtering (saved/applied/interviewing/offer/rejected/archived) |
| `update_application_status` | Update the application status of a saved job |

## Architecture

```
src/
├── config/          # Environment configuration with Zod validation
│   └── env.ts
├── db/              # Database layer (Drizzle ORM + better-sqlite3)
│   ├── client.ts
│   └── schema.ts
├── mcp/
│   ├── server.ts    # MCP server factory
│   └── tools/       # Individual MCP tool implementations
│       ├── searchJobs.ts
│       ├── getJobDetails.ts
│       ├── saveJob.ts
│       ├── listSavedJobs.ts
│       └── updateApplicationStatus.ts
├── services/        # Business logic layer
│   ├── jobService.ts
│   ├── dedupeService.ts
│   └── scoringService.ts
├── sources/         # Job source adapters (plugin pattern)
│   ├── types.ts     # JobSource interface
│   ├── index.ts     # Source registry
│   ├── adzuna.ts
│   ├── remotive.ts
│   ├── indeed.ts    # Stub — ready for implementation
│   └── linkedin.ts  # Stub — ready for implementation
├── types/           # Domain types
│   └── job.ts
├── utils/           # Shared utilities
│   ├── logger.ts
│   └── normalize.ts
└── index.ts         # Entry point
```

### Data Flow

```
MCP Host (Claude, etc.)
    │
    ▼
src/index.ts ──→ loadConfig() ──→ initDatabase()
    │                                    │
    │                                    ▼
    │                              src/services/*
    │                              src/sources/*
    │
    ▼
src/mcp/server.ts ──→ 5 tool handlers
    │
    ├── search_jobs  → sources (parallel) → dedupe → score → return
    ├── get_job_details → single source lookup
    ├── save_job → jobService.saveJob()
    ├── list_saved_jobs → jobService.searchLocal()
    └── update_application_status → jobService.saveApplication()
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

```env
# Required: Adzuna API credentials
ADZUNA_APP_ID=your_app_id_here
ADZUNA_APP_KEY=your_app_key_here

# Optional: Default search country (default: "us")
DEFAULT_COUNTRY=us

# Optional: Database path (default: "./data/jobs.sqlite")
# DATABASE_PATH=./data/jobs.sqlite

# Optional: Log level (default: "info")
# LOG_LEVEL=info
```

## Usage

### Development

```bash
# Start the MCP server in development mode
pnpm dev

# Run the test suite
pnpm test

# Watch mode for tests
pnpm test:watch
```

### Production

```bash
# Build TypeScript
pnpm build

# Start the compiled server
pnpm start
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

### MCP Host Configuration

To use this server with an MCP host (Claude Desktop, VS Code, etc.), add it to your MCP configuration:

**Claude Desktop (`claude_desktop_config.json`):**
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

## Project Scripts

| Script | Description |
|---|---|
| `pnpm build` | Compile TypeScript to `dist/` |
| `pnpm dev` | Run with `tsx` for development |
| `pnpm start` | Run compiled production build |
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
- Schema is defined in `src/db/schema.ts` with two tables:
  - **`jobs`** — Normalized job listings with indices on title, company, and source
  - **`applications`** — Application tracking records with foreign key to jobs and cascade delete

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

## License

MIT — see LICENSE for details.

## Author

Tim DeHof
