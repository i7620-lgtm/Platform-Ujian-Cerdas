/**
 * svgRepair.ts
 *
 * Utilitas sanitasi, perbaikan otomatis (auto-repair), normalisasi kontras,
 * isolasi skema terang permanen (#FFFFFF), dan pembekuan cetak PDF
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

const CSS_NAMED_COLORS: Record<string, [number, number, number, number]> = {
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  yellow: [255, 255, 0, 1],
  orange: [255, 165, 0, 1],
  amber: [245, 158, 11, 1],
  indigo: [75, 0, 130, 1],
  purple: [128, 0, 128, 1],
  violet: [238, 130, 238, 1],
  navy: [0, 0, 128, 1],
  teal: [0, 128, 128, 1],
  cyan: [0, 255, 255, 1],
  aqua: [0, 255, 255, 1],
  lime: [0, 255, 0, 1],
  emerald: [16, 185, 129, 1],
  rose: [244, 63, 94, 1],
  pink: [255, 192, 203, 1],
  brown: [165, 42, 42, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
  slate: [100, 116, 139, 1],
  silver: [192, 192, 192, 1],
  lightgray: [211, 211, 211, 1],
  lightgrey: [211, 211, 211, 1],
  darkgray: [169, 169, 169, 1],
  darkgrey: [169, 169, 169, 1],
  gold: [255, 215, 0, 1],
  transparent: [255, 255, 255, 0],
};

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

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

const getSvgFallbackBounds = (svgEl: SVGSVGElement): [number, number, number, number] => {
  const vb = parseViewBox(svgEl.getAttribute("viewBox"));
  if (vb) return vb;
  const widthAttr = Number(svgEl.getAttribute("width") || 0);
  const heightAttr = Number(svgEl.getAttribute("height") || 0);
  return [
    0,
    0,
    Number.isFinite(widthAttr) && widthAttr > 20 ? widthAttr : 480,
    Number.isFinite(heightAttr) && heightAttr > 20 ? heightAttr : 320,
  ];
};

const parseStyleMap = (styleStr: string | null): Map<string, string> => {
  const map = new Map<string, string>();
  if (!styleStr) return map;
  styleStr.split(";").forEach((part) => {
    const colonIdx = part.indexOf(":");
    if (colonIdx <= 0) return;
    const key = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part.slice(colonIdx + 1).trim();
    if (key && val) map.set(key, val);
  });
  return map;
};

const serializeStyleMap = (map: Map<string, string>): string => {
  const entries: string[] = [];
  map.forEach((v, k) => {
    if (v) entries.push(`${k}: ${v}`);
  });
  return entries.join("; ");
};

const applySvgLightIsolationStyle = (
  svgEl: SVGSVGElement,
  isGeometryShape: boolean,
): void => {
  const styleMap = parseStyleMap(svgEl.getAttribute("style"));
  styleMap.set("color-scheme", "light");
  styleMap.set("forced-color-adjust", "none");
  styleMap.set("color", "#0f172a");
  if (!isGeometryShape) {
    styleMap.set("background-color", "#ffffff");
  }
  const serialized = serializeStyleMap(styleMap);
  if (serialized) {
    svgEl.setAttribute("style", serialized);
  }
};

const parseCssColor = (rawColor: string | null | undefined): RgbaColor | null => {
  if (!rawColor) return null;
  const cleaned = rawColor.trim().toLowerCase();
  if (
    !cleaned ||
    cleaned === "none" ||
    cleaned === "currentcolor" ||
    cleaned === "inherit"
  ) {
    return null;
  }

  if (CSS_NAMED_COLORS[cleaned]) {
    const [r, g, b, a] = CSS_NAMED_COLORS[cleaned];
    return { r, g, b, a };
  }

  if (cleaned.startsWith("#")) {
    const hex = cleaned.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }

  const rgbMatch = cleaned.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch) {
    const rawParts = rgbMatch[1]
      .replace(/\//g, ",")
      .split(/[\s,]+/)
      .filter(Boolean);
    if (rawParts.length >= 3) {
      const parseChannel = (token: string): number => {
        if (token.endsWith("%")) {
          return Math.max(0, Math.min(255, (parseFloat(token) / 100) * 255));
        }
        return Math.max(0, Math.min(255, parseFloat(token)));
      };
      const r = parseChannel(rawParts[0]);
      const g = parseChannel(rawParts[1]);
      const b = parseChannel(rawParts[2]);
      let a = 1;
      if (rawParts[3] !== undefined) {
        a = rawParts[3].endsWith("%")
          ? Math.max(0, Math.min(1, parseFloat(rawParts[3]) / 100))
          : Math.max(0, Math.min(1, parseFloat(rawParts[3])));
      }
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    }
  }

  return null;
};

const blendOverWhite = (color: RgbaColor): RgbaColor => {
  const alpha = Math.max(0, Math.min(1, color.a));
  return {
    r: color.r * alpha + 255 * (1 - alpha),
    g: color.g * alpha + 255 * (1 - alpha),
    b: color.b * alpha + 255 * (1 - alpha),
    a: 1,
  };
};

const relativeLuminance = (color: RgbaColor): number => {
  const c = color.a < 1 ? blendOverWhite(color) : color;
  const toLinear = (v: number): number => {
    const srgb = v / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b)
  );
};

const contrastRatio = (fg: RgbaColor, bg: RgbaColor): number => {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
};

const resolveUrlFillColor = (
  paintVal: string,
  svgEl: SVGSVGElement,
): RgbaColor | null => {
  const match = paintVal.match(/url\s*\(\s*['"]?#([a-zA-Z_][\w-]*)['"]?\s*\)/i);
  if (!match) return null;
  const gradId = match[1];
  const defsTarget = Array.from(
    svgEl.querySelectorAll("linearGradient, radialGradient"),
  ).find((el) => el.getAttribute("id") === gradId);
  if (!defsTarget) return null;

  const stops = Array.from(defsTarget.querySelectorAll("stop"));
  const stopColors: RgbaColor[] = [];
  for (const stop of stops) {
    const styleMap = parseStyleMap(stop.getAttribute("style"));
    const rawStopColor =
      styleMap.get("stop-color") || stop.getAttribute("stop-color");
    const parsed = parseCssColor(rawStopColor);
    if (!parsed) continue;
    const rawStopOpacity =
      styleMap.get("stop-opacity") || stop.getAttribute("stop-opacity");
    const stopAlpha =
      rawStopOpacity !== undefined && rawStopOpacity !== null
        ? Math.max(0, Math.min(1, Number(rawStopOpacity)))
        : 1;
    stopColors.push({
      r: parsed.r,
      g: parsed.g,
      b: parsed.b,
      a: parsed.a * (Number.isFinite(stopAlpha) ? stopAlpha : 1),
    });
  }

  if (stopColors.length === 0) return null;
  const avg = stopColors.reduce(
    (acc, cur) => ({
      r: acc.r + cur.r,
      g: acc.g + cur.g,
      b: acc.b + cur.b,
      a: acc.a + cur.a,
    }),
    { r: 0, g: 0, b: 0, a: 0 },
  );
  return {
    r: avg.r / stopColors.length,
    g: avg.g / stopColors.length,
    b: avg.b / stopColors.length,
    a: avg.a / stopColors.length,
  };
};

const getExplicitPaintAttrOrStyle = (
  el: Element,
  prop: "fill" | "stroke",
): string | null => {
  const styleMap = parseStyleMap(el.getAttribute("style"));
  const inlineVal = styleMap.get(prop);
  if (inlineVal) return inlineVal;
  const attrVal = el.getAttribute(prop);
  return attrVal ? attrVal.trim() : null;
};

const resolveInheritedPaint = (
  el: Element,
  svgEl: SVGSVGElement,
  prop: "fill" | "stroke",
): string | null => {
  let cur: Element | null = el;
  while (cur) {
    const val = getExplicitPaintAttrOrStyle(cur, prop);
    if (val) return val;
    if (cur === svgEl) break;
    cur = cur.parentElement;
  }
  return null;
};

const getAccumulatedTranslate = (
  el: Element,
  svgEl: SVGSVGElement,
): [number, number] => {
  let tx = 0;
  let ty = 0;
  let cur: Element | null = el;
  while (cur) {
    const transform = cur.getAttribute("transform") || "";
    const regex = /translate\(\s*([+-]?\d*\.?\d+)(?:[\s,]+([+-]?\d*\.?\d+))?\s*\)/gi;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(transform)) !== null) {
      const dx = Number(m[1] || 0);
      const dy = Number(m[2] || 0);
      if (Number.isFinite(dx)) tx += dx;
      if (Number.isFinite(dy)) ty += dy;
    }
    if (cur === svgEl) break;
    cur = cur.parentElement;
  }
  return [tx, ty];
};

const parsePaintToOpaqueColor = (
  paintRaw: string | null,
  el: Element,
  svgEl: SVGSVGElement,
): RgbaColor | null => {
  if (!paintRaw) return null;
  const trimmed = paintRaw.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === "none" ||
    trimmed.toLowerCase() === "transparent" ||
    trimmed.toLowerCase() === "currentcolor" ||
    trimmed.toLowerCase() === "inherit"
  ) {
    return null;
  }

  let parsed: RgbaColor | null = null;
  if (/^url\s*\(/i.test(trimmed)) {
    parsed = resolveUrlFillColor(trimmed, svgEl);
  } else {
    parsed = parseCssColor(trimmed);
  }
  if (!parsed) return null;

  const styleMap = parseStyleMap(el.getAttribute("style"));
  const fillOpacityRaw =
    styleMap.get("fill-opacity") || el.getAttribute("fill-opacity");
  const opacityRaw = styleMap.get("opacity") || el.getAttribute("opacity");
  let alpha = parsed.a;
  if (fillOpacityRaw !== undefined && fillOpacityRaw !== null) {
    const fo = Number(fillOpacityRaw);
    if (Number.isFinite(fo)) alpha *= Math.max(0, Math.min(1, fo));
  }
  if (opacityRaw !== undefined && opacityRaw !== null) {
    const op = Number(opacityRaw);
    if (Number.isFinite(op)) alpha *= Math.max(0, Math.min(1, op));
  }
  if (alpha <= 0.05) return null;
  return blendOverWhite({ r: parsed.r, g: parsed.g, b: parsed.b, a: alpha });
};

interface PaintedBox {
  type: "rect" | "circle" | "ellipse";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  color: RgbaColor;
}

const WHITE_RGB: RgbaColor = { r: 255, g: 255, b: 255, a: 1 };

const isInsideNonRenderedDef = (el: Element): boolean =>
  el.closest("defs, clipPath, mask, marker, pattern") !== null;

const getTextEffectivePoint = (
  el: Element,
  svgEl: SVGSVGElement,
): [number, number] => {
  const parentText = el.closest("text");
  const rawX = el.getAttribute("x") ?? parentText?.getAttribute("x") ?? "0";
  const rawY = el.getAttribute("y") ?? parentText?.getAttribute("y") ?? "0";
  const x = parseFloat(rawX.split(/[\s,]+/)[0] || "0");
  const y = parseFloat(rawY.split(/[\s,]+/)[0] || "0");
  const [tx, ty] = getAccumulatedTranslate(el, svgEl);
  const safeX = Number.isFinite(x) ? x + tx : tx;
  const safeY = Number.isFinite(y) ? y + ty : ty;
  return [safeX, safeY];
};

const setExplicitSvgTextFill = (el: Element, hexColor: string): void => {
  el.setAttribute("fill", hexColor);
  const styleMap = parseStyleMap(el.getAttribute("style"));
  if (styleMap.has("fill")) {
    styleMap.set("fill", hexColor);
    const updated = serializeStyleMap(styleMap);
    if (updated) el.setAttribute("style", updated);
  }
};

/**
 * Normalizes SVG text & currentColor strokes so text never inherits dark-mode pale colors
 * or loses contrast on light/white cards (e.g., Sharp Aquos / Force-Dark & AI brochure cards),
 * while preserving intentional white text over dark/vivid colored headers/banners.
 */
