import { describe, it, expect, afterEach, vi } from "vitest";
import path from "node:path";

// NOTE: env.ts runs dotenv.config() at import time and reads process.env
// lazily inside loadConfig(), so we can stub env vars between calls.
import { loadConfig } from "../src/config/env.js";

const REQUIRED = {
  ADZUNA_APP_ID: "test_app_id",
  ADZUNA_APP_KEY: "test_app_key",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("loadConfig", () => {
  it("loads required Adzuna credentials", () => {
    vi.stubEnv("ADZUNA_APP_ID", REQUIRED.ADZUNA_APP_ID);
    vi.stubEnv("ADZUNA_APP_KEY", REQUIRED.ADZUNA_APP_KEY);
    const config = loadConfig();
    expect(config.ADZUNA_APP_ID).toBe("test_app_id");
    expect(config.ADZUNA_APP_KEY).toBe("test_app_key");
  });

  it("applies defaults for optional values", () => {
    vi.stubEnv("ADZUNA_APP_ID", REQUIRED.ADZUNA_APP_ID);
    vi.stubEnv("ADZUNA_APP_KEY", REQUIRED.ADZUNA_APP_KEY);
    vi.stubEnv("DEFAULT_COUNTRY", undefined);
    vi.stubEnv("DEDUPE_STRATEGY", undefined);
    vi.stubEnv("LOG_LEVEL", undefined);
    vi.stubEnv("DATABASE_PATH", undefined);
    const config = loadConfig();
    expect(config.DEFAULT_COUNTRY).toBe("us");
    expect(config.DEDUPE_STRATEGY).toBe("exact");
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.DATABASE_PATH).toBe(
      path.resolve(process.cwd(), "data/jobs.sqlite")
    );
  });

  it("reads DEDUPE_STRATEGY from the environment", () => {
    vi.stubEnv("ADZUNA_APP_ID", REQUIRED.ADZUNA_APP_ID);
    vi.stubEnv("ADZUNA_APP_KEY", REQUIRED.ADZUNA_APP_KEY);
    vi.stubEnv("DEDUPE_STRATEGY", "fuzzy");
    const config = loadConfig();
    expect(config.DEDUPE_STRATEGY).toBe("fuzzy");
  });

  it("rejects an invalid DEDUPE_STRATEGY value", () => {
    vi.stubEnv("ADZUNA_APP_ID", REQUIRED.ADZUNA_APP_ID);
    vi.stubEnv("ADZUNA_APP_KEY", REQUIRED.ADZUNA_APP_KEY);
    vi.stubEnv("DEDUPE_STRATEGY", "aggressive");

    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation((() => {
        throw new Error("process.exit called");
      }) as never);

    expect(() => loadConfig()).toThrow("process.exit called");
    expect(exitSpy).toHaveBeenCalledWith(1);
    exitSpy.mockRestore();
  });

  it("exits when required credentials are missing", () => {
    vi.stubEnv("ADZUNA_APP_ID", "");
    vi.stubEnv("ADZUNA_APP_KEY", "");

    const exitSpy = vi
      .spyOn(process, "exit")
      .mockImplementation((() => {
        throw new Error("process.exit called");
      }) as never);

    expect(() => loadConfig()).toThrow("process.exit called");
    exitSpy.mockRestore();
  });

  it("keeps absolute DATABASE_PATH unchanged", () => {
    vi.stubEnv("ADZUNA_APP_ID", REQUIRED.ADZUNA_APP_ID);
    vi.stubEnv("ADZUNA_APP_KEY", REQUIRED.ADZUNA_APP_KEY);
    vi.stubEnv("DATABASE_PATH", "/custom/data/db.sqlite");
    const config = loadConfig();
    expect(config.DATABASE_PATH).toBe("/custom/data/db.sqlite");
  });
});
