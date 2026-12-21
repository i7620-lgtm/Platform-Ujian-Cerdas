/**
 * Utilitas terpusat untuk mendeteksi, mengganti, dan memisahkan penanda baris
 * stimulus visual (`[STIMULUS]` / `[ai_svg]`) agar model 3D interaktif
 * (`scene3d`) selalu tampil pada baris tersendiri tepat di posisi yang diminta.
 */

export const STIMULUS_MARKER_SOURCE =
  "(?:<(p|div)[^>]*>(?:\\s|&nbsp;|<br\\s*\\/?>)*)?\\\\?\\[\\s*(?:ai_svg|STIMULUS)(?::\\s*[^\\]]*)?\\s*\\\\?\\](?:(?:\\s|&nbsp;|<br\\s*\\/?>)*<\\/\\1>)?";

export const hasStimulusMarker = (html: string | undefined | null): boolean => {
  if (!html) return false;
  return new RegExp(STIMULUS_MARKER_SOURCE, "i").test(html);
};

export const stripStimulusMarkers = (html: string | undefined | null): string => {
  if (!html) return "";
  return html.replace(new RegExp(STIMULUS_MARKER_SOURCE, "gi"), "").trim();
};

/**
 * Mengganti kemunculan PERTAMA penanda `[STIMULUS]` / `[ai_svg]` dengan
 * `replacement`, dan menghapus penanda duplikat berikutnya (jika ada).
 */
export const replaceFirstStimulusMarker = (
  html: string,
  replacement: string,
): { html: string; replaced: boolean } => {
  if (!html) return { html: "", replaced: false };
  let replaced = false;
  const result = html.replace(
    new RegExp(STIMULUS_MARKER_SOURCE, "gi"),
    () => {
      if (replaced) return "";
      replaced = true;
      return replacement;
    },
  );
  return { html: result, replaced };
};

/**
 * Memisahkan HTML menjadi segmen sebelum dan sesudah penanda stimulus 3D
 * (baik berupa tag `<span data-scene3d="true"></span>` maupun token `[STIMULUS]`/`[ai_svg]`).
 * Mengembalikan `hasMarker: false` jika tidak ada penanda di dalam HTML.
 */
export const splitHtmlByScene3dMarker = (
  html: string,
): { parts: string[]; hasMarker: boolean } => {
  if (!html) return { parts: [""], hasMarker: false };

  const SENTINEL = "___SCENE3D_SPLIT_SENTINEL___";

  // 1. Cek placeholder HTML `data-scene3d="true"` terlebih dahulu (dukung div bersarang)
  if (/data-scene3d\s*=\s*(?:"true"|'true'|true)/i.test(html)) {
    if (typeof DOMParser !== "undefined") {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");
      const nodes = Array.from(doc.querySelectorAll('[data-scene3d="true"]'));
      if (nodes.length > 0) {
        nodes.forEach((node, idx) => {
          if (idx === 0) {
            node.insertAdjacentText("beforebegin", SENTINEL);
          }
          node.remove();
        });
        return { parts: doc.body.innerHTML.split(SENTINEL), hasMarker: true };
      }
    }
    const dataAttrRegex =
      /<(div|span)[^>]*\bdata-scene3d\s*=\s*(?:"true"|'true'|true)[^>]*>(?:<(div|span)[^>]*>[\s\S]*?<\/\2>|[\s\S])*?<\/\1>/i;
    if (dataAttrRegex.test(html)) {
      let seen = false;
      const marked = html.replace(new RegExp(dataAttrRegex.source, "gi"), () => {
        if (seen) return "";
        seen = true;
        return SENTINEL;
      });
      return { parts: marked.split(SENTINEL), hasMarker: true };
    }
  }

  // 2. Cek penanda teks `[STIMULUS]` / `[ai_svg]`
  const replaced = replaceFirstStimulusMarker(html, SENTINEL);
  if (replaced.replaced) {
    return { parts: replaced.html.split(SENTINEL), hasMarker: true };
  }

  return { parts: [html], hasMarker: false };
};
