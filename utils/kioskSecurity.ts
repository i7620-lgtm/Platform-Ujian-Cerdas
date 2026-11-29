import { isIOSWebKit, isTouchCapableDevice } from "./platformUtils";

export interface KioskScreenBaseline {
  width: number;
  height: number;
  availWidth: number;
  availHeight: number;
}

export interface KioskEntryResult {
  fullscreenSupported: boolean;
  fullscreenActive: boolean;
  wakeLockSentinel: WakeLockSentinel | null;
  orientationLocked: boolean;
  keyboardLocked: boolean;
}

export interface ViewportAnomalyResult {
  isSuspicious: boolean;
  reason?: "split_screen" | "floating_window";
  detail?: string;
}

export interface ExtensionScanResult {
  detected: boolean;
  kind?: "ai_extension" | "translate_extension" | "foreign_overlay";
  neutralizedCount: number;
  label?: string;
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
};

type NavigatorWithKeyboard = Navigator & {
  keyboard?: {
    lock?: (keyCodes?: string[]) => Promise<void>;
    unlock?: () => void;
  };
};

export const isDocumentInFullscreen = (): boolean => {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  const doc = document as FullscreenDocument;
  const fsEl =
    doc.fullscreenElement ||
    doc.webkitFullscreenElement ||
    doc.msFullscreenElement ||
    null;
  if (fsEl) return true;
  try {
    return Boolean(
      window.matchMedia && window.matchMedia("(display-mode: fullscreen)").matches,
    );
  } catch {
    return false;
  }
};

export const isFullscreenSupportedOnElement = (): boolean => {
  if (typeof document === "undefined" || typeof navigator === "undefined") return false;
  // iPhone/iPod WebKit does not support documentElement.requestFullscreen (only <video>)
  const ua = navigator.userAgent || "";
  if (/iPhone|iPod/i.test(ua)) return false;

  const el = document.documentElement as FullscreenElement | null;
  if (!el) return false;
  const hasRequestFn =
    typeof el.requestFullscreen === "function" ||
    typeof el.webkitRequestFullscreen === "function" ||
    typeof el.msRequestFullscreen === "function";
  const enabled = document.fullscreenEnabled !== false;
  return hasRequestFn && enabled;
};

export const requestExamWakeLock = async (): Promise<WakeLockSentinel | null> => {
  if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
    return null;
  }
  try {
    return await navigator.wakeLock.request("screen");
  } catch {
    return null;
  }
};

export const enterExamKioskMode = async (): Promise<KioskEntryResult> => {
  const fullscreenSupported = isFullscreenSupportedOnElement();
  let fullscreenActive = isDocumentInFullscreen();

  if (fullscreenSupported && !fullscreenActive && typeof document !== "undefined") {
    const el = document.documentElement as FullscreenElement;
    try {
      if (typeof el.requestFullscreen === "function") {
        await el.requestFullscreen({ navigationUI: "hide" });
      } else if (typeof el.webkitRequestFullscreen === "function") {
        await el.webkitRequestFullscreen();
      } else if (typeof el.msRequestFullscreen === "function") {
        await el.msRequestFullscreen();
      }
      fullscreenActive = isDocumentInFullscreen();
    } catch {
      fullscreenActive = isDocumentInFullscreen();
    }
  }

  const wakeLockSentinel = await requestExamWakeLock();

  let orientationLocked = false;
  if (typeof window !== "undefined" && window.screen?.orientation) {
    const orientation = window.screen.orientation as LockableOrientation;
    if (typeof orientation.lock === "function" && (isTouchCapableDevice() || fullscreenActive)) {
      try {
        const currentType = orientation.type || "";
        const target =
          currentType.startsWith("landscape") ? "landscape-primary" : "portrait-primary";
        await orientation.lock(target);
        orientationLocked = true;
      } catch {
        // Orientation lock is frequently rejected on desktop or non-PWA contexts
      }
    }
  }

  let keyboardLocked = false;
  if (typeof navigator !== "undefined" && fullscreenActive) {
    const nav = navigator as NavigatorWithKeyboard;
    if (nav.keyboard && typeof nav.keyboard.lock === "function") {
      try {
        await nav.keyboard.lock(["Escape", "F11", "F12"]);
        keyboardLocked = true;
      } catch {
        // Keyboard Lock API only supported in Chromium fullscreen
      }
    }
  }

  return {
    fullscreenSupported,
    fullscreenActive,
    wakeLockSentinel,
    orientationLocked,
    keyboardLocked,
  };
};

export const releaseExamKioskMode = async (
  wakeLockSentinel: WakeLockSentinel | null,
): Promise<void> => {
  if (wakeLockSentinel) {
    try {
      await wakeLockSentinel.release();
    } catch {
      // ignore release failure
    }
  }

  if (typeof navigator !== "undefined") {
    const nav = navigator as NavigatorWithKeyboard;
    try {
      nav.keyboard?.unlock?.();
    } catch {
      // ignore
    }
  }

  if (typeof window !== "undefined" && window.screen?.orientation) {
    const orientation = window.screen.orientation as LockableOrientation;
    try {
      orientation.unlock?.();
    } catch {
      // ignore
    }
  }

  if (typeof document !== "undefined" && isDocumentInFullscreen()) {
    const doc = document as FullscreenDocument;
    try {
      if (typeof doc.exitFullscreen === "function") {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === "function") {
        await doc.webkitExitFullscreen();
      } else if (typeof doc.msExitFullscreen === "function") {
        await doc.msExitFullscreen();
      }
    } catch {
      // ignore
    }
  }
};

