import { ChartData } from "../types";
import { sanitizeSvgElementInDom } from "./svgRepair";

export interface LightboxData {
  src?: string;
  svgHtml?: string;
  htmlContent?: string;
  chartData?: ChartData;
  title?: string;
  alt?: string;
}

// Global helper to trigger the lightbox from any component
export function openVisualLightbox(data: LightboxData) {
  window.dispatchEvent(new CustomEvent("open-visual-lightbox", { detail: data }));
}

function parseSvgDimensionAttr(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed.endsWith("%")) return fallback;
  const parsed = parseFloat(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const FORBIDDEN_LIGHTBOX_TAGS = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "form",
  "style",
]);

const LIGHTBOX_URL_ATTRS = new Set(["href", "src", "xlink:href", "formaction", "action"]);

function isUnsafeLightboxUrl(value: string): boolean {
  const normalized = value.replace(/\s+/g, "").toLowerCase();
  return (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("data:text/html") ||
    normalized.startsWith("data:image/svg+xml")
  );
}

export function processSvgStringsInHtml(html: string): string {
  if (!html || typeof window === "undefined") return html;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const svgs = doc.querySelectorAll("svg");
    svgs.forEach((svg) => {
      if (!svg.getAttribute("viewBox")) {
        const w = parseSvgDimensionAttr(svg.getAttribute("width"), 500);
        const h = parseSvgDimensionAttr(svg.getAttribute("height"), 350);
        svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      }
      sanitizeSvgElementInDom(svg as unknown as SVGSVGElement);
      if (!svg.getAttribute("width")) {
        svg.setAttribute("width", "100%");
      }
    });
    // Defense-in-depth: remove dangerous non-SVG tags, event handlers, and unsafe URLs
    const allElements = Array.from(doc.body.querySelectorAll("*"));
    for (const el of allElements) {
      if (el.closest("svg")) continue;
      if (FORBIDDEN_LIGHTBOX_TAGS.has(el.tagName.toLowerCase())) {
        el.remove();
        continue;
      }
      for (const attr of Array.from(el.attributes)) {
        const nameLower = attr.name.toLowerCase();
        if (nameLower.startsWith("on") || nameLower === "srcdoc") {
          el.removeAttribute(attr.name);
        } else if (LIGHTBOX_URL_ATTRS.has(nameLower) && isUnsafeLightboxUrl(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    return doc.body.innerHTML;
  } catch (err) {
    console.warn("Failed to process SVG in lightbox HTML:", err);
    return "";
  }
}
