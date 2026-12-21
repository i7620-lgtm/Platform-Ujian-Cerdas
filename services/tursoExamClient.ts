import type { ExamConfig, Question } from '../types';
import { supabase } from '../lib/supabase';
import { useTursoSessionStore } from '../stores/tursoSessionStore';
import { extractSafeKisiKisiItems, type KisiKisiItem } from '../shared/kisiKisiUtils';

export interface TursoMetaResult {
  code: string;
  status: string;
  version: number;
  updatedAt: number;
}

export interface TursoPublicMetaResult {
  code: string;
  status: string;
  version: number;
  subject: string;
  config: ExamConfig;
  updatedAt: number;
}

export interface TursoPublicKisiKisiResult {
  code: string;
  status: string;
  version: number;
  subject: string;
  config?: ExamConfig;
  items: KisiKisiItem[];
  updatedAt: number;
}

export interface TursoDecryptedBundle {
  code: string;
  authorId?: string;
  authorName?: string;
  authorSchool?: string;
  status: string;
  version: number;
  config: ExamConfig;
  questions: Question[];
}

function normalizeTursoHttpUrl(rawUrl?: string): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^libsql:\/\//i.test(trimmed)) {
    return trimmed.replace(/^libsql:\/\//i, 'https://');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function getClientTursoConfig(): { url: string; readToken: string } {
  const env = (import.meta as any).env || {};
  const storeState = useTursoSessionStore.getState();
  const url = normalizeTursoHttpUrl(
    env.VITE_TURSO_DATABASE_URL || env.VITE_TURSO_URL || env.VITE_TURSO_DB_URL || storeState.tursoUrl || ''
  );
  const readToken = String(env.VITE_TURSO_READ_TOKEN || storeState.tursoReadToken || '').trim();
  return { url, readToken };
}

export function isTursoReadOnlyConfigured(): boolean {
  const { url, readToken } = getClientTursoConfig();
  return Boolean(url && readToken);
}

export function isTursoClientConfigured(): boolean {
  const { url, readToken } = getClientTursoConfig();
  return Boolean(url && readToken && typeof crypto !== 'undefined' && crypto.subtle);
}

/**
 * Hydrate read-only Turso connection info from RAM/IndexedDB WITHOUT calling /api/exam-content/:code/key.
 * Safe to invoke before the exam starts (e.g., for public Kisi-Kisi and invitation/schedule checks).
 */
export async function hydrateTursoClientConnectionConfig(): Promise<boolean> {
  if (isTursoReadOnlyConfigured()) return true;
  await useTursoSessionStore.getState().hydrateTursoConnection();
  return isTursoReadOnlyConfigured();
}

export async function ensureTursoClientReady(rawCode: string): Promise<boolean> {
  if (isTursoClientConfigured()) return true;
  if (typeof crypto === 'undefined' || !crypto.subtle) return false;
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return false;

  await useTursoSessionStore.getState().hydrateExamKey(code);
  if (isTursoClientConfigured()) return true;

  await ensureExamDecryptionKey(code, false);
  return isTursoClientConfigured();
}

function base64UrlToUint8Array(b64u: string): Uint8Array {
  const padLen = (4 - (b64u.length % 4)) % 4;
  const b64 = (b64u + '='.repeat(padLen)).replace(/-/g, '+').replace(/_/g, '/');
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

async function decryptTursoEnvelopeInBrowser(
  keyBase64Url: string,
  envelope: string
): Promise<TursoDecryptedBundle | null> {
  const parts = String(envelope || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return null;
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }

  const keyBytes = base64UrlToUint8Array(keyBase64Url);
  const iv = base64UrlToUint8Array(parts[1]);
  const cipherWithTag = base64UrlToUint8Array(parts[2]);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    cryptoKey,
    cipherWithTag.buffer as ArrayBuffer
  );

  const plaintext = new TextDecoder('utf-8').decode(decryptedBuffer);
  const parsed = JSON.parse(plaintext) as TursoDecryptedBundle;
  if (!parsed || typeof parsed !== 'object' || !parsed.config) {
    return null;
  }
  return parsed;
}

function decodeTursoCellValue(cell: any): any {
  if (!cell || cell.type === 'null') return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'float') return Number(cell.value);
  return cell.value ?? null;
}

