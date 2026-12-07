/**
 * Legacy Polyfills and Storage Resilience Helper
 * Ensures smooth operation on older Android WebViews, iOS 12-15 Safari,
 * Samsung Internet, private browsing modes, and storage-constrained devices.
 */

class MemoryStorage implements Storage {
  private store: Map<string, string> = new Map();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key) || null : null;
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys());
    return keys[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

export const fallbackLocalStorage: Storage = new MemoryStorage();
export const fallbackSessionStorage: Storage = new MemoryStorage();

/**
 * Safe local storage getter/setter that automatically falls back to an
 * in-memory store if localStorage throws (e.g. Safari Private Mode, quota exceeded).
 */
export const safeLocalStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch {
      // ignore
    }
    return fallbackLocalStorage.getItem(key);
  },

  setItem: (key: string, value: string): boolean => {
    fallbackLocalStorage.setItem(key, value);
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(key, value);
        return true;
      }
    } catch {
      // quota or security exception trapped gracefully
    }
    return false;
  },

  removeItem: (key: string): void => {
    fallbackLocalStorage.removeItem(key);
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  },

  clear: (): void => {
    fallbackLocalStorage.clear();
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.clear();
      }
    } catch {
      // ignore
    }
  },
};

export const safeSessionStorage = {
  getItem: (key: string): string | null => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        const val = window.sessionStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch {
      // ignore
    }
    return fallbackSessionStorage.getItem(key);
  },

  setItem: (key: string, value: string): boolean => {
    fallbackSessionStorage.setItem(key, value);
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.setItem(key, value);
        return true;
      }
    } catch {
      // ignore
    }
    return false;
  },

  removeItem: (key: string): void => {
    fallbackSessionStorage.removeItem(key);
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  },

  clear: (): void => {
    fallbackSessionStorage.clear();
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.clear();
      }
    } catch {
      // ignore
    }
  },
};

/**
 * Initializes polyfills for ECMAScript methods, Crypto, Clipboard, and DOM APIs
 * that are missing on older mobile browsers and WebViews.
 */
