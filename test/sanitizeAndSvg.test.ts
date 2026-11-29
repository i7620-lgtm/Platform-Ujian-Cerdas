import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "../components/teacher/examUtils";
import {
  freezeSmilInHtml,
  hasSmilAnimationInHtml,
  repairAndSanitizeAiSvgInHtml,
  sanitizeSvgElementInDom,
} from "../utils/svgRepair";
import {
  isBlockedSvgDataUrl,
  isExternalRehostableImageUrl,
  isWhitelistedAudioUrl,
  isWhitelistedImageUrl,
  isWhitelistedVideoUrl,
} from "../utils/mediaWhitelist";

describe("HTML, SMIL 2D SVG & Media Whitelist Security", () => {
  it("strips dangerous XSS payloads while keeping safe formatting", () => {
    const dirty =
      '<p>Soal <b>Penting</b></p><script>alert(1)</script><img src="https://res.cloudinary.com/demo/image/upload/sample.jpg" onerror="alert(2)" />';
    const clean = sanitizeHtml(dirty);

    expect(clean).toContain("Soal");
    expect(clean).toContain("<b>Penting</b>");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onerror");
    expect(clean).toContain("https://res.cloudinary.com/demo/image/upload/sample.jpg");
  });

  it("enforces fail-closed media whitelist for images, audio, and video", () => {
    expect(isBlockedSvgDataUrl("data:image/svg+xml;utf8,<svg></svg>")).toBe(true);
    expect(isWhitelistedImageUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isWhitelistedImageUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isWhitelistedImageUrl("https://res.cloudinary.com/demo/image/upload/a.png")).toBe(true);
    expect(isWhitelistedImageUrl("https://evil.example.com/tracker.png")).toBe(false);

    expect(isWhitelistedAudioUrl("https://res.cloudinary.com/demo/video/upload/audio.mp3")).toBe(true);
    expect(isWhitelistedAudioUrl("https://evil.example.com/a.mp3")).toBe(false);

    expect(isWhitelistedVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isWhitelistedVideoUrl("https://evil.example.com/v.mp4")).toBe(false);

    expect(isExternalRehostableImageUrl("https://upload.wikimedia.org/pic.png")).toBe(true);
    expect(isExternalRehostableImageUrl("http://127.0.0.1/secret.png")).toBe(false);
    expect(isExternalRehostableImageUrl("http://169.254.169.254/latest/meta-data")).toBe(false);
  });

  it("preserves safe SMIL animations on screen and strips heavy filters + unsafe hrefs", () => {
    const smilHtml = `
      <div>
        <svg viewBox="0 0 200 100">
          <defs>
            <filter id="heavyShadow"><feDropShadow dx="2" dy="2" stdDeviation="6" /></filter>
            <path id="orbitTrack" d="M 20 50 L 180 50" />
          </defs>
          <circle cx="20" cy="50" r="10" filter="url(#heavyShadow)" onclick="alert(1)">
            <animate attributeName="cx" from="20" to="180" dur="3s" repeatCount="indefinite" onbegin="alert(2)" />
          </circle>
          <circle r="5">
            <animateMotion dur="3s" repeatCount="indefinite">
              <mpath href="#orbitTrack" />
            </animateMotion>
          </circle>
          <use href="https://evil.example.com/payload.svg#x" />
        </svg>
      </div>
    `;

    const screenClean = sanitizeHtml(smilHtml);
    expect(hasSmilAnimationInHtml(screenClean)).toBe(true);
    expect(screenClean).toContain("<animate");
    expect(screenClean).toContain("<mpath");
    expect(screenClean).toContain('href="#orbitTrack"');
    expect(screenClean).not.toContain("feDropShadow");
    expect(screenClean).not.toContain("heavyShadow");
    expect(screenClean).not.toContain("onclick");
    expect(screenClean).not.toContain("onbegin");
    expect(screenClean).not.toContain("evil.example.com");

    const printClean = sanitizeHtml(smilHtml, { forPrint: true });
    expect(hasSmilAnimationInHtml(printClean)).toBe(false);
    expect(printClean).toContain("<svg");
    expect(printClean).not.toContain("<animate");
    expect(printClean).not.toContain("<animateMotion");
    expect(printClean).not.toContain("<mpath");
  });

  it("repairs unclosed AI SVGs, pads clipped viewBox, and caps heavy Gaussian blur", () => {
    const raw = `<p>Perhatikan gambar:<svg viewBox="0 0 100 100"><defs><filter id="b"><feGaussianBlur stdDeviation="12"/></filter></defs><circle cx="95" cy="95" r="20" /><text x="110" y="50">Titik P</text></p>`;
    const repaired = repairAndSanitizeAiSvgInHtml(raw);

    expect(repaired).toContain("</svg>");
    expect(repaired).toContain("ai-svg-visual");
    expect(repaired).toContain('stdDeviation="2.5"');

    const doc = new DOMParser().parseFromString(repaired, "text/html");
    const svg = doc.querySelector("svg")!;
    const vb = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
    expect(vb.length).toBe(4);
    // Circle at 95 + 20 = 115 plus padding -> expanded past 100
    expect(vb[2]).toBeGreaterThan(100);
    expect(vb[3]).toBeGreaterThan(100);

    // Direct DOM helper check for print mode freezing
    expect(freezeSmilInHtml('<svg><animate attributeName="x" dur="2s"/></svg>')).not.toContain("<animate");
    const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svgEl.innerHTML = '<rect width="10" height="10"><animate attributeName="x" dur="1s"/></rect>';
    sanitizeSvgElementInDom(svgEl, { forPrint: true });
    expect(svgEl.querySelector("animate")).toBeNull();
  });
});