async function queryTursoReadOnlyRow(
  sql: string,
  examCode: string
): Promise<Record<string, any> | null> {
  const { url, readToken } = getClientTursoConfig();
  if (!url || !readToken) return null;

  const response = await fetch(`${url}/v2/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${readToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: [
        {
          type: 'execute',
          stmt: {
            sql,
            args: [{ type: 'text', value: examCode }],
          },
        },
        { type: 'close' },
      ],
    }),
  });

  if (!response.ok) return null;

  const data = (await response.json()) as {
    results?: Array<{
      type: string;
      response?: {
        result?: {
          cols?: Array<{ name: string }>;
          rows?: Array<Array<any>>;
        };
      };
    }>;
  };

  const first = data?.results?.[0];
  if (!first || first.type !== 'ok') return null;

  const result = first.response?.result;
  const cols = result?.cols || [];
  const rows = result?.rows || [];
  if (rows.length === 0) return null;

  const rowObj: Record<string, any> = {};
  cols.forEach((col, idx) => {
    rowObj[col.name] = decodeTursoCellValue(rows[0][idx]);
  });
  return rowObj;
}

/**
 * Read public unlocked schedule/config metadata directly from separated `turso_exam_kisi_kisi` table
 * WITHOUT downloading or decrypting encrypted exam questions/options.
 */
export async function fetchTursoPublicExamMeta(rawCode: string): Promise<TursoPublicMetaResult | null> {
  if (!isTursoReadOnlyConfigured()) return null;
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  try {
    const row = await queryTursoReadOnlyRow(
      'SELECT code, status, version, subject, config_json, updated_at FROM turso_exam_kisi_kisi WHERE code = ? LIMIT 1',
      code
    );
    if (!row || !row.code) return null;

    const status = String(row.status || 'PUBLISHED');
    if (status === 'DRAFT') return null;

    const version = Number(row.version) || 1;
    const updatedAt = Number(row.updated_at) || 0;
    const subject = String(row.subject || '');

    let parsedConfig: Record<string, any> = {};
    if (typeof row.config_json === 'string' && row.config_json) {
      const cfg = JSON.parse(row.config_json);
      if (cfg && typeof cfg === 'object') {
        parsedConfig = cfg;
      }
    }
    if (status === 'closed') {
      parsedConfig.isFinished = true;
    }

    useTursoSessionStore.getState().setTursoMeta(code, { status, version, updatedAt });

    return {
      code: String(row.code),
      status,
      version,
      subject: subject || String(parsedConfig.subject || ''),
      config: parsedConfig as ExamConfig,
      updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Read unlocked Kisi-Kisi directly from separated `turso_exam_kisi_kisi` table
 * WITHOUT requiring AES decryption keys or touching encrypted questions/options.
 */
export async function fetchTursoPublicKisiKisi(rawCode: string): Promise<TursoPublicKisiKisiResult | null> {
  if (!isTursoReadOnlyConfigured()) return null;
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  try {
    const row = await queryTursoReadOnlyRow(
      'SELECT code, status, version, subject, config_json, kisi_kisi_json, updated_at FROM turso_exam_kisi_kisi WHERE code = ? LIMIT 1',
      code
    );
    if (!row || !row.code) return null;

    const status = String(row.status || 'PUBLISHED');
    if (status === 'DRAFT') return null;

    const version = Number(row.version) || 1;
    const updatedAt = Number(row.updated_at) || 0;
    const subject = String(row.subject || '');

    let parsedConfig: Record<string, any> | undefined;
    if (typeof row.config_json === 'string' && row.config_json) {
      const cfg = JSON.parse(row.config_json);
      if (cfg && typeof cfg === 'object') {
        parsedConfig = cfg;
      }
    }

    let rawItems: unknown[] = [];
    if (typeof row.kisi_kisi_json === 'string' && row.kisi_kisi_json) {
      const parsed = JSON.parse(row.kisi_kisi_json);
      if (Array.isArray(parsed)) {
        rawItems = parsed;
      }
    }

    return {
      code: String(row.code),
      status,
      version,
      subject: subject || String(parsedConfig?.subject || ''),
      config: parsedConfig as ExamConfig | undefined,
      items: extractSafeKisiKisiItems(rawItems),
      updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Lightweight open-column poll directly against Turso (~100 bytes, 0 Vercel requests, 0 Supabase egress).
 */
export async function fetchTursoExamMeta(rawCode: string): Promise<TursoMetaResult | null> {
  if (!isTursoReadOnlyConfigured()) return null;
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  try {
    const row = await queryTursoReadOnlyRow(
      'SELECT code, status, version, updated_at FROM turso_exams WHERE code = ? LIMIT 1',
      code
    );
    if (!row || !row.code) return null;

    const meta: TursoMetaResult = {
      code: String(row.code),
      status: String(row.status || 'PUBLISHED'),
      version: Number(row.version) || 1,
      updatedAt: Number(row.updated_at) || 0,
    };

    useTursoSessionStore.getState().setTursoMeta(code, meta);
    return meta;
  } catch {
    return null;
  }
}

/**
 * Obtain per-exam AES-256-GCM decryption key from RAM/IndexedDB first, or 1-time request to Vercel /key.
 * Server blocks /key with 403 EXAM_NOT_STARTED_YET before exam starts unless teacher/proctor auth is verified.
 */
export async function ensureExamDecryptionKey(
  rawCode: string,
  isPreview = false,
  authOptions?: { bearerToken?: string; proctorToken?: string }
): Promise<{
  examKey?: string;
  status?: string;
  version?: number;
  tursoEnabled?: boolean;
  isClosed?: boolean;
  errorCode?: string;
  startsAt?: number;
} | null> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  const store = useTursoSessionStore.getState();
  const cachedKey = await store.hydrateExamKey(code);
  if (cachedKey) {
    return { examKey: cachedKey, tursoEnabled: true };
  }

  try {
    const reqHeaders: Record<string, string> = {};
    if (authOptions?.proctorToken) {
      reqHeaders['X-Proctor-Token'] = authOptions.proctorToken;
    }
    let bearer = authOptions?.bearerToken || '';
    if (!bearer && isPreview) {
      try {
        const { data } = await supabase.auth.getSession();
        bearer = data?.session?.access_token || '';
      } catch {
        /* ignore */
      }
    }
    if (bearer) {
      reqHeaders['Authorization'] = `Bearer ${bearer}`;
    }

    const res = await fetch(
      `/api/exam-content/${code}/key?preview=${Boolean(isPreview)}`,
      Object.keys(reqHeaders).length > 0 ? { headers: reqHeaders } : undefined
    );
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    const json = await res.json();

    if (!res.ok || !json?.success) {
      return {
        errorCode: json?.error,
        startsAt: typeof json?.startsAt === 'number' ? json.startsAt : undefined,
        tursoEnabled: false,
      };
    }

    if (json.tursoUrl) {
      useTursoSessionStore.getState().setTursoUrl(String(json.tursoUrl));
    }

    if (json.tursoReadToken) {
      useTursoSessionStore.getState().setTursoReadToken(String(json.tursoReadToken));
    }

    if (json.examKey && json.tursoEnabled) {
      useTursoSessionStore.getState().setExamKey(code, String(json.examKey));
    }

    return {
      examKey: json.examKey,
      status: json.status,
      version: json.version,
      tursoEnabled: Boolean(json.tursoEnabled),
      isClosed: Boolean(json.isClosed),
    };
  } catch {
    return null;
  }
}

/**
 * Fetch sanitized encrypted exam bundle directly from Turso and decrypt locally via Web Crypto.
 */
export async function fetchAndDecryptTursoExamBundle(
  rawCode: string,
  options?: { isPreview?: boolean; bearerToken?: string; proctorToken?: string }
): Promise<{
  bundle?: TursoDecryptedBundle;
  isClosed?: boolean;
  errorCode?: string;
  startsAt?: number;
} | null> {
  if (!isTursoClientConfigured() || options?.isPreview) {
    return null;
  }

  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  try {
    const keyRes = await ensureExamDecryptionKey(code, false, {
      bearerToken: options?.bearerToken,
      proctorToken: options?.proctorToken,
    });
    if (keyRes?.errorCode) {
      return { errorCode: keyRes.errorCode, startsAt: keyRes.startsAt };
    }
    if (keyRes?.isClosed) {
      return { isClosed: true };
    }
    if (!keyRes?.examKey) {
      return null;
    }

    const row = await queryTursoReadOnlyRow(
      'SELECT code, status, version, updated_at, encrypted_payload FROM turso_exams WHERE code = ? LIMIT 1',
      code
    );

    if (!row) {
      return null;
    }

    const rowStatus = String(row.status || 'PUBLISHED');
    const rowVersion = Number(row.version) || 1;
    useTursoSessionStore.getState().setTursoMeta(code, {
      status: rowStatus,
      version: rowVersion,
      updatedAt: Number(row.updated_at) || 0,
    });

    if (rowStatus === 'closed') {
      return { isClosed: true };
    }

    if (typeof row.encrypted_payload !== 'string' || !row.encrypted_payload) {
      return null;
    }

    let decrypted = await decryptTursoEnvelopeInBrowser(keyRes.examKey, row.encrypted_payload).catch(() => null);
    if (!decrypted) {
      // Key in local cache might be stale/invalid; refresh once from server
      await useTursoSessionStore.getState().clearExamKey(code);
      const freshKeyRes = await ensureExamDecryptionKey(code, false, {
        bearerToken: options?.bearerToken,
        proctorToken: options?.proctorToken,
      });
      if (freshKeyRes?.errorCode) {
        return { errorCode: freshKeyRes.errorCode, startsAt: freshKeyRes.startsAt };
      }
      if (freshKeyRes?.examKey) {
        decrypted = await decryptTursoEnvelopeInBrowser(freshKeyRes.examKey, row.encrypted_payload).catch(() => null);
      }
    }

    if (!decrypted) return null;

    return {
      bundle: {
        ...decrypted,
        code,
        status: rowStatus,
        version: rowVersion,
      },
    };
  } catch {
    return null;
  }
}

export async function buildTeacherAuthHeaders(proctorToken?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (proctorToken) {
    headers['X-Proctor-Token'] = proctorToken;
  }
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data?.session?.access_token;
    if (accessToken) {
      headers['Authorization'] = `Bearer ${accessToken}`;
    }
  } catch {
    /* ignore */
  }
  return headers;
}

export async function syncExamToTursoFromClient(
  rawCode: string,
  proctorToken?: string,
  examBundle?: Record<string, any>,
  options?: { syncStudents?: boolean }
): Promise<boolean> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return false;
  try {
    const headers = await buildTeacherAuthHeaders(proctorToken);
    if (!headers['Authorization'] && !headers['X-Proctor-Token']) {
      console.warn('[TursoSync] Dilewati: tidak ada sesi guru atau token kolaborator untuk kode', code);
      return false;
    }
    const payload: Record<string, any> = examBundle ? { code, examBundle } : { code };
    if (options?.syncStudents) {
      payload.syncStudents = true;
    }
    const res = await fetch(`/api/exam-content/${code}/sync-turso`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const ct = res.headers.get('content-type') || '';
    const json = ct.includes('application/json') ? await res.json().catch(() => null) : null;
    if (!res.ok || !json?.tursoSynced) {
      console.warn('[TursoSync] Sinkronisasi ke Turso tidak aktif/gagal:', res.status, json?.error || json?.reason || res.statusText);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[TursoSync] Gagal menghubungi server sinkronisasi Turso:', err);
    return false;
  }
}

export async function deleteExamFromTursoFromClient(rawCode: string, proctorToken?: string): Promise<void> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return;
  try {
    const headers = await buildTeacherAuthHeaders(proctorToken);
    if (!headers['Authorization'] && !headers['X-Proctor-Token']) {
      return;
    }
    await fetch(`/api/exam-content/${code}/delete-turso`, {
      method: 'DELETE',
      headers,
    }).catch(() => {});
  } catch {
    /* graceful non-blocking fallback */
  }
}

export async function deleteExamOnServerFromClient(rawCode: string): Promise<{
  attempted: boolean;
  ok: boolean;
  sqlDeleted: boolean;
  status?: number;
  error?: string;
}> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { attempted: false, ok: false, sqlDeleted: false };
  try {
    const headers = await buildTeacherAuthHeaders();
    if (!headers['Authorization']) {
      return { attempted: false, ok: false, sqlDeleted: false, error: 'NO_AUTH_SESSION' };
    }
    const res = await fetch(`/api/exam-content/${code}/delete`, {
      method: 'DELETE',
      headers,
    });
    const ct = res.headers.get('content-type') || '';
    const json = ct.includes('application/json') ? await res.json().catch(() => null) : null;
    if (!res.ok) {
      return {
        attempted: true,
        ok: false,
        sqlDeleted: false,
        status: res.status,
        error: json?.error || res.statusText || 'SERVER_DELETE_FAILED',
      };
    }
    return {
      attempted: true,
      ok: Boolean(json?.success),
      sqlDeleted: Boolean(json?.sqlDeleted),
      status: res.status,
      error: json?.error,
    };
  } catch (err: any) {
    return {
      attempted: false,
      ok: false,
      sqlDeleted: false,
      error: err?.message || 'NETWORK_ERROR',
    };
  }
}
