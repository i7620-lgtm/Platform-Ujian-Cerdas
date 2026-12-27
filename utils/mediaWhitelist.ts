/**
 * Strict whitelist validation for exam media URLs (images, audio, video).
 * Only permits official app CDNs, Supabase storage, same-origin paths,
 * and verified safe raster/audio/video data URIs (explicitly blocking data:image/svg+xml).
 */

const DEFAULT_SUPABASE_HOST = 'fidxmkjpdlfawagawrrm.supabase.co';

const STATIC_OFFICIAL_CDN_HOSTS = new Set<string>([
  'res.cloudinary.com',
  'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com',
  'unpkg.com',
  'fonts.gstatic.com',
]);

const YOUTUBE_HOSTS = new Set<string>([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
]);

const SAFE_RASTER_IMAGE_DATA_URL_REGEX =
  /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif)(?:;[a-z0-9=+-]+)*(?:;base64)?,[a-z0-9+/=\s%_-]+$/i;

const SAFE_AUDIO_DATA_URL_REGEX =
  /^data:audio\/(?:mpeg|mp3|wav|wave|x-wav|ogg|webm|aac|mp4|m4a|x-m4a|flac|opus|3gpp|3gpp2|amr)(?:;[a-z0-9=+-]+)*(?:;base64)?,[a-z0-9+/=\s%_-]+$/i;

const TRUSTED_AUDIO_HOSTS = new Set<string>([
  'drive.google.com',
  'docs.google.com',
  'dropbox.com',
  'www.dropbox.com',
  'dl.dropboxusercontent.com',
  'upload.wikimedia.org',
  'commons.wikimedia.org',
  'archive.org',
  'raw.githubusercontent.com',
  'firebasestorage.googleapis.com',
]);

const SAFE_VIDEO_DATA_URL_REGEX =
  /^data:video\/(?:mp4|webm|ogg|quicktime)(?:;[a-z0-9=+-]+)*(?:;base64)?,[a-z0-9+/=\s%_-]+$/i;

function getConfiguredHosts(): Set<string> {
  const hosts = new Set<string>(STATIC_OFFICIAL_CDN_HOSTS);
  hosts.add(DEFAULT_SUPABASE_HOST);

  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    const supabaseUrl = env?.VITE_SUPABASE_URL;
    if (supabaseUrl) {
      const parsed = new URL(supabaseUrl);
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase());
    }
    const cdnBase = env?.VITE_CDN_BASE_URL;
    if (cdnBase) {
      const parsed = new URL(cdnBase);
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase());
    }
  } catch {
    // Ignore malformed env URL
  }

  return hosts;
}

function normalizeCandidateUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

function isSameOriginUrl(parsed: URL): boolean {
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  return parsed.origin === window.location.origin;
}

function isOfficialCdnHostname(hostname: string, pathname: string): boolean {
  const host = hostname.toLowerCase();
  const configured = getConfiguredHosts();
  if (configured.has(host)) return true;

  // Cloudinary delivery subdomains
  if (host === 'res.cloudinary.com' || host.endsWith('.cloudinary.com')) {
    return true;
  }

  // Supabase Storage public/signed object routes
  if (
    host.endsWith('.supabase.co') &&
    (pathname.startsWith('/storage/v1/') || host === DEFAULT_SUPABASE_HOST)
  ) {
    return true;
  }

  return false;
}

function isRelativeSameOriginPath(url: string): boolean {
  if (!url.startsWith('/') || url.startsWith('//')) return false;
  // Disallow control characters or embedded scheme tricks
  if (/[\r\n\0]/.test(url)) return false;
  return true;
}

export function isBlockedSvgDataUrl(raw: unknown): boolean {
  const url = normalizeCandidateUrl(raw);
  return /^data:image\/svg\+xml/i.test(url);
}

export function isSafeRasterDataImageUrl(raw: unknown): boolean {
  const url = normalizeCandidateUrl(raw);
  if (!url || isBlockedSvgDataUrl(url)) return false;
  return SAFE_RASTER_IMAGE_DATA_URL_REGEX.test(url);
}

