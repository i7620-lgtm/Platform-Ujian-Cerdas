import { fallbackLocalStorage, safeLocalStorage } from "./legacyPolyfills";

export interface MediaPlayUsageState {
  used: number;
  active: boolean;
}

const STORAGE_PREFIX = "exam_media_play_";

export const buildMediaUsageKey = (
  examCode: string,
  studentId: string,
  questionId: string,
  mediaKind: "audio" | "video",
): string => `${examCode}_${studentId}_${questionId}_${mediaKind}`;

const readRawUsageState = (storageKey: string): MediaPlayUsageState => {
  if (typeof window === "undefined") return { used: 0, active: false };
  try {
    const raw = safeLocalStorage.getItem(storageKey);
    if (!raw) return { used: 0, active: false };
    const parsed = JSON.parse(raw) as Partial<MediaPlayUsageState>;
    const used =
      typeof parsed.used === "number" && Number.isFinite(parsed.used) && parsed.used >= 0
        ? Math.floor(parsed.used)
        : 0;
    const active = Boolean(parsed.active);
    return { used, active };
  } catch {
    return { used: 0, active: false };
  }
};

const writeRawUsageState = (storageKey: string, state: MediaPlayUsageState): void => {
  if (typeof window === "undefined") return;
  try {
    safeLocalStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
};

/**
 * Pure read helper returning settled play state without mutating localStorage.
 */
export const readSettledMediaPlayUsage = (
  usageKey: string | undefined,
  maxPlays: number | undefined,
): MediaPlayUsageState => {
  if (!usageKey || !maxPlays || maxPlays <= 0) {
    return { used: 0, active: false };
  }
  const storageKey = `${STORAGE_PREFIX}${usageKey}`;
  const state = readRawUsageState(storageKey);
  if (state.active) {
    return {
      used: Math.min(maxPlays, state.used + 1),
      active: false,
    };
  }
  return state;
};

/**
 * Reads initial play state when mounting a media player and persists any
 * interrupted active session as 1 consumed play in localStorage.
 */
export const initMediaPlayUsage = (
  usageKey: string | undefined,
  maxPlays: number | undefined,
): MediaPlayUsageState => {
  if (!usageKey || !maxPlays || maxPlays <= 0) {
    return { used: 0, active: false };
  }
  const storageKey = `${STORAGE_PREFIX}${usageKey}`;
  const state = readRawUsageState(storageKey);
  if (state.active) {
    const settled: MediaPlayUsageState = {
      used: Math.min(maxPlays, state.used + 1),
      active: false,
    };
    writeRawUsageState(storageKey, settled);
    return settled;
  }
  return state;
};

export const markMediaSessionStarted = (
  usageKey: string | undefined,
  maxPlays: number | undefined,
): MediaPlayUsageState => {
  if (!usageKey || !maxPlays || maxPlays <= 0) {
    return { used: 0, active: false };
  }
  const storageKey = `${STORAGE_PREFIX}${usageKey}`;
  const current = readRawUsageState(storageKey);
  if (current.used >= maxPlays) {
    return { used: current.used, active: false };
  }
  const next: MediaPlayUsageState = {
    used: current.used,
    active: true,
  };
  writeRawUsageState(storageKey, next);
  return next;
};

export const commitMediaPlayCompleted = (
  usageKey: string | undefined,
  maxPlays: number | undefined,
): MediaPlayUsageState => {
  if (!usageKey || !maxPlays || maxPlays <= 0) {
    return { used: 0, active: false };
  }
  const storageKey = `${STORAGE_PREFIX}${usageKey}`;
  const current = readRawUsageState(storageKey);
  const nextUsed = current.active
    ? Math.min(maxPlays, current.used + 1)
    : current.used;
  const next: MediaPlayUsageState = {
    used: nextUsed,
    active: false,
  };
  writeRawUsageState(storageKey, next);
  return next;
};

export const clearExamMediaPlayCounts = (
  examCode: string,
  studentId: string,
): void => {
  if (typeof window === "undefined") return;
  const prefix = `${STORAGE_PREFIX}${examCode}_${studentId}_`;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      safeLocalStorage.removeItem(k);
    }
  } catch {
    // ignore native storage enumeration error
  }
  try {
    const memKeys: string[] = [];
    for (let i = 0; i < fallbackLocalStorage.length; i++) {
      const k = fallbackLocalStorage.key(i);
      if (k && k.startsWith(prefix)) {
        memKeys.push(k);
      }
    }
    for (const k of memKeys) {
      fallbackLocalStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
};
