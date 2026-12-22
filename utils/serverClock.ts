const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 4000;
const MIN_SIGNIFICANT_DRIFT_MS = 2000;
const MAX_ACCEPTED_RTT_MS = 60_000;
const MIN_VALID_EPOCH_MS = 1_600_000_000_000; // Sep 2020

let cachedOffsetMs = 0;
let lastSyncAtMs = 0;
let inflightSync: Promise<number> | null = null;

export interface ServerClockOffsetInput {
  serverTimeMs: number;
  requestStartedAtMs: number;
  responseReceivedAtMs: number;
}

/**
 * Pure helper computing `serverNow - clientNow` using RTT midpoint compensation.
 * Ignores invalid timestamps, excessive RTT spikes, and tiny (<2s) sub-jitter drifts.
 */
export const computeServerClockOffsetMs = ({
  serverTimeMs,
  requestStartedAtMs,
  responseReceivedAtMs,
}: ServerClockOffsetInput): number => {
  if (
    !Number.isFinite(serverTimeMs) ||
    !Number.isFinite(requestStartedAtMs) ||
    !Number.isFinite(responseReceivedAtMs) ||
    serverTimeMs < MIN_VALID_EPOCH_MS ||
    responseReceivedAtMs < requestStartedAtMs
  ) {
    return 0;
  }

  const rttMs = responseReceivedAtMs - requestStartedAtMs;
  if (rttMs > MAX_ACCEPTED_RTT_MS) {
    return 0;
  }

  const estimatedClientAtServerMs = requestStartedAtMs + rttMs / 2;
  const rawOffsetMs = Math.round(serverTimeMs - estimatedClientAtServerMs);

  if (Math.abs(rawOffsetMs) < MIN_SIGNIFICANT_DRIFT_MS) {
    return 0;
  }

  return rawOffsetMs;
};

/**
 * Extracts a valid epoch ms timestamp from a JSON payload field or HTTP Date header.
 */
export const parseServerTimeFromResponse = (
  payloadTimestamp?: unknown,
  dateHeader?: string | null,
): number | null => {
  if (
    typeof payloadTimestamp === "number" &&
    Number.isFinite(payloadTimestamp) &&
    payloadTimestamp >= MIN_VALID_EPOCH_MS
  ) {
    return payloadTimestamp;
  }

  if (typeof dateHeader === "string" && dateHeader.trim() !== "") {
    const parsed = Date.parse(dateHeader.trim());
    if (Number.isFinite(parsed) && parsed >= MIN_VALID_EPOCH_MS) {
      return parsed;
    }
  }

  return null;
};

export const getServerClockOffsetMs = (): number => cachedOffsetMs;

export const setServerClockOffsetMs = (offsetMs: number): void => {
  cachedOffsetMs = Number.isFinite(offsetMs) ? Math.round(offsetMs) : 0;
};

export const resetServerClockOffset = (): void => {
  cachedOffsetMs = 0;
  lastSyncAtMs = 0;
  inflightSync = null;
};

/**
 * Returns the current estimated server time in epoch ms.
 * Falls back transparently to client `Date.now()` when offset is 0 / unsynced.
 */
export const getServerNowMs = (): number => Date.now() + cachedOffsetMs;

/**
 * Synchronizes the local clock offset against same-origin `/api/health`.
 * Safe and non-blocking: silently retains the previous offset when offline or unreachable.
 */
export const syncServerClockOffset = async (
  force = false,
): Promise<number> => {
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    return cachedOffsetMs;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return cachedOffsetMs;
  }

  const now = Date.now();
  if (!force && lastSyncAtMs > 0 && now - lastSyncAtMs < DEFAULT_CACHE_TTL_MS) {
    return cachedOffsetMs;
  }

  if (inflightSync) {
    return inflightSync;
  }

  inflightSync = (async () => {
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
      : null;

    try {
      const requestStartedAtMs = Date.now();
      const response = await fetch("/api/health", {
        method: "GET",
        cache: "no-store",
        signal: controller?.signal,
      });
      const responseReceivedAtMs = Date.now();

      if (!response.ok) {
        return cachedOffsetMs;
      }

      const dateHeader = response.headers.get("date");
      let payloadTimestamp: unknown = undefined;
      try {
        const data = (await response.json()) as { timestamp?: unknown };
        payloadTimestamp = data?.timestamp;
      } catch {
        // Fall back to HTTP Date header if body cannot be parsed
      }

      const serverTimeMs = parseServerTimeFromResponse(
        payloadTimestamp,
        dateHeader,
      );
      if (serverTimeMs !== null) {
        cachedOffsetMs = computeServerClockOffsetMs({
          serverTimeMs,
          requestStartedAtMs,
          responseReceivedAtMs,
        });
        lastSyncAtMs = responseReceivedAtMs;
      }
      return cachedOffsetMs;
    } catch {
      return cachedOffsetMs;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      inflightSync = null;
    }
  })();

  return inflightSync;
};