export const captureViewportBaseline = (): KioskScreenBaseline => {
  if (typeof window === "undefined") {
    return { width: 1280, height: 720, availWidth: 1280, availHeight: 720 };
  }
  return {
    width: window.innerWidth || document.documentElement.clientWidth || 1280,
    height: window.innerHeight || document.documentElement.clientHeight || 720,
    availWidth: window.screen?.availWidth || window.innerWidth || 1280,
    availHeight: window.screen?.availHeight || window.innerHeight || 720,
  };
};

const isTypingElementFocused = (): boolean => {
  if (typeof document === "undefined") return false;
  const activeEl = document.activeElement as HTMLElement | null;
  if (!activeEl) return false;
  const tag = activeEl.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    activeEl.isContentEditable
  );
};

/**
 * Evaluates whether viewport dimensions shrank due to split-screen or a floating window,
 * carefully ignoring mobile soft-keyboard openings while typing.
 */
export const detectViewportShrinkAnomaly = (
  baseline: KioskScreenBaseline,
  enteredFullscreen: boolean,
): ViewportAnomalyResult => {
  if (typeof window === "undefined") return { isSuspicious: false };

  const curW = window.innerWidth || document.documentElement.clientWidth || 0;
  const curH = window.innerHeight || document.documentElement.clientHeight || 0;
  if (curW <= 0 || curH <= 0) return { isSuspicious: false };

  const availW = Math.max(window.screen?.availWidth || curW, 1);
  const availH = Math.max(window.screen?.availHeight || curH, 1);
  const baseW = Math.max(baseline.width, 1);
  const baseH = Math.max(baseline.height, 1);

  const isTouch = isTouchCapableDevice() || isIOSWebKit();
  const isTyping = isTypingElementFocused();
  const vvHeight = window.visualViewport?.height ?? curH;
  const keyboardLikelyOpen =
    isTouch &&
    (isTyping || vvHeight < curH * 0.85) &&
    curW >= baseW * 0.92;

  const widthDropRatio = curW / baseW;
  const screenWidthRatio = curW / availW;

  // 1. Horizontal shrink (side-by-side split-screen or narrow floating window)
  // Allow slight 12% margin for scrollbars or orientation rounding; < 0.78 is clear split/floating
  if (widthDropRatio < 0.78 || (!isTouch && screenWidthRatio < 0.76)) {
    return {
      isSuspicious: true,
      reason: "split_screen",
      detail: `Lebar jendela menyusut ke ${curW}px (${Math.round(screenWidthRatio * 100)}% layar)`,
    };
  }

  // 2. Vertical shrink (top-bottom split-screen or short floating window), excluding soft keyboard
  if (!keyboardLikelyOpen) {
    const heightDropRatio = curH / baseH;
    const screenHeightRatio = curH / availH;

    // On touch/mobile, split-screen top/bottom takes <= 65% of screen height
    if (isTouch) {
      if (heightDropRatio < 0.66 && screenHeightRatio < 0.68) {
        return {
          isSuspicious: true,
          reason: "split_screen",
          detail: `Tinggi layar menyusut ke ${curH}px (indikasi split-screen / jendela melayang)`,
        };
      }
    } else {
      // On desktop, if fullscreen was active or window shrank substantially
      const heightThreshold = enteredFullscreen ? 0.76 : 0.7;
      if (heightDropRatio < heightThreshold && screenHeightRatio < 0.75) {
        return {
          isSuspicious: true,
          reason: "floating_window",
          detail: `Tinggi jendela menyusut ke ${curH}px (${Math.round(screenHeightRatio * 100)}% layar)`,
        };
      }
    }
  }

  return { isSuspicious: false };
};

const AI_EXTENSION_PATTERN =
  /monica|sider|liner|harpa|chatgpt|openai|claude|perplexity|merlin|maxai|quillbot|grammarly|copilot|voila|elmo|gimme-summary|ai-sidebar|chatgpt-sidebar|cici|blackbox|questionai|gauth|brainly|photomath|deepai|phind/i;

const TRANSLATE_EXTENSION_PATTERN =
  /goog-te|skiptranslate|google_translate|translated-(ltr|rtl)|immersive-translate|deepl|google-translate/i;

const SAFE_EXTERNAL_SRC_PATTERN =
  /accounts\.google\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|supabase\.co/i;

