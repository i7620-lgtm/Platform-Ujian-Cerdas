import katex from "katex";
import "katex/dist/katex.min.css";
import { latexToIndonesianSpeech } from "./mathSpeech";

// Expose on window for any legacy or template consumers
if (typeof window !== "undefined") {
  (window as any).katex = katex;
}

/**
 * Promotes top-level \frac{a}{b} to \dfrac{a}{b} so inline fractions match question text legibility,
 * while preserving compact \frac inside exponents (^{...}), subscripts (_{...}), and nested fractions.
 */
export const promoteTopLevelFractions = (latex: string): string => {
  if (!latex || !latex.includes("\\frac")) return latex;

  let out = "";
  let i = 0;
  const braceStack: boolean[] = [];
  let protectedDepth = 0;
  let pendingProtectedArgs = 0;
  let expectScriptBrace = false;

  while (i < latex.length) {
    const ch = latex[i];

    if (ch === "\\") {
      // Check for \frac (not \dfrac, \tfrac, \cfrac, \fracfoo)
      if (
        latex.startsWith("\\frac", i) &&
        (i + 5 >= latex.length || !/[a-zA-Z]/.test(latex[i + 5]))
      ) {
        if (protectedDepth === 0 && !expectScriptBrace) {
          out += "\\dfrac";
          i += 5;
          pendingProtectedArgs = 2;
          continue;
        }
        expectScriptBrace = false;
        out += "\\frac";
        i += 5;
        continue;
      }

      // If \dfrac, \tfrac, \cfrac, protect their nested arguments as well
      if (
        (latex.startsWith("\\dfrac", i) ||
          latex.startsWith("\\tfrac", i) ||
          latex.startsWith("\\cfrac", i)) &&
        (i + 6 >= latex.length || !/[a-zA-Z]/.test(latex[i + 6]))
      ) {
        pendingProtectedArgs = 2;
      }

      expectScriptBrace = false;
      out += ch;
      if (i + 1 < latex.length) {
        out += latex[i + 1];
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (ch === "^" || ch === "_") {
      expectScriptBrace = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "{") {
      const isProtected = expectScriptBrace || pendingProtectedArgs > 0;
      expectScriptBrace = false;
      if (pendingProtectedArgs > 0) {
        pendingProtectedArgs -= 1;
      }
      braceStack.push(isProtected);
      if (isProtected) protectedDepth += 1;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "}") {
      const wasProtected = braceStack.pop();
      if (wasProtected) protectedDepth = Math.max(0, protectedDepth - 1);
      expectScriptBrace = false;
      out += ch;
      i += 1;
      continue;
    }

    if (!/\s/.test(ch)) {
      expectScriptBrace = false;
    }

    out += ch;
    i += 1;
  }

  return out;
};

/**
 * Normalizes and cleans LaTeX expressions to ensure high render compatibility with KaTeX.
 */
export const normalizeLatex = (latex: string): string => {
  if (!latex) return "";
  let clean = latex.trim();

  // Strip wrapping delimiters if passed accidentally
  if (clean.startsWith("$$") && clean.endsWith("$$") && clean.length >= 4) {
    clean = clean.slice(2, -2).trim();
  } else if (clean.startsWith("$") && clean.endsWith("$") && clean.length >= 2) {
    clean = clean.slice(1, -1).trim();
  } else if (clean.startsWith("\\[") && clean.endsWith("\\]") && clean.length >= 4) {
    clean = clean.slice(2, -2).trim();
  } else if (clean.startsWith("\\(") && clean.endsWith("\\)") && clean.length >= 4) {
    clean = clean.slice(2, -2).trim();
  }

  // Normalize multiple backslashes (common from JSON escaping)
  clean = clean.replace(/\\\\([a-zA-Z]+)/g, "\\$1");

  // Fix Unicode degree symbol
  clean = clean.replace(/°/g, "^{\\circ}");

  // Auto-escape '%' to avoid KaTeX treating it as a LaTeX line comment (without regex lookbehind for older browser compatibility)
  clean = clean.replace(/(\\*)%/g, (match, slashes) =>
    slashes.length % 2 === 0 ? slashes + "\\%" : match,
  );

  // Fix common unit formatting issues like \text{ cm}^3 or \text{cm}^3
  clean = clean.replace(/\\text\{\s*cm\s*\}\^([23])/g, "\\text{ cm}^$1");
  clean = clean.replace(/\\text\{\s*m\s*\}\^([23])/g, "\\text{ m}^$1");
  clean = clean.replace(/\\text\{\s*dm\s*\}\^([23])/g, "\\text{ dm}^$1");
  clean = clean.replace(/\\text\{\s*mm\s*\}\^([23])/g, "\\text{ mm}^$1");

  // Promote top-level \frac to \dfrac for readable inline fraction sizing
  clean = promoteTopLevelFractions(clean);

  // Handle multiline math with newline (\n) or dangling \\
  // If text contains newlines (\n) and is not already wrapped in a math environment (\begin{...})
  if (
    clean.includes("\n") &&
    !/\\begin\{(aligned|gathered|align|gather|cases|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|array)\}/i.test(clean)
  ) {
    const rawLines = clean
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (rawLines.length > 1) {
      // Clean up any trailing \\ from manual input before joining with \\
      const formattedLines = rawLines.map((l) =>
        l.endsWith("\\\\") ? l.slice(0, -2).trim() : l,
      );
      const hasAlignAmpersand = formattedLines.some((l) => l.includes("&"));
      const env = hasAlignAmpersand ? "aligned" : "gathered";
      clean = `\\begin{${env}}\n${formattedLines.join(" \\\\\n")}\n\\end{${env}}`;
    }
  }

  return clean;
};

const escapeAttrValue = (val: string): string =>
  val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const escapePlainTextHtml = (val: string): string =>
  val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const renderVisualInnerLatex = (cleanLatex: string, displayMode = false): string => {
  try {
    const k = (typeof window !== "undefined" && (window as any).katex) || katex;
    if (k && typeof k.renderToString === "function") {
      return k.renderToString(cleanLatex, {
        throwOnError: false,
        displayMode,
        output: "html",
        strict: false,
        trust: false,
      });
    }
  } catch (err) {
    console.warn("KaTeX rendering warning for:", cleanLatex, err);
  }

  // Escape HTML special characters before building fallback HTML
  const escapedLatex = cleanLatex
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  // Graceful HTML fallback for simple units/exponents if KaTeX is unavailable
  const fallbackHtml = escapedLatex
    .replace(/\\text\{\s*([^}]+)\s*\}/g, "$1")
    .replace(/\\mathrm\{\s*([^}]+)\s*\}/g, "$1")
    .replace(/\^([0-9]+|\{[0-9]+\})/g, (_, exp) => `<sup>${exp.replace(/[{}]/g, "")}</sup>`)
    .replace(/_([0-9]+|\{[0-9]+\})/g, (_, sub) => `<sub>${sub.replace(/[{}]/g, "")}</sub>`)
    .replace(/\\times/g, " × ")
    .replace(/\\div/g, " ÷ ")
    .replace(/\\pm/g, " ± ")
    .replace(/\\le/g, " ≤ ")
    .replace(/\\ge/g, " ≥ ")
    .replace(/\\neq/g, " ≠ ")
    .replace(/\\approx/g, " ≈ ");

  return `<span class="math-fallback font-mono">${fallbackHtml}</span>`;
};