export const normalizeSvgContrastInDom = (svgEl: SVGSVGElement): void => {
  if (svgEl.classList.contains("lucide")) return;

  // Replace currentColor strokes on primitives with explicit dark slate ink
  svgEl.querySelectorAll("path, line, rect, circle, ellipse, polygon, polyline").forEach((shape) => {
    if (isInsideNonRenderedDef(shape)) return;
    const strokeVal = getExplicitPaintAttrOrStyle(shape, "stroke");
    if (strokeVal && strokeVal.toLowerCase() === "currentcolor") {
      shape.setAttribute("stroke", "#0f172a");
      const styleMap = parseStyleMap(shape.getAttribute("style"));
      if (styleMap.get("stroke")?.toLowerCase() === "currentcolor") {
        styleMap.set("stroke", "#0f172a");
        shape.setAttribute("style", serializeStyleMap(styleMap));
      }
    }
    const fillVal = getExplicitPaintAttrOrStyle(shape, "fill");
    if (fillVal && fillVal.toLowerCase() === "currentcolor") {
      shape.setAttribute("fill", "#0f172a");
      const styleMap = parseStyleMap(shape.getAttribute("style"));
      if (styleMap.get("fill")?.toLowerCase() === "currentcolor") {
        styleMap.set("fill", "#0f172a");
        shape.setAttribute("style", serializeStyleMap(styleMap));
      }
    }
  });

  // Walk SVG children in document order so each <text>/<tspan> knows the painted background behind it
  const paintedBoxes: PaintedBox[] = [];
  const allNodes = Array.from(svgEl.querySelectorAll("*"));

  for (const node of allNodes) {
    if (isInsideNonRenderedDef(node)) continue;
    const tag = node.tagName.toLowerCase();

    if (tag === "rect" || tag === "circle" || tag === "ellipse") {
      const fillPaint = resolveInheritedPaint(node, svgEl, "fill");
      const resolvedBg = parsePaintToOpaqueColor(fillPaint, node, svgEl);
      if (!resolvedBg) continue;
      const [tx, ty] = getAccumulatedTranslate(node, svgEl);

      if (tag === "rect") {
        const x = (Number(node.getAttribute("x") || 0) || 0) + tx;
        const y = (Number(node.getAttribute("y") || 0) || 0) + ty;
        const w = Number(node.getAttribute("width") || 0);
        const h = Number(node.getAttribute("height") || 0);
        if (w > 0 && h > 0) {
          paintedBoxes.push({
            type: "rect",
            x1: x,
            y1: y,
            x2: x + w,
            y2: y + h,
            color: resolvedBg,
          });
        }
      } else if (tag === "circle") {
        const cx = (Number(node.getAttribute("cx") || 0) || 0) + tx;
        const cy = (Number(node.getAttribute("cy") || 0) || 0) + ty;
        const r = Math.max(0, Number(node.getAttribute("r") || 0));
        if (r > 0) {
          paintedBoxes.push({
            type: "circle",
            x1: cx - r,
            y1: cy - r,
            x2: cx + r,
            y2: cy + r,
            cx,
            cy,
            rx: r,
            ry: r,
            color: resolvedBg,
          });
        }
      } else {
        const cx = (Number(node.getAttribute("cx") || 0) || 0) + tx;
        const cy = (Number(node.getAttribute("cy") || 0) || 0) + ty;
        const rx = Math.max(0, Number(node.getAttribute("rx") || 0));
        const ry = Math.max(0, Number(node.getAttribute("ry") || 0));
        if (rx > 0 && ry > 0) {
          paintedBoxes.push({
            type: "ellipse",
            x1: cx - rx,
            y1: cy - ry,
            x2: cx + rx,
            y2: cy + ry,
            cx,
            cy,
            rx,
            ry,
            color: resolvedBg,
          });
        }
      }
      continue;
    }

    if (tag === "text" || tag === "tspan") {
      // Skip parent <text> if it only wraps child <tspan>s with no direct text nodes,
      // UNLESS the <text> itself carries missing/currentColor fill that <tspan>s inherit.
      const ownFill = getExplicitPaintAttrOrStyle(node, "fill");
      const inheritedFill = resolveInheritedPaint(node, svgEl, "fill");

      // Respect intentionally hollow/stroked text (fill="none" with visible stroke)
      if (inheritedFill && inheritedFill.toLowerCase() === "none") {
        const hasStroke = resolveInheritedPaint(node, svgEl, "stroke");
        if (hasStroke && hasStroke.toLowerCase() !== "none") continue;
      }

      const [px, py] = getTextEffectivePoint(node, svgEl);
      // Sample slightly above baseline since SVG text y is baseline
      const sampleY = py - 4;
      let bgColor: RgbaColor = WHITE_RGB;

      for (let i = paintedBoxes.length - 1; i >= 0; i--) {
        const box = paintedBoxes[i];
        if (box.type === "rect") {
          if (
            px >= box.x1 - 2 &&
            px <= box.x2 + 2 &&
            sampleY >= box.y1 - 4 &&
            sampleY <= box.y2 + 4
          ) {
            bgColor = box.color;
            break;
          }
        } else if (box.cx !== undefined && box.cy !== undefined && box.rx && box.ry) {
          const dx = (px - box.cx) / box.rx;
          const dy = (sampleY - box.cy) / box.ry;
          if (dx * dx + dy * dy <= 1.05) {
            bgColor = box.color;
            break;
          }
        }
      }

      const bgLum = relativeLuminance(bgColor);
      const isLightBg = bgLum > 0.45;
      const effectiveFillLower = (inheritedFill || "").trim().toLowerCase();

      // Case 1: missing fill, currentColor, inherit, or none-without-stroke
      if (
        !effectiveFillLower ||
        effectiveFillLower === "currentcolor" ||
        effectiveFillLower === "inherit" ||
        effectiveFillLower === "none"
      ) {
        if (tag === "text" || (ownFill && (ownFill.toLowerCase() === "currentcolor" || ownFill.toLowerCase() === "inherit"))) {
          setExplicitSvgTextFill(node, isLightBg ? "#0f172a" : "#ffffff");
        } else if (tag === "tspan" && !inheritedFill) {
          setExplicitSvgTextFill(node, isLightBg ? "#0f172a" : "#ffffff");
        }
        continue;
      }

      // Case 2: Concrete color fill — verify WCAG-safe readability against background
      const fgColor = parsePaintToOpaqueColor(inheritedFill, node, svgEl);
      if (!fgColor) continue;

      const ratio = contrastRatio(fgColor, bgColor);
      if (isLightBg && ratio < 3.5) {
        // Pale / ice-blue / white text accidentally placed on light/white brochure body -> force dark ink
        setExplicitSvgTextFill(node, "#0f172a");
      } else if (!isLightBg && bgLum <= 0.35 && ratio < 3.0) {
        // Dark text placed over very dark/saturated banner -> force crisp white ink
        setExplicitSvgTextFill(node, "#ffffff");
      }
    }
  }
};

