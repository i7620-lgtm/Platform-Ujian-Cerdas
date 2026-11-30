import { describe, expect, it } from "vitest";
import {
  ensureSvgIntrinsicDimensions,
  repairAndSanitizeAiSvgInHtml,
} from "../utils/svgRepair";

describe("SVG Intrinsic Sizing & Repair", () => {
  it("hydrates numeric width and height from viewBox when missing or percentage-based", () => {
    const parser = new DOMParser();

    const docMissing = parser.parseFromString(
      '<svg viewBox="0 0 420 280"><rect width="420" height="280"/></svg>',
      "text/html",
    );
    const svgMissing = docMissing.querySelector("svg") as SVGSVGElement;
    ensureSvgIntrinsicDimensions(svgMissing);
    expect(svgMissing.getAttribute("width")).toBe("420");
    expect(svgMissing.getAttribute("height")).toBe("280");

    const docPct = parser.parseFromString(
      '<svg viewBox="0 0 500 340" width="100%" height="auto"><rect width="500" height="340"/></svg>',
      "text/html",
    );
    const svgPct = docPct.querySelector("svg") as SVGSVGElement;
    ensureSvgIntrinsicDimensions(svgPct);
    expect(svgPct.getAttribute("width")).toBe("500");
    expect(svgPct.getAttribute("height")).toBe("340");
  });

  it("preserves explicit pixel dimensions and ignores geometry/icon SVGs", () => {
    const parser = new DOMParser();

    const docFixed = parser.parseFromString(
      '<svg viewBox="0 0 420 280" width="320" height="213"><rect width="420" height="280"/></svg>',
      "text/html",
    );
    const svgFixed = docFixed.querySelector("svg") as SVGSVGElement;
    ensureSvgIntrinsicDimensions(svgFixed);
    expect(svgFixed.getAttribute("width")).toBe("320");
    expect(svgFixed.getAttribute("height")).toBe("213");

    const docIcon = parser.parseFromString(
      '<svg class="lucide" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>',
      "text/html",
    );
    const svgIcon = docIcon.querySelector("svg") as SVGSVGElement;
    ensureSvgIntrinsicDimensions(svgIcon);
    expect(svgIcon.getAttribute("width")).toBeNull();
  });

  it("populates dimensions on announcement SVGs during repairAndSanitizeAiSvgInHtml", () => {
    const raw =
      '<p>Perhatikan pengumuman berikut:</p><svg viewBox="0 0 460 300" xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="440" height="280" rx="12" fill="#2563eb"/><text x="230" y="48" text-anchor="middle" fill="#ffffff">PENGUMUMAN</text></svg>';
    const cleaned = repairAndSanitizeAiSvgInHtml(raw);
    expect(cleaned).toContain("PENGUMUMAN");
    expect(cleaned).toMatch(/width="4\d\d"/);
    expect(cleaned).toMatch(/height="3\d\d"/);
  });
});
