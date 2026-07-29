type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_NUM: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

let currentLevel: LogLevel = "info";

export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
}

function shouldLog(level: LogLevel): boolean {
  return LEVEL_NUM[level] >= LEVEL_NUM[currentLevel];
}

function formatTimestamp(): string {
  return new Date().toISOString();
}

function log(level: LogLevel, module: string, message: string, meta?: unknown): void {
  if (!shouldLog(level)) return;

  const prefix = `[${formatTimestamp()}] [${level.toUpperCase()}] [${module}]`;

  if (meta !== undefined) {
    const metaStr =
      typeof meta === "string" ? meta : JSON.stringify(meta, null, 0);
    console.error(`${prefix} ${message} ${metaStr}`);
  } else {
    console.error(`${prefix} ${message}`);
  }
}

export const logger = {
  debug: (module: string, message: string, meta?: unknown) =>
    log("debug", module, message, meta),
  info: (module: string, message: string, meta?: unknown) =>
    log("info", module, message, meta),
  warn: (module: string, message: string, meta?: unknown) =>
    log("warn", module, message, meta),
  error: (module: string, message: string, meta?: unknown) =>
    log("error", module, message, meta),
};
