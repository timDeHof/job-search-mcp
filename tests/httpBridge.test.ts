import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

// http-bridge.ts starts the server at import time, so each test drives a
// real child process over HTTP instead of importing the module.

const TOKEN = "test-only-token-".padEnd(48, "x");

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "http-bridge-test", version: "0.0.0" },
  },
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

function startBridge(port: number, dbDir: string, token: string): ChildProcess {
  return spawn(process.execPath, ["--import", "tsx", "src/http-bridge.ts"], {
    env: {
      ...process.env,
      PORT: String(port),
      ADZUNA_APP_ID: "test_app_id",
      ADZUNA_APP_KEY: "test_app_key",
      DATABASE_PATH: path.join(dbDir, "jobs.sqlite"),
      LOG_LEVEL: "error",
      // Set explicitly, even when empty, so a local .env cannot supply it.
      MCP_AUTH_TOKEN: token,
    },
    stdio: "ignore",
  });
}

async function waitForHealth(port: number): Promise<"started"> {
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return "started";
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function postInitialize(port: number, authorization?: string): Promise<Response> {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(authorization ? { authorization } : {}),
    },
    body: INITIALIZE,
  });
  await res.body?.cancel();
  return res;
}

describe("http-bridge authentication", () => {
  let dbDir: string;
  let port: number;
  let bridge: ChildProcess;

  beforeAll(async () => {
    dbDir = mkdtempSync(path.join(os.tmpdir(), "job-search-mcp-test-"));
    port = await freePort();
    bridge = startBridge(port, dbDir, TOKEN);
    await waitForHealth(port);
  }, 20_000);

  afterAll(() => {
    bridge?.kill();
    rmSync(dbDir, { recursive: true, force: true });
  });

  it("answers /health without a token", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(res.status).toBe(200);
  });

  it("rejects POST /mcp without a token", async () => {
    const res = await postInitialize(port);
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toBe("Bearer");
  });

  it("rejects POST /mcp with a wrong token", async () => {
    const res = await postInitialize(port, `Bearer ${TOKEN}-wrong`);
    expect(res.status).toBe(401);
  });

  it("rejects a token sent in the query string", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/mcp?token=${TOKEN}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: INITIALIZE,
    });
    await res.body?.cancel();
    expect(res.status).not.toBe(200);
  });

  // Last: the bridge shares one transport, which accepts a single initialize.
  it("accepts POST /mcp with the correct token", async () => {
    const res = await postInitialize(port, `Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
  });
});

describe("http-bridge startup", () => {
  it("refuses to start without MCP_AUTH_TOKEN", async () => {
    const dbDir = mkdtempSync(path.join(os.tmpdir(), "job-search-mcp-test-"));
    const port = await freePort();
    const bridge = startBridge(port, dbDir, "");
    try {
      const outcome = await Promise.race([
        once(bridge, "exit").then(([code]) => code as number | null),
        waitForHealth(port),
      ]);
      expect(outcome).toBe(1);
    } finally {
      bridge.kill();
      rmSync(dbDir, { recursive: true, force: true });
    }
  }, 20_000);
});