const wrapMathVisualSpan = (
  cleanLatex: string,
  displayMode: boolean,
  prefix = "",
  suffix = "",
): string => {
  const rendered = renderVisualInnerLatex(cleanLatex, displayMode);
  const speech = latexToIndonesianSpeech(cleanLatex);
  const ariaAttrs = speech
    ? ` role="img" aria-label="${escapeAttrValue(speech)}"`
    : "";
  const styleAttr = displayMode
    ? 'style="display: block; text-align: center; margin: 0.5rem 0;"'
    : 'style="display: inline-block; vertical-align: baseline;"';

  return `${prefix}&#8203;<span class="math-visual" ${styleAttr} contenteditable="false" data-latex="${escapeAttrValue(cleanLatex)}"${ariaAttrs}><span aria-hidden="true">${rendered}</span></span>&#8203;${suffix}`;
};

const applyAccessibilityToMathElement = (el: Element, cleanLatex: string) => {
  const speech = latexToIndonesianSpeech(cleanLatex);
  if (speech) {
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", speech);
  }
  Array.from(el.children).forEach((child) => {
    child.setAttribute("aria-hidden", "true");
  });
};

/**
 * Renders a LaTeX string into KaTeX HTML with safe fallback and Indonesian screen-reader aria-label.
 */