export function isWhitelistedImageUrl(raw: unknown): boolean {
  const url = normalizeCandidateUrl(raw);
  if (!url) return false;
  if (isBlockedSvgDataUrl(url)) return false;
  if (isSafeRasterDataImageUrl(url)) return true;
  if (url.startsWith('blob:')) return true;
  if (isRelativeSameOriginPath(url)) return true;

  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'https:') {
      if (isSameOriginUrl(parsed)) return true;
      return isOfficialCdnHostname(parsed.hostname, parsed.pathname);
    }
    // Allow same-origin http ONLY in local dev (e.g., localhost:3000)
    if (
      parsed.protocol === 'http:' &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      isSameOriginUrl(parsed)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isWhitelistedAudioUrl(raw: unknown): boolean {
  const url = normalizeCandidateUrl(raw);
  if (!url) return false;
  if (SAFE_AUDIO_DATA_URL_REGEX.test(url)) return true;
  if (url.startsWith('blob:')) return true;
  if (isRelativeSameOriginPath(url)) return true;

  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'https:') {
      if (isSameOriginUrl(parsed)) return true;
      const host = parsed.hostname.toLowerCase();
      if (
        TRUSTED_AUDIO_HOSTS.has(host) ||
        host.endsWith('.archive.org') ||
        host.endsWith('.wikimedia.org')
      ) {
        return true;
      }
      return isOfficialCdnHostname(parsed.hostname, parsed.pathname);
    }
    if (
      parsed.protocol === 'http:' &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      isSameOriginUrl(parsed)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isWhitelistedVideoUrl(raw: unknown): boolean {
  const url = normalizeCandidateUrl(raw);
  if (!url) return false;
  if (SAFE_VIDEO_DATA_URL_REGEX.test(url)) return true;
  if (url.startsWith('blob:')) return true;
  if (isRelativeSameOriginPath(url)) return true;

  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'https:') {
      if (isSameOriginUrl(parsed)) return true;
      if (YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return true;
      return isOfficialCdnHostname(parsed.hostname, parsed.pathname);
    }
    if (
      parsed.protocol === 'http:' &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      isSameOriginUrl(parsed)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isExternalRehostableImageUrl(raw: unknown): boolean {
  const url = normalizeCandidateUrl(raw);
  if (!url || isWhitelistedImageUrl(url)) return false;
  if (isBlockedSvgDataUrl(url)) return false;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost') ||
      host === '0.0.0.0' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getSafeImageUrl(raw: unknown): string | undefined {
  const url = normalizeCandidateUrl(raw);
  return isWhitelistedImageUrl(url) ? url : undefined;
}

export function getSafeAudioUrl(raw: unknown): string | undefined {
  const url = normalizeCandidateUrl(raw);
  if (!url) return undefined;

  // Convert Google Drive view/share URL to direct streamable audio URL
  if (/^https?:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=)/i.test(url)) {
    const fileIdMatch =
      url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (fileIdMatch && fileIdMatch[1]) {
      const directStreamUrl = `https://drive.google.com/uc?export=download&id=${fileIdMatch[1]}`;
      if (isWhitelistedAudioUrl(directStreamUrl)) {
        return directStreamUrl;
      }
    }
  }

  // Convert Dropbox share URL to direct raw streaming URL
  if (/^https?:\/\/(?:www\.)?dropbox\.com\/s\//i.test(url)) {
    try {
      const parsed = new URL(url);
      parsed.searchParams.delete('dl');
      parsed.searchParams.set('raw', '1');
      const rawDropboxUrl = parsed.toString();
      if (isWhitelistedAudioUrl(rawDropboxUrl)) {
        return rawDropboxUrl;
      }
    } catch {
      /* ignore */
    }
  }

  return isWhitelistedAudioUrl(url) ? url : undefined;
}

export function getSafeVideoUrl(raw: unknown): string | undefined {
  const url = normalizeCandidateUrl(raw);
  return isWhitelistedVideoUrl(url) ? url : undefined;
}
