import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ensureSvgIntrinsicDimensions,
  repairAndSanitizeAiSvgInHtml,
} from "../utils/svgRepair";
import { sanitizeHtml } from "../components/teacher/examUtils";
import { ChartRenderer } from "../components/ChartRenderer";
import { CartesianChart } from "../components/charts/CartesianChart";
import { VennChart } from "../components/charts/VennChart";
import { RelationChart } from "../components/charts/RelationChart";
import { VisualLightboxModal } from "../components/VisualLightboxModal";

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

  it("normalizes low-contrast, missing, and currentColor SVG text on light brochure bodies while keeping white text on dark/vivid banners", () => {
    const brochureSvg = `
      <p>Perhatikan brosur berikut dengan saksama!</p>
      <svg viewBox="0 0 480 320" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="hdrGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#ea580c" />
            <stop offset="100%" stop-color="#e11d48" />
          </linearGradient>
        </defs>
        <rect x="24" y="20" width="432" height="56" rx="12" fill="url(#hdrGrad)" />
        <text x="240" y="54" text-anchor="middle" fill="#ffffff" font-weight="bold">PAMERAN BUKU NUSANTARA</text>
        <rect x="24" y="84" width="432" height="210" rx="10" fill="#eff6ff" stroke="#bfdbfe" />
        <text x="40" y="115">Hari/Tanggal</text>
        <text x="40" y="150" fill="currentColor">Waktu</text>
        <text x="40" y="185" fill="#dbeafe">Tempat</text>
        <text x="40" y="220" style="fill: #f8fafc; font-size: 13px;">Tiket</text>
        <text x="40" y="255" fill="#1e293b">Promo</text>
        <line x1="36" y1="128" x2="444" y2="128" stroke="currentColor" />
      </svg>
    `;

    const sanitized = sanitizeHtml(brochureSvg);
    const doc = new DOMParser().parseFromString(sanitized, "text/html");
    const svg = doc.querySelector("svg")!;

    // White backdrop rect inserted behind brochure
    const bgRect = svg.querySelector('rect[data-uc-canvas-bg="true"]');
    expect(bgRect).not.toBeNull();
    expect(bgRect?.getAttribute("fill")).toBe("#FFFFFF");

    // Light isolation style stamped on root <svg>
    const rootStyle = svg.getAttribute("style") || "";
    expect(rootStyle).toContain("background-color: #ffffff");

    const texts = Array.from(svg.querySelectorAll("text"));
    const byLabel = (label: string) =>
      texts.find((t) => (t.textContent || "").includes(label));

    // Orange-red gradient header keeps white text
    expect(byLabel("PAMERAN BUKU NUSANTARA")?.getAttribute("fill")).toBe("#ffffff");

    // Table body rows become sharp dark slate ink
    expect(byLabel("Hari/Tanggal")?.getAttribute("fill")).toBe("#0f172a");
    expect(byLabel("Waktu")?.getAttribute("fill")).toBe("#0f172a");
    expect(byLabel("Tempat")?.getAttribute("fill")).toBe("#0f172a");
    expect(byLabel("Tiket")?.getAttribute("fill")).toBe("#0f172a");
    expect(byLabel("Tiket")?.getAttribute("style")).toContain("#0f172a");

    // Already dark row preserves its crisp dark color
    expect(byLabel("Promo")?.getAttribute("fill")).toBe("#1e293b");

    // currentColor stroke replaced with dark ink
    expect(svg.querySelector("line")?.getAttribute("stroke")).toBe("#0f172a");
  });

  it("scopes SVG gradient, filter, clipPath, and href IDs in print mode to avoid hidden screen DOM collisions", () => {
    const dualSvgHtml = `
      <svg viewBox="0 0 460 280" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="hdrGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#f97316" />
            <stop offset="100%" stop-color="#db2777" />
          </linearGradient>
          <filter id="cardShadow"><feDropShadow dx="0" dy="2" stdDeviation="2" /></filter>
          <clipPath id="panelClip"><rect x="20" y="20" width="420" height="240" rx="12" /></clipPath>
          <path id="curvePath" d="M 40 48 L 400 48" />
        </defs>
        <g clip-path="url(#panelClip)" filter="url(#cardShadow)">
          <rect x="20" y="20" width="420" height="56" fill="url(#hdrGrad)" />
          <text x="230" y="54" text-anchor="middle" fill="#ffffff"><textPath href="#curvePath">PAMERAN BUKU NUSANTARA</textPath></text>
        </g>
      </svg>
      <svg viewBox="0 0 400 200" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="hdrGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#2563eb" />
            <stop offset="100%" stop-color="#0ea5e9" />
          </linearGradient>
        </defs>
        <rect x="10" y="10" width="380" height="44" style="fill: url(#hdrGrad);" />
      </svg>
    `;

    const screenHtml = sanitizeHtml(dualSvgHtml);
    const printHtml = sanitizeHtml(dualSvgHtml, { forPrint: true });

    const screenDoc = new DOMParser().parseFromString(screenHtml, "text/html");
    const printDoc = new DOMParser().parseFromString(printHtml, "text/html");

    const screenGradId = screenDoc.querySelector("linearGradient")?.getAttribute("id");
    const printGrads = Array.from(printDoc.querySelectorAll("linearGradient"));

    expect(screenGradId).toBe("hdrGrad");
    expect(printGrads).toHaveLength(2);
    const firstPrintGradId = printGrads[0].getAttribute("id") || "";
    const secondPrintGradId = printGrads[1].getAttribute("id") || "";

    expect(firstPrintGradId).toMatch(/^svgp-[a-z0-9]+-0-hdrGrad$/);
    expect(secondPrintGradId).toMatch(/^svgp-[a-z0-9]+-1-hdrGrad$/);
    expect(firstPrintGradId).not.toBe(screenGradId);
    expect(firstPrintGradId).not.toBe(secondPrintGradId);

    // References inside each SVG updated cleanly to match its scoped ID
    const firstRectFill = printDoc.querySelectorAll("svg")[0].querySelectorAll("rect")[2]?.getAttribute("fill");
    const secondRectStyle = printDoc.querySelectorAll("svg")[1].querySelectorAll("rect")[1]?.getAttribute("style") || "";
    expect(firstRectFill).toBe(`url(#${firstPrintGradId})`);
    expect(secondRectStyle).toContain(`url(#${secondPrintGradId})`);

    const scopedGroup = printDoc.querySelectorAll("svg")[0].querySelector("g");
    expect(scopedGroup?.getAttribute("clip-path")).toMatch(/^url\(#svgp-[a-z0-9]+-0-panelClip\)$/);
    expect(scopedGroup?.getAttribute("filter")).toMatch(/^url\(#svgp-[a-z0-9]+-0-cardShadow\)$/);

    const scopedTextPathHref = printDoc.querySelectorAll("svg")[0].querySelector("textPath")?.getAttribute("href");
    expect(scopedTextPathHref).toMatch(/^#svgp-[a-z0-9]+-0-curvePath$/);
  });

  it("renders ChartRenderer, CartesianChart, VennChart, RelationChart, and VisualLightboxModal on permanent solid white surfaces without dark mode classes", () => {
    const chartRendererHtml = renderToStaticMarkup(
      React.createElement(ChartRenderer, {
        data: {
          type: "venn",
          title: "Diagram Venn",
          labels: ["A", "B"],
          datasets: [{ label: "S", data: [3, 5, 2, 1, 11] }],
        },
      }),
    );
    expect(chartRendererHtml).toContain("bg-white text-slate-900");
    expect(chartRendererHtml).toContain("color-scheme:light");
    expect(chartRendererHtml).not.toContain("dark:bg-slate-900");

    const cartesianHtml = renderToStaticMarkup(
      React.createElement(CartesianChart, {
        data: {
          type: "cartesian",
          title: "Titik Koordinat",
          labels: [],
          datasets: [{ label: "A", data: [{ x: 2, y: 3, label: "A(2,3)" }] }],
        },
      }),
    );
    expect(cartesianHtml).toContain("bg-white");
    expect(cartesianHtml).toContain('fill="#FFFFFF"');
    expect(cartesianHtml).not.toContain("dark:bg-slate-900");
    expect(cartesianHtml).not.toContain("dark:fill-");

    const vennHtml = renderToStaticMarkup(
      React.createElement(VennChart, {
        data: {
          type: "venn",
          labels: ["Matematika", "IPA"],
          datasets: [{ label: "Siswa", data: [10, 8, 4, 2, 24] }],
        },
      }),
    );
    expect(vennHtml).toContain("bg-white");
    expect(vennHtml).toContain('fill="#FFFFFF"');

    const relationHtml = renderToStaticMarkup(
      React.createElement(RelationChart, {
        data: {
          type: "relation",
          labels: ["A", "B"],
          datasets: [
            { label: "Domain", data: ["1", "2"] },
            { label: "Kodomain", data: ["x", "y"] },
            { label: "Relasi", data: ["0,0", "1,1"] },
          ],
        },
      }),
    );
    expect(relationHtml).toContain("bg-white");
    expect(relationHtml).toContain('fill="#FFFFFF"');

    const lightboxHtml = renderToStaticMarkup(
      React.createElement(VisualLightboxModal, {
        initialData: {
          svgHtml: '<svg viewBox="0 0 200 100"><text x="20" y="50">Halo</text></svg>',
          title: "Zoom SVG",
        },
      }),
    );
    expect(lightboxHtml).toContain("bg-white text-slate-900");
    expect(lightboxHtml).toContain("color-scheme:light");
    expect(lightboxHtml).toContain('fill="#0f172a"');
    expect(lightboxHtml).not.toContain("bg-white dark:bg-slate-900");
  });
});