export const renderLatexToString = (
  rawLatex: string,
  displayMode = false,
): string => {
  if (!rawLatex) return "";
  const cleanLatex = normalizeLatex(rawLatex);
  const rendered = renderVisualInnerLatex(cleanLatex, displayMode);
  const speech = latexToIndonesianSpeech(cleanLatex);

  if (!speech) return rendered;
  return `<span class="math-accessible-inline" role="img" aria-label="${escapeAttrValue(speech)}"><span aria-hidden="true">${rendered}</span></span>`;
};

/**
 * Enriches existing sanitized HTML containing .math-visual or standalone .katex elements
 * with natural Indonesian aria-labels for TalkBack and VoiceOver.
 */
export const enrichAccessibleMathHtml = (html: string): string => {
  if (!html) return "";
  if (
    !html.includes("math-visual") &&
    !html.includes("katex") &&
    !html.includes("math-fallback")
  ) {
    return html;
  }

  if (typeof window !== "undefined" && typeof DOMParser !== "undefined") {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<body>${html}</body>`, "text/html");
      let changed = false;

      doc.querySelectorAll(".math-visual[data-latex]").forEach((el) => {
        const latex = el.getAttribute("data-latex") || "";
        if (!latex) return;
        applyAccessibilityToMathElement(el, latex);
        changed = true;
      });

      doc.querySelectorAll(".katex").forEach((katexEl) => {
        if (katexEl.closest(".math-visual") || katexEl.closest(".math-accessible-inline")) {
          return;
        }
        const annotation = katexEl.querySelector('annotation[encoding="application/x-tex"]');
        const latex =
          katexEl.getAttribute("data-latex") || annotation?.textContent || "";
        if (!latex) return;
        const speech = latexToIndonesianSpeech(latex);
        if (speech) {
          katexEl.setAttribute("role", "img");
          katexEl.setAttribute("aria-label", speech);
          katexEl.querySelectorAll(".katex-html, .katex-mathml").forEach((part) => {
            part.setAttribute("aria-hidden", "true");
          });
          changed = true;
        }
      });

      return changed ? doc.body.innerHTML : html;
    } catch {
      return html;
    }
  }

  return html;
};

/**
 * Helper to convert math delimiters and naked math patterns within plain text into math-visual spans.
 * When escapePlainText is true (DOMParser decoded text nodes), non-math text is HTML-escaped so
 * raw inequalities (<, >) and previously sanitized entities cannot be resurrected as live HTML/mXSS.
 */
const convertTextToMathSpans = (text: string, escapePlainText = false): string => {
  if (!text) return "";
  let result = text;
  const tokens: string[] = [];
  let sentinel = "UCMATHTOKEN";
  if (escapePlainText) {
    while (result.includes(sentinel)) {
      sentinel += "X";
    }
  }

  const emitSpan = (html: string): string => {
    if (!escapePlainText) return html;
    const idx = tokens.length;
    tokens.push(html);
    return `${sentinel}_${idx}_`;
  };

  // 1. Process Block Math: $$...$$ or \[...\]
  result = result.replace(/\$\$([\s\S]+?)\$\$/g, (_, latex) => {
    const clean = normalizeLatex(latex);
    return emitSpan(wrapMathVisualSpan(clean, true));
  });

  result = result.replace(/\\\[([\s\S]+?)\\\]/g, (_, latex) => {
    const clean = normalizeLatex(latex);
    return emitSpan(wrapMathVisualSpan(clean, true));
  });

  // 2. Process Inline Math: $...$ or \(...\)
  result = result.replace(/\$([^$\n]+?)\$/g, (_, latex) => {
    const clean = normalizeLatex(latex);
    return emitSpan(wrapMathVisualSpan(clean, false));
  });

  result = result.replace(/\\\(([\s\S]+?)\\\)/g, (_, latex) => {
    const clean = normalizeLatex(latex);
    return emitSpan(wrapMathVisualSpan(clean, false));
  });

  // 3. Process un-delimited LaTeX fractions, roots, or units
  result = result.replace(
    /(?:^|\s)((\d+[\d.,]*\s*)?\\(?:text|mathrm)\{[^}]+\}\^[0-9]+|\\frac\{[^}]+\}\{[^}]+\}|\\sqrt(?:\[[^\]]+\])?\{[^}]+\})(?:$|\s)/g,
    (fullMatch, latexSnippet) => {
      const clean = normalizeLatex(latexSnippet);
      const prefix = fullMatch.startsWith(" ") ? " " : "";
      const suffix = fullMatch.endsWith(" ") ? " " : "";
      return emitSpan(wrapMathVisualSpan(clean, false, prefix, suffix));
    },
  );

  if (escapePlainText) {
    result = escapePlainTextHtml(result);
    if (tokens.length > 0) {
      const tokenRegex = new RegExp(`${sentinel}_(\\d+)_`, "g");
      result = result.replace(tokenRegex, (_, idxStr) => tokens[Number(idxStr)] ?? "");
    }
  }

  return result;
};

/**
 * Converts markdown/LaTeX delimiters ($...$, $$...$$, \(...\), \[...\])
 * inside an HTML string into properly rendered .math-visual spans.
 * Uses DOMParser and TreeWalker in browser environments to avoid touching existing HTML nodes.
 */
export const renderMathInHtml = (html: string): string => {
  if (!html) return "";

  // Quick check: if no math signs, return as-is
  if (
    !html.includes("$") &&
    !html.includes("\\(") &&
    !html.includes("\\[") &&
    !html.includes("\\frac") &&
    !html.includes("\\sqrt") &&
    !html.includes("\\text{") &&
    !html.includes("math-visual")
  ) {
    return html;
  }

  if (typeof window !== "undefined" && typeof DOMParser !== "undefined") {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<body>${html}</body>`, "text/html");

      // 1. First ensure any existing .math-visual elements have their KaTeX markup hydrated, aligned, and aria-labeled
      doc.querySelectorAll(".math-visual[data-latex]").forEach((el) => {
        const htmlEl = el as HTMLElement;
        const isBlock = htmlEl.style.display === "block";
        if (!isBlock && htmlEl.style.verticalAlign === "middle") {
          htmlEl.style.verticalAlign = "baseline";
        }
        const latex = el.getAttribute("data-latex") || "";
        const hasLegacySmallFrac =
          latex.includes("\\frac") &&
          Boolean(el.querySelector(".mfrac .katex-sizing.size3, .mfrac .sizing.size3"));
        if (!el.querySelector(".katex") || el.innerHTML.trim() === "" || hasLegacySmallFrac) {
          el.innerHTML = `<span aria-hidden="true">${renderVisualInnerLatex(latex, isBlock)}</span>`;
        }
        applyAccessibilityToMathElement(el, latex);
      });

      // 2. Find all text nodes that are not inside .math-visual, svg, script, style, code, pre
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
          let parent = node.parentElement;
          while (parent && parent !== doc.body) {
            const tag = parent.tagName.toLowerCase();
            if (
              tag === "script" ||
              tag === "style" ||
              tag === "code" ||
              tag === "pre" ||
              tag === "svg" ||
              tag === "math" ||
              parent.classList.contains("math-visual") ||
              parent.classList.contains("katex") ||
              parent.classList.contains("geometry-shape")
            ) {
              return NodeFilter.FILTER_REJECT;
            }
            parent = parent.parentElement;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });

      const textNodes: Text[] = [];
      let currentNode = walker.nextNode();
      while (currentNode) {
        textNodes.push(currentNode as Text);
        currentNode = walker.nextNode();
      }

      // 3. Convert any math delimiters in eligible text nodes
      for (const node of textNodes) {
        const text = node.nodeValue || "";
        const hasMath =
          /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\b\\frac\{[^}]+\}\{[^}]+\}|\b\\sqrt(?:\[[^\]]+\])?\{[^}]+\}/.test(
            text,
          );
        if (hasMath) {
          const tempSpan = doc.createElement("span");
          tempSpan.innerHTML = convertTextToMathSpans(text, true);
          node.parentNode?.replaceChild(tempSpan, node);
          while (tempSpan.firstChild) {
            tempSpan.parentNode?.insertBefore(tempSpan.firstChild, tempSpan);
          }
          tempSpan.parentNode?.removeChild(tempSpan);
        }
      }

      return doc.body.innerHTML;
    } catch (e) {
      console.warn("DOMParser math render fallback:", e);
    }
  }

  return convertTextToMathSpans(html);
};

