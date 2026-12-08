import type { Question } from "../types";
import { uploadToCloudinary } from "../services/cloudinary";
import { supabase } from "../lib/supabase";
import {
  isBlockedSvgDataUrl,
  isExternalRehostableImageUrl,
  isSafeRasterDataImageUrl,
  isWhitelistedImageUrl,
} from "./mediaWhitelist";

const MAX_REHOST_BYTES = 4 * 1024 * 1024;
const ALLOWED_RASTER_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/avif",
]);

export interface RehostImageResult {
  url?: string;
  status: "whitelisted" | "rehosted" | "rejected";
  reason?: string;
}

export interface RehostHtmlResult {
  html: string;
  rehostedCount: number;
  rejectedUrls: string[];
}

export interface RehostOptions {
  examCode?: string;
  contextId?: string;
  /** Keep compressed raster data:image URL if CDN upload fails (e.g. unsaved draft/offline). */
  allowDataUrlFallback?: boolean;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Gagal membaca berkas gambar."));
    reader.readAsDataURL(blob);
  });
}

function reencodeRasterImageDataUrl(dataUrl: string, maxDim = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          reject(new Error("Dimensi gambar tidak valid."));
          return;
        }
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.max(1, Math.round((h * maxDim) / w));
            w = maxDim;
          } else {
            w = Math.max(1, Math.round((w * maxDim) / h));
            h = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/webp", 0.78));
      } catch {
        reject(new Error("Gagal mengonversi gambar ke format raster aman."));
      }
    };
    img.onerror = () => reject(new Error("Berkas tidak dapat dimuat sebagai gambar."));
    img.src = dataUrl;
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(",");
  const mime = header.match(/:(.*?);/)?.[1] || "image/webp";
  const bstr = atob(data);
  const u8 = new Uint8Array(bstr.length);
  for (let i = 0; i < bstr.length; i++) {
    u8[i] = bstr.charCodeAt(i);
  }
  return new Blob([u8], { type: mime });
}

