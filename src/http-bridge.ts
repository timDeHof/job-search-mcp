/**
 * HTTP bridge for the job-search MCP server.
 *
 * Wraps the stdio-based McpServer as an HTTP endpoint using the MCP SDK v2's
 * WebStandardStreamableHTTPServerTransport. Accepts POST requests at /mcp
 * containing JSON-RPC messages and returns JSON-RPC responses.
 *
 * Designed for MCP clients that only support HTTP transport (Manus, custom
 * connectors, hosted deployments). For stdio-based clients (Claude Desktop,
 * Claude Code, OpenCode, Cursor), use dist/index.js directly.
 *
 * Usage:
 *   pnpm serve:http       # development
 *   node dist/http-bridge.js  # production (after pnpm build)
 *
 * Or with Docker:
 *   docker run -p 3456:3456 -e ADZUNA_APP_ID=... -e ADZUNA_APP_KEY=... job-search-mcp
 */

import http from "node:http";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import type { EnvConfig } from "./config/env.js";
import { loadConfig } from "./config/env.js";
import { createSourceRegistry } from "./sources/index.js";
import { JobService } from "./services/jobService.js";
import { DedupeService } from "./services/dedupeService.js";
import { ScoringService } from "./services/scoringService.js";
import { initDatabase, closeDatabase } from "./db/client.js";
import { logger, setLogLevel } from "./utils/logger.js";

import { registerSearchJobsTool } from "./mcp/tools/searchJobs.js";
import { registerGetJobDetailsTool } from "./mcp/tools/getJobDetails.js";
import { registerSaveJobTool } from "./mcp/tools/saveJob.js";
import { registerListSavedJobsTool } from "./mcp/tools/listSavedJobs.js";
import { registerUpdateApplicationStatusTool } from "./mcp/tools/updateApplicationStatus.js";

// ── Bootstrap ──

const config: EnvConfig = loadConfig();
setLogLevel(config.LOG_LEVEL);
logger.info("http-bridge", "Job Search MCP Server (HTTP mode) starting");

initDatabase(config.DATABASE_PATH);
logger.info("http-bridge", "Database initialized");

const jobService = new JobService();
const dedupeService = new DedupeService("exact");
const scoringService = new ScoringService();
const sourceRegistry = createSourceRegistry(config);

// Log available sources
const availableSources = Array.from(sourceRegistry.values())
  .filter((s) => s.available)
  .map((s) => s.name);
logger.info("http-bridge", `Available sources: ${availableSources.join(", ") || "none"}`);

if (availableSources.length === 0) {
  logger.warn(
    "http-bridge",
    "No job sources are available. Check your .env file for API credentials."
  );
}

// ── Create MCP server and register tools ──

const mcpServer = new McpServer({
  name: "job-search-server",
  version: "1.0.0",
});

registerSearchJobsTool(mcpServer, sourceRegistry);
registerGetJobDetailsTool(mcpServer, sourceRegistry);
registerSaveJobTool(mcpServer, jobService);
registerListSavedJobsTool(mcpServer, jobService);
registerUpdateApplicationStatusTool(mcpServer, jobService);

logger.info(
  "http-bridge",
  "MCP server configured with tools: search_jobs, get_job_details, save_job, list_saved_jobs, update_application_status"
);

// ── HTTP transport ──

const transport = new WebStandardStreamableHTTPServerTransport({
  sessionIdGenerator: () => crypto.randomUUID(),
});

await mcpServer.connect(transport);

// ── HTTP server ──

const PORT = parseInt(process.env.PORT || "3456", 10);

const httpServer = http.createServer(async (nodeReq, nodeRes) => {
  // Health check
  if (nodeReq.method === "GET" && nodeReq.url === "/health") {
    nodeRes.writeHead(200, { "Content-Type": "application/json" });
    nodeRes.end(JSON.stringify({ status: "ok" }));
    return;
  }

  // Only accept POST at /mcp
  if (nodeReq.method !== "POST" || nodeReq.url !== "/mcp") {
    nodeRes.writeHead(405, { "Content-Type": "application/json" });
    nodeRes.end(JSON.stringify({ error: "Method not allowed. Use POST /mcp" }));
    return;
  }

  try {
    // Collect the request body
    const chunks: Buffer[] = [];
    for await (const chunk of nodeReq) {
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks).toString("utf-8");

    // Log incoming request details
    logger.debug("http-bridge", `Incoming request: ${nodeReq.method} ${nodeReq.url}`);
    if (body) {
      logger.debug("http-bridge", `Body: ${body.slice(0, 500)}`);
    }

    // Build Web Standard Request from the Node.js IncomingMessage
    const headers: Record<string, string> = {};
    for (let i = 0; i < nodeReq.rawHeaders.length; i += 2) {
      headers[nodeReq.rawHeaders[i].toLowerCase()] = nodeReq.rawHeaders[i + 1];
    }

    logger.debug("http-bridge", `Headers: ${JSON.stringify(headers)}`);

    const webReq = new Request(`http://localhost:${PORT}/mcp`, {
      method: "POST",
      headers,
      body,
    });

    // Let the transport handle the request
    const webRes = await transport.handleRequest(webReq);

    logger.debug("http-bridge", `Response status: ${webRes.status}`);
    logger.debug("http-bridge", `Response headers: ${JSON.stringify(Object.fromEntries(webRes.headers))}`);

    // Stream the Web Response back to the Node.js response
    nodeRes.writeHead(webRes.status, Object.fromEntries(webRes.headers));

    if (webRes.body) {
      const reader = webRes.body.getReader();
      const responseChunks: string[] = [];
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          responseChunks.push(new TextDecoder().decode(value));
          nodeRes.write(value);
        }
      } finally {
        reader.releaseLock();
      }
      logger.debug("http-bridge", `Response body: ${responseChunks.join("").slice(0, 500)}`);
    }

    nodeRes.end();
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    logger.error("http-bridge", `Request error: ${message}`);

    if (!nodeRes.headersSent) {
      nodeRes.writeHead(500, { "Content-Type": "application/json" });
      nodeRes.end(JSON.stringify({ error: "Internal server error" }));
    }
  }
});

// ── Shutdown handling ──

function shutdown(): void {
  logger.info("http-bridge", "Shutting down...");
  closeDatabase();
  httpServer.close(() => {
    process.exit(0);
  });
  // Force exit if graceful shutdown takes too long
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

httpServer.listen(PORT, () => {
  logger.info("http-bridge", `HTTP server listening on http://localhost:${PORT}/mcp`);
  logger.info("http-bridge", `Health check at http://localhost:${PORT}/health`);
});
