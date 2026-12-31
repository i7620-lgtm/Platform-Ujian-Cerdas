// Self-contained Vercel ESM Serverless Handler (Zero relative .ts imports)
import type { LookupAddress } from "node:dns";
import dns from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import net from "node:net";

interface ResolvedPublicTarget {
  url: URL;
  pinnedIp: string;
  pinnedFamily: 4 | 6;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

function isPrivateOrDisallowedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && (b === 0 || b === 168)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function extractMappedIpv4FromIpv6(normalized: string): string | null {
  const withoutZone = normalized.split("%")[0];
  const mappedPrefixMatch = withoutZone.match(/^(?:::ffff:|(?:0{1,4}:){5}ffff:)(.+)$/i);
  if (!mappedPrefixMatch) return null;

  const tail = mappedPrefixMatch[1].trim();
  if (net.isIPv4(tail)) return tail;

  const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexPair) {
    const high = parseInt(hexPair[1], 16);
    const low = parseInt(hexPair[2], 16);
    return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
  }

  return null;
}

function isPrivateOrDisallowedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (net.isIPv4(normalized)) return isPrivateOrDisallowedIpv4(normalized);
  if (net.isIPv6(normalized)) {
    const mappedIpv4 = extractMappedIpv4FromIpv6(normalized);
    if (mappedIpv4) return isPrivateOrDisallowedIpv4(mappedIpv4);
    if (normalized.startsWith("::ffff:")) return true;
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("ff")) {
      return true;
    }
    if (/^fe[89ab][0-9a-f]/i.test(normalized)) return true;
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<ResolvedPublicTarget> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Hanya protokol HTTP/HTTPS publik yang diizinkan.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URL dengan kredensial tersemat tidak diizinkan.");
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Host lokal atau internal diblokir.");
  }
  const ipFamily = net.isIP(hostname);
  if (ipFamily) {
    if (isPrivateOrDisallowedIp(hostname)) {
      throw new Error("Alamat IP privat/lokal tidak diizinkan.");
    }
    return {
      url: parsed,
      pinnedIp: hostname,
      pinnedFamily: ipFamily === 6 ? 6 : 4,
    };
  }
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error("Domain gambar tidak dapat diselesaikan.");
  }
  for (const record of records) {
    if (isPrivateOrDisallowedIp(record.address)) {
      throw new Error("Domain mengarah ke alamat IP internal yang diblokir.");
    }
  }
  return {
    url: parsed,
    pinnedIp: records[0].address,
    pinnedFamily: records[0].family === 6 ? 6 : 4,
  };
}

function detectRasterImageMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  const headText = buffer.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
  if (
    headText.startsWith("<svg") ||
    headText.startsWith("<?xml") ||
    headText.startsWith("<!doctype html") ||
    headText.startsWith("<html")
  ) {
    return null;
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  const gifHeader = buffer.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") return "image/gif";
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return "image/bmp";
  return null;
}

async function readLimitedBuffer(response: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const rawContentLength = response.headers["content-length"];
  const contentLength = Array.isArray(rawContentLength) ? rawContentLength[0] : rawContentLength;
  if (contentLength) {
    const declared = parseInt(contentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      response.destroy();
      throw new Error("Ukuran gambar melebihi batas maksimal 4MB.");
    }
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      response.destroy();
      reject(err);
    };

    response.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        fail(new Error("Ukuran gambar melebihi batas maksimal 4MB."));
        return;
      }
      chunks.push(buf);
    });

    response.once("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    response.once("error", (err) => {
      fail(err instanceof Error ? err : new Error("Gagal membaca respons gambar eksternal."));
    });

    response.once("close", () => {
      if (!settled) {
        fail(new Error("Koneksi gambar eksternal terputus sebelum selesai."));
      }
    });
  });
}

function requestWithPinnedIp(target: ResolvedPublicTarget, signal: AbortSignal): Promise<IncomingMessage> {
  const { url, pinnedIp, pinnedFamily } = target;
  const isHttps = url.protocol === "https:";
  const cleanHost = url.hostname.replace(/^\[|\]$/g, "");
  const port = url.port ? parseInt(url.port, 10) : isHttps ? 443 : 80;
  const transport = isHttps ? https : http;

  const pinnedLookup = (
    _hostname: string,
    options: unknown,
    callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    const wantsAll = typeof options === "object" && options !== null && (options as { all?: boolean }).all === true;
    if (wantsAll) {
      callback(null, [{ address: pinnedIp, family: pinnedFamily }]);
      return;
    }
    callback(null, pinnedIp, pinnedFamily);
  };

  return new Promise<IncomingMessage>((resolve, reject) => {
    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: cleanHost,
        port,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        agent: false,
        signal,
        lookup: pinnedLookup as never,
        headers: {
          Host: url.host,
          Accept: "image/png,image/jpeg,image/webp,image/gif,image/bmp;q=0.9,*/*;q=0.1",
          "User-Agent": "UjianCerdas-MediaFetcher/1.0",
        },
        ...(isHttps && !net.isIP(cleanHost) ? { servername: cleanHost } : {}),
      },
      (res) => resolve(res),
    );

    req.once("error", (err) => {
      reject(err instanceof Error ? err : new Error("Gagal menghubungi server gambar eksternal."));
    });

    req.end();
  });
}

export default async function handler(req: any, res: any) {
  const origin = req.headers?.origin;
  const host = req.headers?.["x-forwarded-host"] || req.headers?.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
    } catch {
      // Ignore invalid origin
    }
  }

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const rawUrl = typeof req.body?.url === "string" ? req.body.url.trim() : "";
    if (!rawUrl) {
      return res.status(400).json({ success: false, error: "Parameter URL gambar wajib diisi." });
    }

    let currentTarget = await assertSafePublicUrl(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const response = await requestWithPinnedIp(currentTarget, controller.signal);
        const status = response.statusCode ?? 0;

        if (status >= 300 && status < 400) {
          const rawLocation = response.headers.location;
          const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
          response.destroy();
          if (!location || hop === MAX_REDIRECTS) {
            throw new Error("Pengalihan URL gambar ditolak.");
          }
          currentTarget = await assertSafePublicUrl(new URL(location, currentTarget.url).toString());
          continue;
        }

        if (status < 200 || status >= 300) {
          response.destroy();
          throw new Error(`Gagal mengunduh gambar (HTTP ${status}).`);
        }

        const buffer = await readLimitedBuffer(response, MAX_IMAGE_BYTES);
        const mimeType = detectRasterImageMime(buffer);
        if (!mimeType) {
          throw new Error("Berkas bukan gambar raster yang valid atau berformat SVG terblokir.");
        }

        return res.status(200).json({
          success: true,
          dataUrl: `data:${mimeType};base64,${buffer.toString("base64")}`,
          mimeType,
          bytes: buffer.length,
        });
      } finally {
        clearTimeout(timer);
      }
    }

    throw new Error("Gagal mengambil gambar eksternal.");
  } catch (err: any) {
    return res.status(400).json({
      success: false,
      error: err?.message || "Gagal memproses gambar eksternal.",
    });
  }
}
