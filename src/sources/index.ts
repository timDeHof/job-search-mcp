import type { EnvConfig } from "../config/env.js";
import type { JobSource } from "./types.js";
import { createAdzunaSource } from "./adzuna.js";
import { createRemotiveSource } from "./remotive.js";
import { createIndeedSource } from "./indeed.js";
import { createLinkedInSource } from "./linkedin.js";
import { createRemoteOkSource } from "./remoteok.js";
import { createGreenhouseSource } from "./greenhouse.js";
import { createLeverSource } from "./lever.js";
import { createWeworkremotelySource } from "./weworkremotely.js";
import { createJobicySource } from "./jobicy.js";

/**
 * All available job sources, keyed by name.
 * Add new sources here to register them with the system.
 */
export function createSourceRegistry(config: EnvConfig): Map<string, JobSource> {
  const sources: JobSource[] = [
    createAdzunaSource(config),
    createRemotiveSource(),
    createRemoteOkSource(),
    createGreenhouseSource(),
    createLeverSource(),
    createWeworkremotelySource(),
    createJobicySource(),
    createIndeedSource(),
    createLinkedInSource(),
  ];

  const registry = new Map<string, JobSource>();
  for (const source of sources) {
    registry.set(source.name, source);
  }

  return registry;
}

/**
 * Get a single source by name. Returns undefined if not found.
 */
export function getSource(
  registry: Map<string, JobSource>,
  name: string
): JobSource | undefined {
  return registry.get(name);
}

/**
 * Get all sources that are currently available (credentials present).
 */
export function getAvailableSources(
  registry: Map<string, JobSource>
): JobSource[] {
  return Array.from(registry.values()).filter((s) => s.available);
}
