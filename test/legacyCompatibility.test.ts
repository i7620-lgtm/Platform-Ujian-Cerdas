import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  safeLocalStorage,
  safeSessionStorage,
  fallbackLocalStorage,
  fallbackSessionStorage,
  applyLegacyPolyfills,
} from "../utils/legacyPolyfills";
import { hydrateMathInContainer, normalizeLatex } from "../utils/mathRenderer";
import { convertLlmFormattingToHtml } from "../utils/llmTextFormatter";

describe("Legacy Device & Browser Compatibility", () => {
  beforeEach(() => {
    safeLocalStorage.clear();
    safeSessionStorage.clear();
  });

  describe("safeLocalStorage & safeSessionStorage resilience", () => {
    it("stores and retrieves items correctly under normal conditions", () => {
      safeLocalStorage.setItem("testKey", "testVal");
      expect(safeLocalStorage.getItem("testKey")).toBe("testVal");
      safeLocalStorage.removeItem("testKey");
      expect(safeLocalStorage.getItem("testKey")).toBeNull();
    });

    it("gracefully falls back to MemoryStorage if window.localStorage throws (Quota/Private Mode)", () => {
      const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      });

      try {
        // Must not throw error
        const result = safeLocalStorage.setItem("quota_test", "resilient_data");
        expect(result).toBe(false);
        // The value was still stored in memory fallback
        expect(fallbackLocalStorage.getItem("quota_test")).toBe("resilient_data");
        expect(safeLocalStorage.getItem("quota_test")).toBe("resilient_data");
      } finally {
        spy.mockRestore();
      }
    });

    it("gracefully falls back to MemoryStorage if window.sessionStorage throws", () => {
      const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new DOMException("SecurityError", "SecurityError");
      });

      try {
        const result = safeSessionStorage.setItem("sess_test", "sess_val");
        expect(result).toBe(false);
        expect(fallbackSessionStorage.getItem("sess_test")).toBe("sess_val");
        expect(safeSessionStorage.getItem("sess_test")).toBe("sess_val");
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe("Lookbehind-free Math LaTeX % Escaping", () => {
    it("escapes unescaped percent signs without crashing on older regex engines", () => {
      expect(normalizeLatex("50%")).toBe("50\\%");
      expect(normalizeLatex("Diskon 25% untuk pembeli")).toContain("25\\%");
      // Already escaped percent should not be double escaped
      expect(normalizeLatex("50\\%")).toBe("50\\%");
      // Double backslash (escaped backslash) followed by % should escape the %
      expect(normalizeLatex("50\\\\%")).toBe("50\\\\\\%");
    });
  });

  describe("Lookbehind-free LLM Markdown Formatting", () => {
    it("formats inline code without lookbehind errors", () => {
      const input = "Gunakan perintah `npm test` untuk menguji.";
      const html = convertLlmFormattingToHtml(input);
      expect(html).toContain("<code");
      expect(html).toContain("npm test");
    });

    it("formats bold, italic, and underline without lookbehind errors", () => {
      const input = "Teks **tebal**, teks *miring*, dan teks _garis bawah_.";
      const html = convertLlmFormattingToHtml(input);
      expect(html).toContain("<b>tebal</b>");
      expect(html).toContain("<i>miring</i>");
      expect(html).toContain("<u>garis bawah</u>");
    });

    it("preserves fill-in-the-blank questions with multiple underscores", () => {
      const input = "Ibu kota Indonesia adalah ______.";
      const html = convertLlmFormattingToHtml(input);
      expect(html).toContain("______");
      expect(html).not.toContain("<u>");
    });
  });

  describe("Standard Legacy Polyfills Verification", () => {
    it("ensures globalThis, crypto.randomUUID, Array.prototype.at, and structuredClone work", () => {
      applyLegacyPolyfills();

      // globalThis
      expect(typeof globalThis).toBe("object");

      // crypto.randomUUID produces standard RFC4122 v4 UUID
      const uuid = window.crypto.randomUUID();
      expect(typeof uuid).toBe("string");
      expect(uuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );

      // Array.prototype.at
      const arr = [10, 20, 30];
      expect(arr.at(-1)).toBe(30);
      expect(arr.at(0)).toBe(10);

      // String.prototype.at
      const str = "hello";
      expect(str.at(-1)).toBe("o");
      expect(str.at(1)).toBe("e");

      // Object.hasOwn
      const obj = { prop: 42 };
      expect(Object.hasOwn(obj, "prop")).toBe(true);
      expect(Object.hasOwn(obj, "toString")).toBe(false);

      // structuredClone
      const cloned = structuredClone({ a: 1, b: [2, 3] });
      expect(cloned).toEqual({ a: 1, b: [2, 3] });
      expect(cloned).not.toBe({ a: 1, b: [2, 3] });
    });
  });

  describe("Math Display Delimiter Hydration", () => {
    it("hydrates bracketed display LaTeX \\[...\\] inside question text containers", () => {
      const container = document.createElement("div");
      container.innerHTML =
        '<div class="student-question-text">Hitunglah nilai \\[\\frac{3}{4} + \\frac{1}{4}\\] berikut.</div>';

      hydrateMathInContainer(container);

      const qText = container.querySelector(".student-question-text")!;
      expect(qText.getAttribute("data-math-hydrated")).toBe("true");
      expect(qText.querySelector(".katex")).not.toBeNull();
    });
  });
});
