// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  computeServerClockOffsetMs,
  parseServerTimeFromResponse,
} from "../utils/serverClock";
import {
  AI_EXTENSION_PATTERN,
  isTouchOrientationFlip,
} from "../utils/kioskSecurity";

describe("Exam stability fixes: server clock, orientation flip, AI regex & visibility grace", () => {
  it("computes RTT-compensated server clock offset accurately", () => {
    const base = 1_765_000_000_000;
    // Device clock is 10 minutes ahead of server (RTT = 200ms)
    const offsetAhead = computeServerClockOffsetMs({
      serverTimeMs: base,
      requestStartedAtMs: base + 600_000 - 100,
      responseReceivedAtMs: base + 600_000 + 100,
    });
    expect(offsetAhead).toBe(-600_000);

    // Device clock is 5 minutes behind server
    const offsetBehind = computeServerClockOffsetMs({
      serverTimeMs: base + 300_000,
      requestStartedAtMs: base - 50,
      responseReceivedAtMs: base + 50,
    });
    expect(offsetBehind).toBe(300_000);

    // Sub-2s jitter returns 0 to avoid unnecessary timer churn
    expect(
      computeServerClockOffsetMs({
        serverTimeMs: base + 1200,
        requestStartedAtMs: base,
        responseReceivedAtMs: base + 40,
      }),
    ).toBe(0);

    // Invalid inputs or excessive RTT safely return 0
    expect(
      computeServerClockOffsetMs({
        serverTimeMs: base,
        requestStartedAtMs: base - 90_000,
        responseReceivedAtMs: base,
      }),
    ).toBe(0);
    expect(
      computeServerClockOffsetMs({
        serverTimeMs: NaN,
        requestStartedAtMs: base,
        responseReceivedAtMs: base + 10,
      }),
    ).toBe(0);
  });

  it("parses server time from JSON payload timestamp or HTTP Date header", () => {
    const expected = 1_765_000_000_000;
    expect(parseServerTimeFromResponse(expected, null)).toBe(expected);
    const iso = new Date(expected).toUTCString();
    expect(parseServerTimeFromResponse(undefined, iso)).toBe(expected);
    expect(parseServerTimeFromResponse("bad", "invalid-date")).toBeNull();
  });

  it("detects genuine touch orientation flips without ignoring real split-screen", () => {
    // Portrait -> Landscape rotation
    expect(
      isTouchOrientationFlip({
        baseW: 390,
        baseH: 844,
        curW: 844,
        curH: 390,
        isTouch: true,
      }),
    ).toBe(true);

    // Landscape -> Portrait rotation
    expect(
      isTouchOrientationFlip({
        baseW: 844,
        baseH: 390,
        curW: 390,
        curH: 844,
        isTouch: true,
      }),
    ).toBe(true);

    // Real mobile split-screen (390x760 -> 390x380) is NOT an orientation flip
    expect(
      isTouchOrientationFlip({
        baseW: 390,
        baseH: 760,
        curW: 390,
        curH: 380,
        isTouch: true,
      }),
    ).toBe(false);

    // Desktop resizes never trigger touch orientation flip
    expect(
      isTouchOrientationFlip({
        baseW: 1440,
        baseH: 900,
        curW: 700,
        curH: 900,
        isTouch: false,
      }),
    ).toBe(false);
  });

  it("tightens AI_EXTENSION_PATTERN with word boundaries to prevent substring false positives", () => {
    // Real AI extension descriptors must still match
    for (const match of [
      "monica-ai-widget MONICA-CHAT",
      "sider-sidebar-container",
      "questionai-solver-panel",
      "chatgpt-helper-root",
      "perplexity-overlay",
      "copilot-panel",
    ]) {
      expect(AI_EXTENSION_PATTERN.test(match)).toBe(true);
    }

    // Benign words containing AI tokens as substrings must NOT match
    for (const benign of [
      "outliner-container",
      "recliner-card",
      "harper-note",
      "pelmo-item",
      "insider-tip",
      "citrus-theme",
      "encircling-border",
      "consider-box",
    ]) {
      expect(AI_EXTENSION_PATTERN.test(benign)).toBe(false);
    }
  });

  it("wires visibility grace period, orientationchange, content exclusion, and server clock in useExamAntiCheat", () => {
    const content = fs.readFileSync(
      path.resolve(process.cwd(), "hooks/useExamAntiCheat.ts"),
      "utf8",
    );

    expect(content).toContain("VISIBILITY_LOCK_GRACE_MS = 5000");
    expect(content).toContain("syncServerClockOffset");
    expect(content).toContain("getServerNowMs()");
    expect(content).toContain("orientationchange");
    expect(content).toContain("isTouchOrientationFlip");
    expect(content).toContain("reason: 'tab_hidden'");
    expect(content).toContain(".student-question-text, .prose, [data-question-focus], article");
  });
});