/**
 * Inserts a solid #FFFFFF backdrop <rect> behind standalone stimulus SVGs when
 * no full-bleed opaque background <rect> exists yet, keeping transparent SVG diagrams
 * readable on any screen or print device.
 */
const ensureSvgWhiteBackdrop = (svgEl: SVGSVGElement): void => {
  if (
    svgEl.closest(".geometry-shape, .katex, .math-visual") ||
    svgEl.classList.contains("lucide")
  ) {
    return;
  }

  const [vx, vy, vw, vh] = getSvgFallbackBounds(svgEl);
  if (!(vw > 0 && vh > 0)) return;

  const existingBackdrop = svgEl.querySelector('rect[data-uc-canvas-bg="true"]');
  if (existingBackdrop) {
    existingBackdrop.setAttribute("x", String(vx));
    existingBackdrop.setAttribute("y", String(vy));
    existingBackdrop.setAttribute("width", String(vw));
    existingBackdrop.setAttribute("height", String(vh));
    existingBackdrop.setAttribute("fill", "#FFFFFF");
    return;
  }

  // Check top-level / early direct rects to see if SVG already paints a full-bleed opaque backdrop
  const rects = Array.from(svgEl.querySelectorAll("rect")).filter(
    (r) => !isInsideNonRenderedDef(r),
  );
  const hasFullBleedOpaqueBg = rects.some((r) => {
    const rw = Number(r.getAttribute("width") || 0);
    const rh = Number(r.getAttribute("height") || 0);
    const pctW = (r.getAttribute("width") || "").trim() === "100%";
    const pctH = (r.getAttribute("height") || "").trim() === "100%";
    const coversCanvas = (pctW || rw >= vw * 0.9) && (pctH || rh >= vh * 0.9);
    if (!coversCanvas) return false;
    const fill = resolveInheritedPaint(r, svgEl, "fill");
    const parsed = parsePaintToOpaqueColor(fill, r, svgEl);
    return parsed !== null;
  });

  if (hasFullBleedOpaqueBg) return;

  const doc = svgEl.ownerDocument;
  if (!doc) return;
  const bgRect = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("data-uc-canvas-bg", "true");
  bgRect.setAttribute("x", String(vx));
  bgRect.setAttribute("y", String(vy));
  bgRect.setAttribute("width", String(vw));
  bgRect.setAttribute("height", String(vh));
  bgRect.setAttribute("fill", "#FFFFFF");

  // Insert after <defs>/<title>/<desc>/<metadata> so definitions stay intact
  const firstDrawable = Array.from(svgEl.children).find((child) => {
    const tag = child.tagName.toLowerCase();
    return tag !== "defs" && tag !== "title" && tag !== "desc" && tag !== "metadata";
  });
  if (firstDrawable) {
    svgEl.insertBefore(bgRect, firstDrawable);
  } else {
    svgEl.appendChild(bgRect);
  }
};