const isWhitelistedAppElement = (el: HTMLElement): boolean => {
  if (
    el.id === "root" ||
    el.dataset.appPortal === "true" ||
    el.dataset.mathIgnore === "true" ||
    el.dataset.kioskOverlay === "true"
  ) {
    return true;
  }

  // Google Sign-In container if mounted
  if (
    el.id === "credential_picker_container" ||
    el.id.startsWith("gsi_") ||
    el.classList.contains("g_id_signin")
  ) {
    return true;
  }

  // Standard head/non-visual tags or Vite/KaTeX injected styles
  const tag = el.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "LINK" || tag === "META" || tag === "NOSCRIPT") {
    return true;
  }

  // Ignore pure zero-size aria-live regions created by screen readers or app utilities
  if (el.getAttribute("aria-live") && el.children.length === 0) {
    return true;
  }

  if (tag === "IFRAME") {
    const src = (el as HTMLIFrameElement).src || "";
    if (SAFE_EXTERNAL_SRC_PATTERN.test(src)) {
      return true;
    }
  }

  return false;
};

/**
 * Inspects newly added DOM nodes outside #root (e.g. injected extension widgets/sidebars/overlays)
 * and neutralizes suspicious nodes safely without disturbing React's #root DOM tree.
 */
export const inspectAndNeutralizeForeignNode = (node: Node): ExtensionScanResult => {
  if (!(node instanceof HTMLElement)) {
    return { detected: false, neutralizedCount: 0 };
  }

  if (isWhitelistedAppElement(node)) {
    return { detected: false, neutralizedCount: 0 };
  }

  const descriptor = `${node.id || ""} ${typeof node.className === "string" ? node.className : ""} ${node.tagName} ${node.getAttribute("data-extension") || ""}`;

  // 1. Google Translate / extension translator widgets
  if (TRANSLATE_EXTENSION_PATTERN.test(descriptor)) {
    try {
      node.style.setProperty("display", "none", "important");
      node.remove();
    } catch {
      // ignore
    }
    return {
      detected: true,
      kind: "translate_extension",
      neutralizedCount: 1,
      label: "Terdeteksi pengaya penerjemah otomatis",
    };
  }

  // 2. Known Floating AI extensions, custom extension tags, or Shadow DOM hosts
  const hasExtensionTagName =
    node.tagName.includes("-") &&
    !node.tagName.startsWith("KATEX") &&
    !node.tagName.startsWith("MATH");
  const hasShadowRoot = Boolean(node.shadowRoot);
  const iframeSrc = node.tagName === "IFRAME" ? (node as HTMLIFrameElement).src || "" : "";
  const isExtensionIframe =
    node.tagName === "IFRAME" &&
    (/^(chrome|moz|safari|edge|ms-browser)-extension:/i.test(iframeSrc) ||
      !SAFE_EXTERNAL_SRC_PATTERN.test(iframeSrc));

  if (
    AI_EXTENSION_PATTERN.test(descriptor) ||
    hasShadowRoot ||
    hasExtensionTagName ||
    isExtensionIframe
  ) {
    try {
      node.style.setProperty("display", "none", "important");
      node.style.setProperty("pointer-events", "none", "important");
      node.remove();
    } catch {
      // ignore
    }
    return {
      detected: true,
      kind: "ai_extension",
      neutralizedCount: 1,
      label: "Terdeteksi ekstensi AI atau widget asing pada halaman ujian",
    };
  }

  // 3. Any other foreign visible floating/fixed element directly attached to body/html outside #root
  try {
    const computed = window.getComputedStyle(node);
    const isFloating = computed.position === "fixed" || computed.position === "sticky" || computed.position === "absolute";
    const zIndex = parseInt(computed.zIndex || "0", 10);
    const rect = node.getBoundingClientRect();
    const isVisibleOverlay =
      computed.display !== "none" &&
      computed.visibility !== "hidden" &&
      (rect.width >= 20 || rect.height >= 20);

    if (isFloating && isVisibleOverlay && (zIndex >= 10 || rect.width >= 60)) {
      node.style.setProperty("display", "none", "important");
      node.remove();
      return {
        detected: true,
        kind: "foreign_overlay",
        neutralizedCount: 1,
        label: "Terdeteksi jendela atau elemen asing melayang di atas ujian",
      };
    }
  } catch {
    // ignore computed style errors on detached nodes
  }

  return { detected: false, neutralizedCount: 0 };
};

/**
 * Sweeps existing direct children of document.body and document.documentElement outside #root.
 */
export const sweepForeignRootOverlays = (): ExtensionScanResult => {
  if (typeof document === "undefined") {
    return { detected: false, neutralizedCount: 0 };
  }

  let totalRemoved = 0;
  let detectedKind: ExtensionScanResult["kind"];
  let detectedLabel: string | undefined;

  const inspectContainer = (container: HTMLElement | null) => {
    if (!container) return;
    const children = Array.from(container.children);
    for (const child of children) {
      if (child === document.body || child === document.head) continue;
      if (child.id === "root") continue;
      const res = inspectAndNeutralizeForeignNode(child);
      if (res.detected) {
        totalRemoved += res.neutralizedCount;
        if (!detectedKind) {
          detectedKind = res.kind;
          detectedLabel = res.label;
        }
      }
    }
  };

  inspectContainer(document.body);
  inspectContainer(document.documentElement);

  return {
    detected: totalRemoved > 0,
    kind: detectedKind,
    neutralizedCount: totalRemoved,
    label: detectedLabel,
  };
};