async function uploadRasterDataUrlToOfficialCdn(
  dataUrl: string,
  options?: RehostOptions,
): Promise<string | null> {
  try {
    const cloudUrl = await uploadToCloudinary(dataUrl);
    if (cloudUrl && isWhitelistedImageUrl(cloudUrl)) {
      return cloudUrl;
    }
  } catch {
    // Fall back to Supabase Storage below
  }

  try {
    const examCode = (options?.examCode || "TEMP_IMPORT").trim().toUpperCase();
    const contextId = (options?.contextId || `ext_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "_");
    const blob = dataUrlToBlob(dataUrl);
    const ext = blob.type.includes("png") ? "png" : blob.type.includes("jpeg") ? "jpg" : "webp";
    const filename = `${examCode}/${contextId}_${Date.now()}.${ext}`;
    const { data } = await supabase.storage.from("soal").upload(filename, blob, {
      upsert: true,
      cacheControl: "31536000",
    });
    if (data) {
      const { data: pub } = supabase.storage.from("soal").getPublicUrl(filename);
      if (pub?.publicUrl && isWhitelistedImageUrl(pub.publicUrl)) {
        return pub.publicUrl;
      }
    }
  } catch {
    // Both CDN uploads unavailable
  }

  return null;
}

async function fetchExternalImageAsDataUrl(externalUrl: string): Promise<string | null> {
  // 1. Direct CORS fetch when remote host is HTTPS and permits CORS
  if (externalUrl.startsWith("https://")) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7_000);
      const res = await fetch(externalUrl, {
        mode: "cors",
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (res.ok) {
        const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (contentType.startsWith("image/") && !contentType.includes("svg")) {
          if (ALLOWED_RASTER_MIMES.has(contentType)) {
            const blob = await res.blob();
            if (blob.size > 0 && blob.size <= MAX_REHOST_BYTES) {
              const rawDataUrl = await blobToDataUrl(blob);
              if (isSafeRasterDataImageUrl(rawDataUrl)) {
                return rawDataUrl;
              }
            }
          }
        }
      }
    } catch {
      // Blocked by CORS or network — fall back to SSRF-safe server proxy
    }
  }

  // 2. Server-side SSRF-safe proxy fetch (/api/media-proxy)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const proxyRes = await fetch("/api/media-proxy", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify({ url: externalUrl }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!proxyRes.ok) {
      return null;
    }

    const payload = (await proxyRes.json()) as { success?: boolean; dataUrl?: string };
    if (payload?.success && payload.dataUrl && isSafeRasterDataImageUrl(payload.dataUrl)) {
      return payload.dataUrl;
    }
  } catch {
    // Proxy unavailable or rejected URL
  }

  return null;
}

/**
 * Validates an image URL against strict whitelist and attempts automatic re-hosting
 * to official app CDN (Cloudinary / Supabase Storage) for external http(s) URLs.
 */
export async function rehostExternalImageUrl(
  rawUrl: string | undefined,
  options?: RehostOptions,
): Promise<RehostImageResult> {
  const url = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!url) {
    return { url: undefined, status: "whitelisted" };
  }

  if (isBlockedSvgDataUrl(url)) {
    return {
      url: undefined,
      status: "rejected",
      reason: "Data URI SVG tidak diizinkan demi keamanan.",
    };
  }

  if (isWhitelistedImageUrl(url)) {
    return { url, status: "whitelisted" };
  }

  if (!isExternalRehostableImageUrl(url)) {
    return {
      url: undefined,
      status: "rejected",
      reason: "URL gambar berasal dari protokol atau host terlarang.",
    };
  }

  const fetchedDataUrl = await fetchExternalImageAsDataUrl(url);
  if (!fetchedDataUrl) {
    return {
      url: undefined,
      status: "rejected",
      reason: "Gambar pihak ketiga tidak dapat diambil atau bukan gambar raster yang valid.",
    };
  }

  let cleanRasterDataUrl: string;
  try {
    cleanRasterDataUrl = await reencodeRasterImageDataUrl(fetchedDataUrl);
  } catch {
    return {
      url: undefined,
      status: "rejected",
      reason: "Gambar pihak ketiga gagal diverifikasi sebagai gambar raster aman.",
    };
  }

  const cdnUrl = await uploadRasterDataUrlToOfficialCdn(cleanRasterDataUrl, options);
  if (cdnUrl) {
    return { url: cdnUrl, status: "rehosted" };
  }

  if (options?.allowDataUrlFallback) {
    return { url: cleanRasterDataUrl, status: "rehosted" };
  }

  return {
    url: undefined,
    status: "rejected",
    reason: "Gagal mengunggah gambar pihak ketiga ke CDN resmi.",
  };
}

/**
 * Re-hosts all external <img> tags inside an HTML fragment to official app CDNs,
 * safely removing any image element whose external source cannot be verified or saved.
 */
export async function rehostExternalImagesInHtml(
  html: string,
  options?: RehostOptions,
): Promise<RehostHtmlResult> {
  if (!html || typeof html !== "string" || !/<img\b/i.test(html)) {
    return { html, rehostedCount: 0, rejectedUrls: [] };
  }
  if (typeof DOMParser === "undefined") {
    return { html, rehostedCount: 0, rejectedUrls: [] };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const imgs = Array.from(doc.querySelectorAll("img"));

  let rehostedCount = 0;
  const rejectedUrls: string[] = [];

  for (let i = 0; i < imgs.length; i++) {
    const img = imgs[i];
    const src = (img.getAttribute("src") || "").trim();
    if (!src) {
      img.remove();
      continue;
    }

    if (isWhitelistedImageUrl(src)) {
      continue;
    }

    const res = await rehostExternalImageUrl(src, {
      ...options,
      contextId: `${options?.contextId || "html"}_img_${i}`,
    });

    if (res.url && isWhitelistedImageUrl(res.url)) {
      img.setAttribute("src", res.url);
      if (res.status === "rehosted") {
        rehostedCount += 1;
      }
    } else {
      rejectedUrls.push(src);
      img.remove();
    }
  }

  return {
    html: doc.body.innerHTML,
    rehostedCount,
    rejectedUrls,
  };
}

export interface RehostQuestionMediaSummary {
  question: Question;
  rehostedCount: number;
  rejectedUrls: string[];
}

export async function rehostQuestionExternalMedia(
  question: Question,
  options?: RehostOptions,
): Promise<RehostQuestionMediaSummary> {
  const qCopy: Question = { ...question };
  let rehostedCount = 0;
  const rejectedUrls: string[] = [];

  const processField = async (html: string | undefined, suffix: string): Promise<string | undefined> => {
    if (!html) return html;
    const res = await rehostExternalImagesInHtml(html, {
      ...options,
      contextId: `${qCopy.id}_${suffix}`,
    });
    rehostedCount += res.rehostedCount;
    rejectedUrls.push(...res.rejectedUrls);
    return res.html;
  };

  if (qCopy.questionText) {
    qCopy.questionText = (await processField(qCopy.questionText, "stem")) || "";
  }
  if (Array.isArray(qCopy.options)) {
    const nextOpts: string[] = [];
    for (let i = 0; i < qCopy.options.length; i++) {
      const processed = await processField(qCopy.options[i], `opt_${i}`);
      nextOpts.push(processed ?? "");
    }
    qCopy.options = nextOpts;
  }
  if (qCopy.hint) {
    qCopy.hint = await processField(qCopy.hint, "hint");
  }
  if (qCopy.solutionSteps) {
    qCopy.solutionSteps = await processField(qCopy.solutionSteps, "steps");
  }
  if (qCopy.explanation) {
    qCopy.explanation = await processField(qCopy.explanation, "exp");
  }
  if (qCopy.kisiKisi) {
    qCopy.kisiKisi = await processField(qCopy.kisiKisi, "kisi");
  }

  if (qCopy.imageUrl && qCopy.imageUrl.trim() !== "") {
    const res = await rehostExternalImageUrl(qCopy.imageUrl, {
      ...options,
      contextId: `${qCopy.id}_stimulus`,
    });
    if (res.url) {
      if (res.status === "rehosted") rehostedCount += 1;
      qCopy.imageUrl = res.url;
    } else {
      rejectedUrls.push(qCopy.imageUrl);
      qCopy.imageUrl = undefined;
    }
  }

  return {
    question: qCopy,
    rehostedCount,
    rejectedUrls,
  };
}
