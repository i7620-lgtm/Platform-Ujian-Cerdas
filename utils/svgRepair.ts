/**
 * svgRepair.ts
 *
 * Utilitas sanitasi, perbaikan otomatis (auto-repair), dan pembekuan cetak PDF
 * untuk SVG buatan AI luar maupun SVG SMIL animasi native.
 */

const SAFE_INTERNAL_FRAGMENT_RE = /^#[a-zA-Z_][\w-]*$/;

const FORBIDDEN_SVG_TAGS = new Set([
  "script",
  "style",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "applet",
  "audio",
  "video",
]);

const SMIL_TAG_NAMES = new Set([
  "animate",
  "animatetransform",
  "animatemotion",
  "set",
  "mpath",
]);

const isForbiddenAttrName = (name: string): boolean => {
  const lower = name.toLowerCase();
  if (lower.startsWith("on")) return true; // onbegin, onend, onrepeat, onclick, onload, etc.
  if (lower === "formaction" || lower === "srcdoc") return true;
  return false;
};

const parseViewBox = (
  vbAttr: string | null,
): [number, number, number, number] | null => {
  if (!vbAttr) return null;
  const nums = vbAttr
    .trim()
    .split(/[\s,]+/)
    .map((n) => Number(n));
  if (
    nums.length === 4 &&
    nums.every((n) => Number.isFinite(n)) &&
    nums[2] > 0 &&
    nums[3] > 0
  ) {
    return [nums[0], nums[1], nums[2], nums[3]];
  }
  return null;
};

/**
 * Computes conservative bounding limits from basic SVG geometric primitives and text labels
 * so clipped edges caused by external AI coordinates touching or exceeding the viewBox can be padded safely.
 */
const expandViewBoxIfClipped = (svgEl: SVGSVGElement): void => {
  const vb = parseViewBox(svgEl.getAttribute("viewBox"));
  const widthAttr = Number(svgEl.getAttribute("width") || 0);
  const heightAttr = Number(svgEl.getAttribute("height") || 0);

  const [vx, vy, vw, vh] = vb || [
    0,
    0,
    Number.isFinite(widthAttr) && widthAttr > 20 ? widthAttr : 480,
    Number.isFinite(heightAttr) && heightAttr > 20 ? heightAttr : 320,
  ];

  let minX = vx;
  let minY = vy;
  let maxX = vx + vw;
  let maxY = vy + vh;

  const includePoint = (x: number, y: number, padX = 8, padY = 8) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // Ignore extreme outliers clearly caused by huge decorative backgrounds
    if (Math.abs(x) > 4000 || Math.abs(y) > 4000) return;
    minX = Math.min(minX, x - padX);
    minY = Math.min(minY, y - padY);
    maxX = Math.max(maxX, x + padX);
    maxY = Math.max(maxY, y + padY);
  };

  svgEl.querySelectorAll("circle").forEach((el) => {
    const cx = Number(el.getAttribute("cx") || 0);
    const cy = Number(el.getAttribute("cy") || 0);
    const r = Math.max(0, Number(el.getAttribute("r") || 0));
    includePoint(cx - r, cy - r, 8, 8);
    includePoint(cx + r, cy + r, 8, 8);
  });

  svgEl.querySelectorAll("ellipse").forEach((el) => {
    const cx = Number(el.getAttribute("cx") || 0);
    const cy = Number(el.getAttribute("cy") || 0);
    const rx = Math.max(0, Number(el.getAttribute("rx") || 0));
    const ry = Math.max(0, Number(el.getAttribute("ry") || 0));
    includePoint(cx - rx, cy - ry, 8, 8);
    includePoint(cx + rx, cy + ry, 8, 8);
  });

  svgEl.querySelectorAll("line").forEach((el) => {
    includePoint(Number(el.getAttribute("x1") || 0), Number(el.getAttribute("y1") || 0), 10, 10);
    includePoint(Number(el.getAttribute("x2") || 0), Number(el.getAttribute("y2") || 0), 10, 10);
  });

  svgEl.querySelectorAll("polygon, polyline").forEach((el) => {
    const pts = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
    for (let i = 0; i + 1 < pts.length; i += 2) {
      includePoint(pts[i], pts[i + 1], 10, 10);
    }
  });

  svgEl.querySelectorAll("text").forEach((el) => {
    const x = Number(el.getAttribute("x") || 0);
    const y = Number(el.getAttribute("y") || 0);
    const fontSize = Math.max(10, Number(el.getAttribute("font-size") || 13));
    const textLen = (el.textContent || "").trim().length;
    const estHalfW = Math.min(180, Math.max(20, textLen * fontSize * 0.32));
    const anchor = (el.getAttribute("text-anchor") || "start").toLowerCase();
    if (anchor === "middle") {
      includePoint(x - estHalfW, y - fontSize, 8, 8);
      includePoint(x + estHalfW, y + fontSize * 0.5, 8, 8);
    } else if (anchor === "end") {
      includePoint(x - estHalfW * 2, y - fontSize, 8, 8);
      includePoint(x, y + fontSize * 0.5, 8, 8);
    } else {
      includePoint(x, y - fontSize, 8, 8);
      includePoint(x + estHalfW * 2, y + fontSize * 0.5, 8, 8);
    }
  });

  const newW = Math.max(vw, maxX - minX);
  const newH = Math.max(vh, maxY - minY);
  svgEl.setAttribute(
    "viewBox",
    `${Math.round(minX)} ${Math.round(minY)} ${Math.round(newW)} ${Math.round(newH)}`,
  );
};

