/**
 * webglContextCoordinator.ts
 *
 * Pengelola kuota konteks WebGL global berbasis visibilitas layar & LRU.
 * Mencegah crash/lag RAM akibat terlalu banyak kanvas Three.js aktif serentak
 * di halaman dengan daftar soal panjang (Bank Soal, Review Hasil, Analisis).
 */

export interface WebglCandidateInfo {
  inViewport: boolean;
  centerDistance: number;
  isFullscreen: boolean;
  lastActiveAt: number;
}

interface RegisteredEntry {
  id: string;
  info: WebglCandidateInfo;
  onChange: (granted: boolean) => void;
  granted: boolean;
}

export const isLowMemoryOrMobileDevice = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4) {
      return true;
    }
    if (window.innerWidth > 0 && window.innerWidth < 900) {
      return true;
    }
  } catch {
    // Ignore environment access issues
  }
  return false;
};

class WebglContextCoordinator {
  private entries = new Map<string, RegisteredEntry>();
  private rebalanceScheduled = false;

  private getMaxActiveSlots(hasFullscreen: boolean): number {
    if (hasFullscreen) return 1;
    return isLowMemoryOrMobileDevice() ? 1 : 2;
  }

  public register(
    id: string,
    onChange: (granted: boolean) => void,
  ): () => void {
    this.entries.set(id, {
      id,
      info: {
        inViewport: false,
        centerDistance: Number.POSITIVE_INFINITY,
        isFullscreen: false,
        lastActiveAt: 0,
      },
      onChange,
      granted: false,
    });
    this.scheduleRebalance();

    return () => {
      this.entries.delete(id);
      this.scheduleRebalance();
    };
  }

  public updateCandidate(
    id: string,
    patch: Partial<Omit<WebglCandidateInfo, "lastActiveAt">>,
  ): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.info = {
      ...entry.info,
      ...patch,
      lastActiveAt: patch.inViewport || patch.isFullscreen ? Date.now() : entry.info.lastActiveAt,
    };
    this.scheduleRebalance();
  }

  private scheduleRebalance(): void {
    if (this.rebalanceScheduled) return;
    this.rebalanceScheduled = true;
    queueMicrotask(() => {
      this.rebalanceScheduled = false;
      this.rebalance();
    });
  }

  private rebalance(): void {
    const visibleEntries: RegisteredEntry[] = [];
    let hasFullscreen = false;

    this.entries.forEach((entry) => {
      if (entry.info.isFullscreen) {
        hasFullscreen = true;
      }
      if (entry.info.inViewport || entry.info.isFullscreen) {
        visibleEntries.push(entry);
      }
    });

    const maxSlots = this.getMaxActiveSlots(hasFullscreen);

    visibleEntries.sort((a, b) => {
      if (a.info.isFullscreen !== b.info.isFullscreen) {
        return a.info.isFullscreen ? -1 : 1;
      }
      const distDiff = a.info.centerDistance - b.info.centerDistance;
      if (Math.abs(distDiff) > 24) return distDiff;
      return b.info.lastActiveAt - a.info.lastActiveAt;
    });

    const allowedIds = new Set(
      visibleEntries.slice(0, maxSlots).map((entry) => entry.id),
    );

    // Lepaskan slot terlebih dahulu sebelum memberikan slot baru agar puncak VRAM tetap minimal
    this.entries.forEach((entry) => {
      const shouldGrant = allowedIds.has(entry.id);
      if (entry.granted && !shouldGrant) {
        entry.granted = false;
        entry.onChange(false);
      }
    });

    this.entries.forEach((entry) => {
      const shouldGrant = allowedIds.has(entry.id);
      if (!entry.granted && shouldGrant) {
        entry.granted = true;
        entry.onChange(true);
      }
    });
  }
}

export const webglContextCoordinator = new WebglContextCoordinator();
