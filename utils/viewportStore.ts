import { create } from "zustand";

interface ViewportStoreState {
  isMobileViewport: boolean;
  isPrinting: boolean;
}

const getInitialIsMobile = (): boolean => {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 640;
};

export const useViewportStore = create<ViewportStoreState>(() => ({
  isMobileViewport: getInitialIsMobile(),
  isPrinting: false,
}));

let listenersInitialized = false;

export const ensureViewportListeners = (): void => {
  if (listenersInitialized || typeof window === "undefined") return;
  listenersInitialized = true;

  if (typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => {
      useViewportStore.setState({ isMobileViewport: mq.matches });
    };
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
    } else {
      window.addEventListener("resize", sync, { passive: true });
    }
  } else {
    window.addEventListener(
      "resize",
      () => {
        useViewportStore.setState({ isMobileViewport: window.innerWidth < 640 });
      },
      { passive: true },
    );
  }

  window.addEventListener("beforeprint", () => {
    useViewportStore.setState({ isPrinting: true });
  });
  window.addEventListener("afterprint", () => {
    useViewportStore.setState({ isPrinting: false });
  });
};

export const useIsMobileViewport = (): boolean => {
  if (typeof window !== "undefined") {
    ensureViewportListeners();
  }
  return useViewportStore((s) => s.isMobileViewport);
};

export const useIsPrinting = (): boolean => {
  if (typeof window !== "undefined") {
    ensureViewportListeners();
  }
  return useViewportStore((s) => s.isPrinting);
};