const SMIL_HEAVY_FILTER_TAGS = new Set([
  "filter",
  "fedropshadow",
  "fegaussianblur",
  "feoffset",
  "fecolormatrix",
  "femerge",
  "femergenode",
  "feblend",
]);

/**
 * Validates and repairs a single <svg> element in-place:
 * - Strips dangerous tags (<script>, <style>, <foreignObject>) and on* event handlers
 * - Restricts href/xlink:href inside SVG to internal #fragment-id references only
 * - Strips heavy raster filters inside SMIL-animated SVGs to avoid CPU raster lag
 * - Ensures xmlns and padded viewBox
 */
export const sanitizeSvgElementInDom = (
  svgEl: SVGSVGElement,
  options?: { forPrint?: boolean },
): void => {
  if (!svgEl.getAttribute("xmlns")) {
    svgEl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }

  const hasSmilInSvg =
    !options?.forPrint &&
    svgEl.querySelector("animate, animateTransform, animateMotion, set") !== null;
  let staticFilterCount = 0;

  // Strip dangerous child tags & unsafe attributes
  const allNodes = Array.from(svgEl.querySelectorAll("*"));
  for (const node of allNodes) {
    const tagLower = node.tagName.toLowerCase();
    if (FORBIDDEN_SVG_TAGS.has(tagLower)) {
      node.remove();
      continue;
    }
    if (options?.forPrint && SMIL_TAG_NAMES.has(tagLower)) {
      node.remove();
      continue;
    }
    if (hasSmilInSvg && SMIL_HEAVY_FILTER_TAGS.has(tagLower)) {
      node.remove();
      continue;
    }
    if (!hasSmilInSvg && tagLower === "filter") {
      staticFilterCount++;
      if (staticFilterCount > 2) {
        node.remove();
        continue;
      }
    }

    if (tagLower === "fegaussianblur") {
      const stdDev = Number(node.getAttribute("stdDeviation") || 0);
      if (Number.isFinite(stdDev) && stdDev > 2.5) {
        node.setAttribute("stdDeviation", "2.5");
      }
    }

    const attrs = Array.from(node.attributes);
    for (const attr of attrs) {
      const nameLower = attr.name.toLowerCase();
      const val = attr.value.trim();

      if (isForbiddenAttrName(nameLower)) {
        node.removeAttribute(attr.name);
        continue;
      }

      if (hasSmilInSvg && nameLower === "filter") {
        node.removeAttribute(attr.name);
        continue;
      }

      if (nameLower === "style" && /will-change\s*:/i.test(val)) {
        const cleanedWillChange = val
          .replace(/will-change\s*:[^;]+;?/gi, "")
          .trim();
        if (cleanedWillChange) {
          node.setAttribute(attr.name, cleanedWillChange);
        } else {
          node.removeAttribute(attr.name);
          continue;
        }
      }

      // Restrict href / xlink:href inside SVG to internal #id fragments only (for <mpath>, <use>, <textPath>, gradients)
      if (nameLower === "href" || nameLower === "xlink:href") {
        if (!SAFE_INTERNAL_FRAGMENT_RE.test(val)) {
          node.removeAttribute(attr.name);
        }
        continue;
      }

      // Guard style attributes or url(...) references from external URLs
      if (
        (nameLower === "style" ||
          nameLower === "fill" ||
          nameLower === "stroke" ||
          nameLower === "filter" ||
          nameLower === "clip-path" ||
          nameLower === "mask" ||
          nameLower === "marker-start" ||
          nameLower === "marker-mid" ||
          nameLower === "marker-end") &&
        /url\s*\(/i.test(val)
      ) {
        const urlMatches = val.match(/url\s*\(\s*['"]?([^'")]+)['"]?\s*\)/gi) || [];
        const hasUnsafeUrl = urlMatches.some((m) => {
          const inner = m.replace(/^url\s*\(\s*['"]?|['"]?\s*\)$/gi, "").trim();
          return !SAFE_INTERNAL_FRAGMENT_RE.test(inner);
        });
        if (hasUnsafeUrl) {
          node.removeAttribute(attr.name);
        } else if (hasSmilInSvg && nameLower === "style" && /filter\s*:/i.test(val)) {
          const cleanedStyle = val.replace(/filter\s*:[^;]+;?/gi, "").trim();
          if (cleanedStyle) {
            node.setAttribute(attr.name, cleanedStyle);
          } else {
            node.removeAttribute(attr.name);
          }
        }
      }
    }
  }

  // Also strip forbidden attributes on root <svg> itself
  for (const attr of Array.from(svgEl.attributes)) {
    if (isForbiddenAttrName(attr.name)) {
      svgEl.removeAttribute(attr.name);
    }
  }

  if (!svgEl.getAttribute("preserveAspectRatio")) {
    svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
  }

  // Expand viewBox slightly if labels or vertices touch/exceed boundaries
  if (!svgEl.closest(".geometry-shape")) {
    expandViewBoxIfClipped(svgEl);
  }

  ensureSvgIntrinsicDimensions(svgEl);
};

/**
 * Ensures standalone AI SVGs always carry numeric intrinsic width/height attributes derived
 * from their viewBox when omitted or percentage-based so shrink-to-fit wrappers cannot collapse them to 0x0.
 */
export const ensureSvgIntrinsicDimensions = (svgEl: SVGSVGElement): void => {
  if (
    svgEl.closest(".geometry-shape, .katex, .math-visual") ||
    svgEl.classList.contains("lucide")
  ) {
    return;
  }

  const vb = parseViewBox(svgEl.getAttribute("viewBox"));
  if (!vb) return;
  const [, , vw, vh] = vb;
  if (!(vw > 0 && vh > 0)) return;

  const rawW = (svgEl.getAttribute("width") || "").trim();
  const rawH = (svgEl.getAttribute("height") || "").trim();
  const hasFixedW = /^\d+(?:\.\d+)?(?:px)?$/i.test(rawW) && parseFloat(rawW) > 0;
  const hasFixedH = /^\d+(?:\.\d+)?(?:px)?$/i.test(rawH) && parseFloat(rawH) > 0;

  if (!hasFixedW) {
    svgEl.setAttribute("width", String(Math.round(vw)));
  }
  if (!hasFixedH) {
    svgEl.setAttribute("height", String(Math.round(vh)));
  }
};

/**
 * Repairs unclosed SVG tags and sanitizes/pads any <svg> blocks in raw AI output.
 */
export const repairAndSanitizeAiSvgInHtml = (rawHtml: string): string => {
  if (!rawHtml || typeof rawHtml !== "string") return "";

  let fixed = rawHtml;

  // Close unclosed <svg> blocks before block ends or EOF
  fixed = fixed.replace(
    /(<svg\b[^>]*>(?:(?!<\/svg>)[\s\S])*?)(<\/p>|<\/div>|$)/gi,
    (match, svgPart, tail) => {
      if (!/<\/svg>/i.test(svgPart)) {
        return `${svgPart}</svg>${tail}`;
      }
      return match;
    },
  );

  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return fixed;
  }

  if (!/<svg\b/i.test(fixed)) {
    return fixed;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<body>${fixed}</body>`, "text/html");
    const svgs = Array.from(doc.body.querySelectorAll("svg"));

    svgs.forEach((svg) => {
      sanitizeSvgElementInDom(svg as unknown as SVGSVGElement);

      // Ensure explicit responsive light-safe framing for AI-generated standalone SVGs
      if (!svg.closest(".geometry-shape") && !svg.closest(".katex")) {
        const cls = svg.getAttribute("class") || "";
        if (!cls.includes("ai-svg-visual")) {
          svg.setAttribute("class", `${cls} ai-svg-visual`.trim());
        }
      }
    });

    return doc.body.innerHTML;
  } catch {
    return fixed;
  }
};

/**
 * Checks whether an HTML string contains safe native SMIL SVG animation elements.
 */
export const hasSmilAnimationInHtml = (html: string): boolean => {
  if (!html) return false;
  return /<(?:animate|animateTransform|animateMotion|set)\b/i.test(html);
};

/**
 * Removes/freezes SMIL animation nodes cleanly for static PDF printouts.
 */
export const freezeSmilInHtml = (html: string): string => {
  if (!html || !hasSmilAnimationInHtml(html)) return html;
  return html.replace(
    /<(?:animate|animateTransform|animateMotion|set|mpath)\b[^>]*>(?:[\s\S]*?<\/(?:animate|animateTransform|animateMotion|set|mpath)>)?/gi,
    "",
  );
};
