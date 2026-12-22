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
  action: "ignore" | "neutralize_only" | "neutralize_and_lock";
  enforceLock: boolean;
  kind?: "ai_extension" | "translate_extension" | "foreign_overlay";
  neutralizedCount: number;
  label?: string;
}

export interface ViewportShrinkInput {
  curW: number;
  curH: number;
  availW: number;
  availH: number;
  baseW: number;
  baseH: number;
  vvHeight: number;
  isTouch: boolean;
  isTyping: boolean;
  enteredFullscreen: boolean;
}

export interface ForeignElementInput {
  descriptor: string;
  tagName: string;
  isWhitelisted: boolean;
  hasShadowRoot: boolean;
  hasCustomTagName: boolean;
  iframeSrc?: string;
  isFloatingOverlay: boolean;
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
        try {
          await el.requestFullscreen({ navigationUI: "hide" });
        } catch {
          // Retry without options for older browsers that reject or don't support the options dictionary
          await el.requestFullscreen();
        }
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

export const isTypingElementFocused = (): boolean => {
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

export interface OrientationFlipInput {
  baseW: number;
  baseH: number;
  curW: number;
  curH: number;
  isTouch: boolean;
}

/**
 * Detects genuine portrait <-> landscape device rotation on touch devices so
 * rotating a phone or tablet refreshes the baseline instead of triggering a
 * false split-screen violation.
 */
export const isTouchOrientationFlip = ({
  baseW,
  baseH,
  curW,
  curH,
  isTouch,
}: OrientationFlipInput): boolean => {
  if (!isTouch || baseW <= 0 || baseH <= 0 || curW <= 0 || curH <= 0) {
    return false;
  }
  const baseIsLandscape = baseW > baseH * 1.12;
  const baseIsPortrait = baseH > baseW * 1.12;
  const curIsLandscape = curW > curH * 1.12;
  const curIsPortrait = curH > curW * 1.12;

  const flipped =
    (baseIsLandscape && curIsPortrait) || (baseIsPortrait && curIsLandscape);
  if (!flipped) return false;

  const expectedRotatedWidth = baseIsLandscape ? Math.min(baseW, baseH) : Math.max(baseW, baseH);
  return curW >= expectedRotatedWidth * 0.72;
};

/**
 * Pure viewport shrink evaluator: catches split-screen and floating windows
 * while ignoring soft keyboards on mobile and normal non-maximized desktop windows.
 */
export const evaluateViewportShrinkDimensions = (
  input: ViewportShrinkInput,
): ViewportAnomalyResult => {
  const {
    curW,
    curH,
    availW,
    availH,
    baseW,
    baseH,
    vvHeight,
    isTouch,
    isTyping,
    enteredFullscreen,
  } = input;

  if (curW <= 0 || curH <= 0) return { isSuspicious: false };

  const safeAvailW = Math.max(availW, 1);
  const safeAvailH = Math.max(availH, 1);
  const safeBaseW = Math.max(baseW, 1);
  const safeBaseH = Math.max(baseH, 1);

  const keyboardLikelyOpen =
    isTouch &&
    curW >= safeBaseW * 0.92 &&
    (isTyping || vvHeight < curH * 0.88);

  const widthDropRatio = curW / safeBaseW;
  const screenWidthRatio = curW / safeAvailW;

  // 1. Horizontal shrink:
  // - Any shrink > 22% relative to the student's stabilized baseline is suspicious.
  // - If fullscreen was active on desktop, dropping below 76% of screen width is suspicious.
  // - Even when starting non-maximized, a narrow snapped side-by-side desktop window (< 720px & < 52% of >=1024px screen) is suspicious.
  // Normal non-maximized windows (e.g. 1100px on 1920px where widthDropRatio === 1.0) do NOT false-trigger.
  const isHorizontalShrink =
    widthDropRatio < 0.78 ||
    (!isTouch && enteredFullscreen && screenWidthRatio < 0.76) ||
    (!isTouch && safeAvailW >= 1024 && curW < 720 && screenWidthRatio < 0.52);

  if (isHorizontalShrink) {
    return {
      isSuspicious: true,
      reason: "split_screen",
      detail: `Lebar jendela menyusut ke ${curW}px (${Math.round(screenWidthRatio * 100)}% layar)`,
    };
  }

  // 2. Vertical shrink (excluding mobile soft-keyboard)
  if (!keyboardLikelyOpen) {
    const heightDropRatio = curH / safeBaseH;
    const screenHeightRatio = curH / safeAvailH;

    if (isTouch) {
      if (heightDropRatio < 0.64 && screenHeightRatio < 0.66) {
        return {
          isSuspicious: true,
          reason: "split_screen",
          detail: `Tinggi layar menyusut ke ${curH}px (indikasi split-screen / jendela melayang)`,
        };
      }
    } else {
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

/**
 * Evaluates whether viewport dimensions shrank due to split-screen or a floating window,
 * carefully ignoring mobile soft-keyboard openings while typing.
 */
export const detectViewportShrinkAnomaly = (
  baseline: KioskScreenBaseline,
  enteredFullscreen: boolean,
  recentTypingFallback = false,
): ViewportAnomalyResult => {
  if (typeof window === "undefined") return { isSuspicious: false };

  const curW = window.innerWidth || document.documentElement.clientWidth || 0;
  const curH = window.innerHeight || document.documentElement.clientHeight || 0;

  return evaluateViewportShrinkDimensions({
    curW,
    curH,
    availW: window.screen?.availWidth || curW,
    availH: window.screen?.availHeight || curH,
    baseW: baseline.width,
    baseH: baseline.height,
    vvHeight: window.visualViewport?.height ?? curH,
    isTouch: isTouchCapableDevice() || isIOSWebKit(),
    isTyping: isTypingElementFocused() || recentTypingFallback,
    enteredFullscreen,
  });
};

export const AI_EXTENSION_PATTERN =
  /\b(?:monica|sider|liner|harpa|chatgpt|openai|claude|perplexity|merlin|maxai|quillbot|copilot|voila|elmo|gimme-summary|ai-sidebar|chatgpt-sidebar|cici|blackbox|questionai|gauth|brainly|photomath|deepai|phind)\b/i;

export const BENIGN_EXTENSION_PATTERN =
  /bitwarden|1password|onepassword|lastpass|dashlane|keeper|protonpass|roboform|nordpass|enpass|darkreader|dark-reader|grammarly|languagetool|ublock|adblock|adguard|kaspersky|avast|mcafee|norton|malwarebytes|volume-master|loom|screencastify|autofill|password-manager|accessibility|read-aloud|aria-live|honey|rakuten|metamask|phantom|idm|internet-download-manager/i;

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
 * Pure classifier deciding whether a foreign DOM node should be ignored,
 * safely neutralized (without instant lockout), or neutralized with strict lockout.
 */
export const classifyForeignElement = (
  input: ForeignElementInput,
): ExtensionScanResult => {
  const {
    descriptor,
    tagName,
    isWhitelisted,
    hasShadowRoot,
    hasCustomTagName,
    iframeSrc = "",
    isFloatingOverlay,
  } = input;

  if (isWhitelisted || BENIGN_EXTENSION_PATTERN.test(descriptor)) {
    return {
      detected: false,
      action: "ignore",
      enforceLock: false,
      neutralizedCount: 0,
    };
  }

  // 1. Translator widgets/bars -> neutralize cleanly without instant lockout
  if (TRANSLATE_EXTENSION_PATTERN.test(descriptor)) {
    return {
      detected: true,
      action: "neutralize_only",
      enforceLock: false,
      kind: "translate_extension",
      neutralizedCount: 1,
      label: "Terdeteksi pengaya penerjemah otomatis",
    };
  }

  // 2. Confirmed AI solver / assistant widgets -> neutralize AND enforce lock
  const combinedAiDescriptor = `${descriptor} ${iframeSrc}`;
  if (AI_EXTENSION_PATTERN.test(combinedAiDescriptor)) {
    return {
      detected: true,
      action: "neutralize_and_lock",
      enforceLock: true,
      kind: "ai_extension",
      neutralizedCount: 1,
      label: "Terdeteksi ekstensi AI atau asisten soal pada halaman ujian",
    };
  }

  // 3. Unknown custom extension tags, shadow hosts, foreign iframes, or floating overlays:
  // Neutralize safely without locking out students on benign browser/OS wrappers.
  const isExtensionIframe =
    tagName === "IFRAME" &&
    (/^(chrome|moz|safari|edge|ms-browser)-extension:/i.test(iframeSrc) ||
      !SAFE_EXTERNAL_SRC_PATTERN.test(iframeSrc));

  if (hasShadowRoot || hasCustomTagName || isExtensionIframe || isFloatingOverlay) {
    return {
      detected: true,
      action: "neutralize_only",
      enforceLock: false,
      kind: "foreign_overlay",
      neutralizedCount: 1,
      label: "Terdeteksi jendela atau elemen asing melayang di atas ujian",
    };
  }

  return {
    detected: false,
    action: "ignore",
    enforceLock: false,
    neutralizedCount: 0,
  };
};

/**
 * Inspects newly added DOM nodes outside #root (e.g. injected extension widgets/sidebars/overlays)
 * and neutralizes suspicious nodes safely without disturbing React's #root DOM tree.
 */
export const inspectAndNeutralizeForeignNode = (node: Node): ExtensionScanResult => {
  if (!(node instanceof HTMLElement)) {
    return { detected: false, action: "ignore", enforceLock: false, neutralizedCount: 0 };
  }

  const isWhitelisted = isWhitelistedAppElement(node);
  const descriptor = `${node.id || ""} ${typeof node.className === "string" ? node.className : ""} ${node.tagName} ${node.getAttribute("data-extension") || ""}`;

  const hasCustomTagName =
    node.tagName.includes("-") &&
    !node.tagName.startsWith("KATEX") &&
    !node.tagName.startsWith("MATH");
  const hasShadowRoot = Boolean(node.shadowRoot);
  const iframeSrc = node.tagName === "IFRAME" ? (node as HTMLIFrameElement).src || "" : "";

  let isFloatingOverlay = false;
  if (!isWhitelisted) {
    try {
      const computed = window.getComputedStyle(node);
      const isFloating =
        computed.position === "fixed" ||
        computed.position === "sticky" ||
        computed.position === "absolute";
      const zIndex = parseInt(computed.zIndex || "0", 10);
      const rect = node.getBoundingClientRect();
      const isVisibleOverlay =
        computed.display !== "none" &&
        computed.visibility !== "hidden" &&
        (rect.width >= 20 || rect.height >= 20);
      isFloatingOverlay = isFloating && isVisibleOverlay && (zIndex >= 10 || rect.width >= 60);
    } catch {
      // ignore computed style errors on detached nodes
    }
  }

  const classification = classifyForeignElement({
    descriptor,
    tagName: node.tagName,
    isWhitelisted,
    hasShadowRoot,
    hasCustomTagName,
    iframeSrc,
    isFloatingOverlay,
  });

  if (classification.action !== "ignore") {
    try {
      node.style.setProperty("display", "none", "important");
      if (classification.action === "neutralize_and_lock") {
        node.style.setProperty("pointer-events", "none", "important");
      }
      node.remove();
    } catch {
      // ignore
    }
  }

  return classification;
};

/**
 * Sweeps existing direct children of document.body and document.documentElement outside #root.
 */
export const sweepForeignRootOverlays = (): ExtensionScanResult => {
  if (typeof document === "undefined") {
    return { detected: false, action: "ignore", enforceLock: false, neutralizedCount: 0 };
  }

  let totalRemoved = 0;
  let enforceLock = false;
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
        if (res.enforceLock) enforceLock = true;
        if (!detectedKind || res.enforceLock) {
          detectedKind = res.kind;
          detectedLabel = res.label;
        }
      }
    }
  };

  inspectContainer(document.body);
  inspectContainer(document.documentElement);

  const action: ExtensionScanResult["action"] =
    totalRemoved === 0
      ? "ignore"
      : enforceLock
        ? "neutralize_and_lock"
        : "neutralize_only";

  return {
    detected: totalRemoved > 0,
    action,
    enforceLock,
    kind: detectedKind,
    neutralizedCount: totalRemoved,
    label: detectedLabel,
  };
};