/**
 * Hydrates all unrendered .math-visual elements and raw LaTeX nodes in a container.
 */
export const hydrateMathInContainer = (container: Element | Document = document) => {
  if (typeof window === "undefined" || !container) return;
  if (
    container instanceof Element &&
    (container.hasAttribute("data-math-ignore") ||
      container.closest("[data-math-ignore='true']"))
  ) {
    return;
  }

  // 1. Hydrate all .math-visual[data-latex] where KaTeX HTML is not yet present or uses legacy small inline fractions
  const mathVisuals = container.querySelectorAll(".math-visual[data-latex]:not([data-math-hydrated='true'])");
  mathVisuals.forEach((el) => {
    if (el.closest("[data-math-ignore='true']")) return;
    const htmlEl = el as HTMLElement;
    const displayMode = htmlEl.style.display === "block";
    if (!displayMode && htmlEl.style.verticalAlign === "middle") {
      htmlEl.style.verticalAlign = "baseline";
    }
    const latex = el.getAttribute("data-latex");
    const hasLegacySmallFrac =
      Boolean(latex && latex.includes("\\frac")) &&
      Boolean(el.querySelector(".mfrac .katex-sizing.size3, .mfrac .sizing.size3"));
    if (latex && (!el.querySelector(".katex") || el.innerHTML.trim() === "" || hasLegacySmallFrac)) {
      el.innerHTML = `<span aria-hidden="true">${renderVisualInnerLatex(latex, displayMode)}</span>`;
    }
    if (latex) {
      applyAccessibilityToMathElement(el, latex);
    }
    el.setAttribute("data-math-hydrated", "true");
  });

  // 2. Scan options and question content for unrendered math delimiters
  const textContainers = container.querySelectorAll(
    ".option-content:not([data-math-hydrated='true']), .student-question-text:not([data-math-hydrated='true']), .wysiwyg-content:not([data-math-hydrated='true']), .prose:not([data-math-hydrated='true'])",
  );
  textContainers.forEach((tc) => {
    // Avoid re-hydrating or interfering with active inputs, editable areas, ignored containers, or inside KaTeX
    if (
      tc.closest("[data-math-ignore='true']") ||
      tc.closest("[contenteditable='true']") ||
      tc.closest("input, textarea, .katex, .katex-html")
    ) {
      return;
    }
    if (tc.innerHTML.includes("$") || tc.innerHTML.includes("\\(") || tc.innerHTML.includes("\\[")) {
      // If it contains raw dollar or latex delimiters outside of .math-visual, re-render
      const hasUnrenderedMath = /(?:\$[^$\n]+\$|\$\$[\s\S]+?\$\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/.test(
        tc.innerHTML,
      );
      if (hasUnrenderedMath) {
        tc.innerHTML = renderMathInHtml(tc.innerHTML);
      }
    }
    tc.setAttribute("data-math-hydrated", "true");
  });
};