export function applyLegacyPolyfills(): void {
  if (typeof window === "undefined") return;

  // 1. globalThis polyfill (Chrome < 71, Safari < 12.1)
  try {
    if (typeof (window as unknown as { globalThis?: typeof window }).globalThis === "undefined") {
      (window as unknown as { globalThis: typeof window }).globalThis = window;
    }
  } catch {
    // ignore
  }

  // 2. crypto.randomUUID polyfill (Chrome < 92, Safari < 15.4)
  try {
    const w = window as unknown as {
      crypto?: Crypto & { randomUUID?: () => `${string}-${string}-${string}-${string}-${string}` };
    };
    if (!w.crypto) {
      w.crypto = {} as Crypto;
    }
    if (typeof w.crypto.randomUUID !== "function") {
      w.crypto.randomUUID = function (): `${string}-${string}-${string}-${string}-${string}` {
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
          const r = (Math.random() * 16) | 0;
          const v = c === "x" ? r : (r & 0x3) | 0x8;
          return v.toString(16);
        }) as `${string}-${string}-${string}-${string}-${string}`;
      };
    }
  } catch {
    // ignore
  }

  // 3. Array.prototype.at & String.prototype.at (Chrome < 92, Safari < 15.4)
  try {
    if (!Array.prototype.at) {
      Array.prototype.at = function (n: number) {
        let idx = Math.trunc(n) || 0;
        if (idx < 0) idx += this.length;
        if (idx < 0 || idx >= this.length) return undefined;
        return this[idx];
      };
    }
    if (!String.prototype.at) {
      String.prototype.at = function (n: number) {
        let idx = Math.trunc(n) || 0;
        if (idx < 0) idx += this.length;
        if (idx < 0 || idx >= this.length) return undefined;
        return this.charAt(idx);
      };
    }
  } catch {
    // ignore
  }

  // 4. Object.hasOwn (Chrome < 93, Safari < 15.4)
  try {
    const objWithHasOwn = Object as unknown as { hasOwn?: (o: object, p: PropertyKey) => boolean };
    if (typeof objWithHasOwn.hasOwn !== "function") {
      objWithHasOwn.hasOwn = function (o: object, p: PropertyKey): boolean {
        return Object.prototype.hasOwnProperty.call(o, p);
      };
    }
  } catch {
    // ignore
  }

  // 5. structuredClone polyfill (Chrome < 98, Safari < 15.4)
  try {
    const winWithClone = window as unknown as { structuredClone?: <T>(val: T) => T };
    if (typeof winWithClone.structuredClone !== "function") {
      winWithClone.structuredClone = function <T>(val: T): T {
        if (val === undefined || val === null) return val;
        try {
          return JSON.parse(JSON.stringify(val));
        } catch {
          return val;
        }
      };
    }
  } catch {
    // ignore
  }

  // 6. Promise.allSettled polyfill (Chrome < 76, Safari < 13)
  try {
    if (typeof Promise.allSettled !== "function") {
      Promise.allSettled = function <T>(
        promises: Iterable<T | PromiseLike<T>>,
      ): Promise<PromiseSettledResult<Awaited<T>>[]> {
        return Promise.all(
          Array.from(promises).map((p) =>
            Promise.resolve(p).then(
              (value) => ({ status: "fulfilled" as const, value: value as Awaited<T> }),
              (reason) => ({ status: "rejected" as const, reason }),
            ),
          ),
        );
      };
    }
  } catch {
    // ignore
  }

  // 7. queueMicrotask polyfill (Chrome < 71, Safari < 12.1)
  try {
    if (typeof window.queueMicrotask !== "function") {
      window.queueMicrotask = function (fn: () => void): void {
        Promise.resolve()
          .then(fn)
          .catch((err) => {
            setTimeout(() => {
              throw err;
            }, 0);
          });
      };
    }
  } catch {
    // ignore
  }

  // 8. ResizeObserver dummy fallback (Chrome < 64, Safari < 13.1)
  try {
    const winWithRo = window as unknown as { ResizeObserver?: unknown };
    if (typeof winWithRo.ResizeObserver === "undefined") {
      winWithRo.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  } catch {
    // ignore
  }

  // 9. IntersectionObserver fallback (Chrome < 51, Safari < 12.1)
  try {
    const winWithIo = window as unknown as { IntersectionObserver?: unknown };
    if (typeof winWithIo.IntersectionObserver === "undefined") {
      winWithIo.IntersectionObserver = class {
        private callback: (entries: Array<{ isIntersecting: boolean; target: Element }>, obs: unknown) => void;
        constructor(cb: (entries: Array<{ isIntersecting: boolean; target: Element }>, obs: unknown) => void) {
          this.callback = cb;
        }
        observe(el: Element) {
          try {
            this.callback([{ isIntersecting: true, target: el }], this);
          } catch {
            // ignore
          }
        }
        unobserve() {}
        disconnect() {}
      };
    }
  } catch {
    // ignore
  }

  // 10. AudioContext prefix fallback for older iOS/WebKit
  try {
    const winWithAudio = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    if (!winWithAudio.AudioContext && winWithAudio.webkitAudioContext) {
      winWithAudio.AudioContext = winWithAudio.webkitAudioContext;
    }
  } catch {
    // ignore
  }

  // 11. Clipboard fallback for older mobile browsers or non-HTTPS contexts
  try {
    const nav = navigator as unknown as {
      clipboard?: {
        writeText: (text: string) => Promise<void>;
        readText: () => Promise<string>;
      };
    };
    if (!nav.clipboard) {
      nav.clipboard = {
        writeText: async (text: string): Promise<void> => {
          if (typeof document !== "undefined") {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.setAttribute("readonly", "");
            ta.style.position = "fixed";
            ta.style.top = "-9999px";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            try {
              document.execCommand("copy");
            } catch {
              // ignore
            }
            document.body.removeChild(ta);
          }
        },
        readText: async (): Promise<string> => "",
      };
    }
  } catch {
    // ignore
  }

  // 12. Hook Storage methods to silently fallback to MemoryStorage on QuotaExceededError / SecurityError
  const patchWebStorage = (
    storageProp: "localStorage" | "sessionStorage",
    fallbackStore: Storage,
  ) => {
    try {
      const storage = window[storageProp];
      const testKey = "__uc_compat_probe__";
      storage.setItem(testKey, "1");
      storage.removeItem(testKey);
      // Even when probe succeeds, guard against sudden QuotaExceededError mid-session
      const origSetItem = storage.setItem.bind(storage);
      storage.setItem = function (k: string, v: string) {
        try {
          origSetItem(k, v);
          fallbackStore.setItem(k, v);
        } catch {
          fallbackStore.setItem(k, v);
        }
      };
    } catch {
      try {
        const storage = window[storageProp];
        if (storage) {
          const origGet = storage.getItem?.bind(storage);
          const origSet = storage.setItem?.bind(storage);
          const origRemove = storage.removeItem?.bind(storage);
          const origClear = storage.clear?.bind(storage);
          storage.getItem = function (k: string) {
            try {
              const v = origGet ? origGet(k) : null;
              if (v !== null) return v;
            } catch {
              /* ignore */
            }
            return fallbackStore.getItem(k);
          };
          storage.setItem = function (k: string, v: string) {
            fallbackStore.setItem(k, v);
            try {
              if (origSet) origSet(k, v);
            } catch {
              /* ignore */
            }
          };
          storage.removeItem = function (k: string) {
            fallbackStore.removeItem(k);
            try {
              if (origRemove) origRemove(k);
            } catch {
              /* ignore */
            }
          };
          storage.clear = function () {
            fallbackStore.clear();
            try {
              if (origClear) origClear();
            } catch {
              /* ignore */
            }
          };
          return;
        }
      } catch {
        // Getter itself threw SecurityError (e.g. strict WebView cookie block): define safe accessor
      }
      try {
        Object.defineProperty(window, storageProp, {
          configurable: true,
          enumerable: true,
          get: () => fallbackStore,
        });
      } catch {
        // Non-configurable property: callers should use safeLocalStorage/safeSessionStorage
      }
    }
  };

  patchWebStorage("localStorage", fallbackLocalStorage);
  patchWebStorage("sessionStorage", fallbackSessionStorage);
}

// Auto-run polyfills when imported
applyLegacyPolyfills();