/**
 * Computes conservative bounding limits from basic SVG geometric primitives and text labels
 * so clipped edges caused by external AI coordinates touching or exceeding the viewBox can be padded safely.
 */
const expandViewBoxIfClipped = (svgEl: SVGSVGElement): void => {
  const [vx, vy, vw, vh] = getSvgFallbackBounds(svgEl);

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
 * - Ensures xmlns, padded viewBox, permanent light isolation, white backdrop, and readable text contrast
 */
export const scopeSvgIdsInDom = (svgEl: SVGSVGElement, prefix: string): void => {
  if (!prefix) return;

  const idMap = new Map<string, string>();
  const registerScopedId = (el: Element) => {
    const rawId = el.getAttribute("id");
    if (!rawId) return;
    const trimmed = rawId.trim();
    if (!trimmed || trimmed.startsWith(prefix)) return;
    const nextId = `${prefix}${trimmed}`;
    idMap.set(trimmed, nextId);
    el.setAttribute("id", nextId);
  };

  registerScopedId(svgEl);
  svgEl.querySelectorAll("[id]").forEach(registerScopedId);
  if (idMap.size === 0) return;

  const rewriteUrlRefs = (value: string): string =>
    value.replace(
      /url\(\s*(['"]?)#([a-zA-Z_][\w.:-]*)\1\s*\)/g,
      (fullMatch, _quote, refId: string) => {
        const nextId = idMap.get(refId);
        return nextId ? `url(#${nextId})` : fullMatch;
      },
    );

  const elements: Element[] = [svgEl, ...Array.from(svgEl.querySelectorAll("*"))];
  for (const el of elements) {
    for (const attr of Array.from(el.attributes)) {
      const nameLower = attr.name.toLowerCase();
      const val = attr.value;
      if (!val) continue;

      if (nameLower === "href" || nameLower === "xlink:href") {
        const trimmed = val.trim();
        if (trimmed.startsWith("#")) {
          const nextId = idMap.get(trimmed.slice(1).trim());
          if (nextId) {
            el.setAttribute(attr.name, `#${nextId}`);
          }
        }
        continue;
      }

      if (/url\s*\(/i.test(val)) {
        const updated = rewriteUrlRefs(val);
        if (updated !== val) {
          el.setAttribute(attr.name, updated);
        }
      }
    }
  }
};

export const sanitizeSvgElementInDom = (
  svgEl: SVGSVGElement,
  options?: { forPrint?: boolean; scopeIdPrefix?: string },
): void => {
  if (!svgEl.getAttribute("xmlns")) {
    svgEl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }

  const isIconOrMath =
    svgEl.classList.contains("lucide") ||
    svgEl.closest(".katex, .math-visual") !== null;
  const isGeometryShape = svgEl.closest(".geometry-shape") !== null;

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
        const urlMatches: string[] = val.match(/url\s*\(\s*['"]?([^'")]+)['"]?\s*\)/gi) || [];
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
  if (!isGeometryShape && !isIconOrMath) {
    expandViewBoxIfClipped(svgEl);
  }

  ensureSvgIntrinsicDimensions(svgEl);

  if (!isIconOrMath) {
    applySvgLightIsolationStyle(svgEl, isGeometryShape);
    ensureSvgWhiteBackdrop(svgEl);
    normalizeSvgContrastInDom(svgEl);
  }

  if (options?.scopeIdPrefix && !isIconOrMath) {
    scopeSvgIdsInDom(svgEl, options.scopeIdPrefix);
  }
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
