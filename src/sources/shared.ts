import type { Job } from "../types/job.js";

/**
 * Client-side keyword filter + newest-first sort + limit, shared by sources
 * that have no server-side search endpoint (board/RSS/full-feed sources).
 *
 * The searchable text spans every field a board source can carry so the same
 * behavior holds across adapters that expose different metadata (tags,
 * location, category, full description).
 */
export function filterAndRank(
  allJobs: Job[],
  query: string | undefined,
  limit: number
): { jobs: Job[]; matched: number } {
  const keywords = query?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];

  const filtered =
    keywords.length > 0
      ? allJobs.filter((job) => {
          const text = [
            job.title.toLowerCase(),
            job.company.toLowerCase(),
            job.description?.toLowerCase() || "",
            job.descriptionFull?.toLowerCase() || "",
            job.category?.toLowerCase() || "",
            job.location?.toLowerCase() || "",
            ...(job.tags ?? []).map((t) => t.toLowerCase()),
          ].join(" ");
          return keywords.some((kw) => text.includes(kw));
        })
      : allJobs;

  // Sort by publishedAt (newest first)
  filtered.sort((a, b) => {
    if (!a.publishedAt && !b.publishedAt) return 0;
    if (!a.publishedAt) return 1;
    if (!b.publishedAt) return -1;
    return b.publishedAt.localeCompare(a.publishedAt);
  });

  return { jobs: filtered.slice(0, limit), matched: filtered.length };
}

/**
 * Fetch many boards with bounded concurrency, a global deadline, a short-TTL
 * cache, and per-board error tolerance. Boards whose fetch fails (network,
 * timeout, non-200) yield `data: null` so callers can skip them; failures are
 * logged by the caller's fetcher, not here.
 */
const boardCache = new Map<string, { data: unknown; fetchedAt: number }>();
const DEFAULT_CACHE_TTL_MS = 60_000;
const DEFAULT_MAX_CONCURRENCY = 5;
const DEFAULT_TIMEOUT_MS = 30_000;

export interface FetchBoardsResult<T> {
  board: string;
  data: T | null;
}

export async function fetchBoards<T>(
  boards: string[],
  fetcher: (board: string) => Promise<T | null>,
  options?: {
    cachePrefix: string;
    concurrency?: number;
    timeoutMs?: number;
    cacheTtlMs?: number;
  }
): Promise<FetchBoardsResult<T>[]> {
  const cachePrefix = options?.cachePrefix ?? "board";
  const concurrency = options?.concurrency ?? DEFAULT_MAX_CONCURRENCY;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cacheTtlMs = options?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  const results: FetchBoardsResult<T>[] = [];
  let nextIndex = 0;
  let deadlineHit = false;
  let resolveDeadline: () => void = () => {};
  const deadlineTimer = setTimeout(() => {
    deadlineHit = true;
    resolveDeadline();
  }, timeoutMs);
  const deadline = new Promise<void>((resolve) => {
    resolveDeadline = resolve;
  });

  async function worker(): Promise<void> {
    while (nextIndex < boards.length && !deadlineHit) {
      const board = boards[nextIndex++];
      const cacheKey = `${cachePrefix}:${board}`;

      const cached = boardCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < cacheTtlMs) {
        results.push({ board, data: cached.data as T | null });
        continue;
      }

      const data = await fetcher(board);
      boardCache.set(cacheKey, { data, fetchedAt: Date.now() });
      results.push({ board, data });
    }
  }

  await Promise.race([
    Promise.all(
      Array.from({ length: Math.min(concurrency, boards.length) }, () =>
        worker()
      )
    ),
    deadline,
  ]);
  clearTimeout(deadlineTimer);

  return results;
}
