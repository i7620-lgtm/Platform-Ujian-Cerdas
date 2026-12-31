import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { mergeSupplementalSchoolDataIntoConfig } from './schoolRegistrationCore.ts';
import {
  fetchDecryptedExamBundleFromTursoServer,
  fetchRegisteredStudentsForExamServer,
  fetchTursoPublicKisiKisiRow,
  fetchTursoSchoolRegistrations,
} from './tursoSchoolStore.ts';
import { evaluateExamContentScheduleGate } from './examScheduleGate.ts';
import { extractSafeKisiKisiItems, type KisiKisiItem } from './kisiKisiUtils.ts';
export { extractSafeKisiKisiItems, type KisiKisiItem };

const DEFAULT_SUPABASE_URL = 'https://fidxmkjpdlfawagawrrm.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZpZHhta2pwZGxmYXdhZ2F3cnJtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk3NDgzNjksImV4cCI6MjA4NTMyNDM2OX0.X-ln0rn5tpGgrCpPxiv-FkfPuvAAmORdNRaqwa9RetM';

function isValidHttpUrl(val?: string): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  return /^https?:\/\/[a-z0-9.-]+/i.test(trimmed) && !/your_.*here/i.test(trimmed);
}

function isValidSupabaseKey(val?: string): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.length > 30 && !/your_.*here/i.test(trimmed) && !/\s/.test(trimmed);
}

export function getServerSupabase() {
  const rawUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseUrl = isValidHttpUrl(rawUrl) ? rawUrl.trim() : DEFAULT_SUPABASE_URL;

  const rawAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const anonKey = isValidSupabaseKey(rawAnonKey) ? rawAnonKey.trim() : DEFAULT_SUPABASE_ANON_KEY;

  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const rawServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (isValidSupabaseKey(rawServiceKey)) {
    try {
      const serviceClient = createClient(supabaseUrl, rawServiceKey.trim(), {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      return { primaryDb: serviceClient, fallbackDb: anonClient, isServiceRole: true };
    } catch (err) {
      console.warn('[ExamContent] Gagal membuat service role client, menggunakan anon client:', err);
    }
  }

  return { primaryDb: anonClient, fallbackDb: anonClient, isServiceRole: false };
}

export function getUserScopedSupabase(bearerToken?: string) {
  const token = String(bearerToken || '').trim();
  const rawUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseUrl = isValidHttpUrl(rawUrl) ? rawUrl.trim() : DEFAULT_SUPABASE_URL;

  const rawAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const anonKey = isValidSupabaseKey(rawAnonKey) ? rawAnonKey.trim() : DEFAULT_SUPABASE_ANON_KEY;

  if (!token) return null;
  return createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

export interface CachedMetaBundle {
  code: string;
  authorId?: string;
  authorName: string;
  authorSchool?: string;
  status: string;
  version: number;
  config: Record<string, any>;
  timestamp: number;
}

export interface CachedQuestionBundle<Q = any> extends CachedMetaBundle {
  questions: Q[];
}

export interface SolutionEntry {
  correctAnswer?: string;
  explanation?: string;
  solutionSteps?: string;
  trueFalseRows?: { text: string; answer: boolean }[];
  matchingPairs?: { left: string; right: string }[];
}

export interface CachedSolutionsBundle {
  solutions: Record<string, SolutionEntry>;
  timestamp: number;
}

export interface CachedKisiKisiBundle {
  code: string;
  status: string;
  version: number;
  subject: string;
  items: KisiKisiItem[];
  timestamp: number;
}

export interface SolutionOwnershipProof {
  deviceId?: string;
  resultId?: string | number;
}

export interface ExamContentHttpResult {
  status: number;
  headers: Record<string, string>;
  body?: Record<string, any>;
  notModified?: boolean;
}

export const EXAM_CONTENT_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Proctor-Token, X-Device-Id, X-Result-Id',
};

const memoryMetaCache = new Map<string, CachedMetaBundle>();
const memoryBundleCache = new Map<string, CachedQuestionBundle>();
const memorySolutionsCache = new Map<string, CachedSolutionsBundle>();
const memoryKisiKisiCache = new Map<string, CachedKisiKisiBundle>();

const META_CACHE_TTL_MS = 10 * 1000;
const BUNDLE_CACHE_TTL_MS = 10 * 60 * 1000;
const SOLUTIONS_CACHE_TTL_MS = 60 * 1000;
const KISI_KISI_CACHE_TTL_MS = 60 * 1000;
const MAX_META_CACHE_SIZE = 200;
const MAX_BUNDLE_CACHE_SIZE = 150;
const MAX_SOLUTIONS_CACHE_SIZE = 100;
const MAX_KISI_KISI_CACHE_SIZE = 200;

function setBoundedCache<T extends { timestamp: number }>(
  cache: Map<string, T>,
  key: string,
  value: T,
  maxSize: number,
  ttlMs: number
) {
  const now = Date.now();
  if (cache.size >= maxSize) {
    for (const [k, v] of cache.entries()) {
      if (now - v.timestamp >= ttlMs) {
        cache.delete(k);
      }
    }
    while (cache.size >= maxSize) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

export function invalidateExamCache(rawCode: string) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return;
  const prefix = `${code}:`;
  for (const k of Array.from(memoryMetaCache.keys())) {
    if (k.startsWith(prefix)) memoryMetaCache.delete(k);
  }
  for (const k of Array.from(memoryBundleCache.keys())) {
    if (k.startsWith(prefix)) memoryBundleCache.delete(k);
  }
  for (const k of Array.from(memoryKisiKisiCache.keys())) {
    if (k.startsWith(prefix)) memoryKisiKisiCache.delete(k);
  }
  for (const k of Array.from(memorySolutionsCache.keys())) {
    if (k.startsWith(prefix)) memorySolutionsCache.delete(k);
  }
}

export function sanitizeConfigForStudent(config: any, status?: string): Record<string, any> {
  const clean: Record<string, any> = config && typeof config === 'object' ? { ...config } : {};

  // Strip collaborator secret tokens before caching/returning to students
  if (Array.isArray(clean.collaborators)) {
    clean.collaborators = clean.collaborators.map((c: any) => ({
      label: c?.label,
      role: c?.role,
      createdAt: c?.createdAt,
    }));
  }

  delete clean.removedTargetClasses;

  if (status === 'closed') {
    clean.isFinished = true;
  }

  return clean;
}

export function stripAnswersFromQuestion<T extends Record<string, any>>(q: T): T {
  const sanitizedQ: Record<string, any> = q && typeof q === 'object' ? { ...q } : {};
  if (Array.isArray(sanitizedQ.options)) {
    sanitizedQ.options = [...sanitizedQ.options];
  }

  // STRICT FAILSAFE: Delete correct answers, explanations, grading weights, and author prompts from student package
  delete sanitizedQ.correctAnswer;
  delete sanitizedQ.explanation;
  delete sanitizedQ.solutionSteps;
  delete sanitizedQ.correctAnswerChart;
  delete sanitizedQ.optionWeights;
  delete sanitizedQ.imagePrompt;
  delete sanitizedQ.svgPrompt;

  if (Array.isArray(sanitizedQ.trueFalseRows)) {
    sanitizedQ.trueFalseRows = sanitizedQ.trueFalseRows.map((row: any) => {
      const newRow = row && typeof row === 'object' ? { ...row } : {};
      delete newRow.answer;
      delete newRow.trueWeight;
      delete newRow.falseWeight;
      return newRow;
    });
  }

  if (Array.isArray(sanitizedQ.matchingPairs)) {
    const rightList = sanitizedQ.matchingPairs.map((p: any) => ({
      right: p?.right,
      rightChart: p?.rightChart,
    }));
    for (let i = rightList.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [rightList[i], rightList[j]] = [rightList[j], rightList[i]];
    }

    sanitizedQ.matchingPairs = sanitizedQ.matchingPairs.map((pair: any, idx: number) => ({
      left: pair?.left,
      leftChart: pair?.leftChart,
      right: rightList[idx]?.right,
      rightChart: rightList[idx]?.rightChart,
    }));
  }

  return sanitizedQ as T;
}

export async function getExamKisiKisiBundle(
  rawCode: string,
  isPreview = false,
  options?: { fresh?: boolean }
) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return { success: false as const, status: 400, error: 'EXAM_CODE_REQUIRED' };
  }

  const forceFresh = Boolean(options?.fresh);
  const cacheKey = `${code}:${isPreview ? 'preview' : 'std'}`;

  if (!forceFresh) {
    const cached = memoryKisiKisiCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < KISI_KISI_CACHE_TTL_MS) {
      return {
        success: true as const,
        code: cached.code,
        status: cached.status,
        version: cached.version,
        subject: cached.subject,
        items: cached.items,
        source: 'memory_edge_kisi',
      };
    }

    if (!isPreview) {
      const warmedBundle = memoryBundleCache.get(`${code}:latest:std`);
      if (warmedBundle && Date.now() - warmedBundle.timestamp < BUNDLE_CACHE_TTL_MS) {
        const items = extractSafeKisiKisiItems(warmedBundle.questions);
        return {
          success: true as const,
          code: warmedBundle.code,
          status: warmedBundle.status,
          version: warmedBundle.version,
          subject: String(warmedBundle.config?.subject || ''),
          items,
          source: 'memory_edge_bundle',
        };
      }
    }
  }

  if (!isPreview) {
    // 1. Primary separated Turso table: unlocked `turso_exam_kisi_kisi` (zero decryption, zero questions/options)
    const tursoPublicRow = await fetchTursoPublicKisiKisiRow(code).catch(() => null);
    if (tursoPublicRow) {
      const items = extractSafeKisiKisiItems(tursoPublicRow.items);
      const entry: CachedKisiKisiBundle = {
        code: tursoPublicRow.code,
        status: tursoPublicRow.status,
        version: tursoPublicRow.version,
        subject: tursoPublicRow.subject,
        items,
        timestamp: Date.now(),
      };
      setBoundedCache(memoryKisiKisiCache, cacheKey, entry, MAX_KISI_KISI_CACHE_SIZE, KISI_KISI_CACHE_TTL_MS);
      return {
        success: true as const,
        code: entry.code,
        status: entry.status,
        version: entry.version,
        subject: entry.subject,
        items: entry.items,
        source: 'turso_public_kisi_kisi',
      };
    }

    // 2. Legacy Turso table (`turso_exams`) fallback for exams synced before table separation
    const tursoBundle = await fetchDecryptedExamBundleFromTursoServer(code).catch(() => null);
    if (tursoBundle) {
      const items = extractSafeKisiKisiItems(tursoBundle.questions);
      const entry: CachedKisiKisiBundle = {
        code: tursoBundle.code,
        status: tursoBundle.status,
        version: tursoBundle.version,
        subject: String(tursoBundle.config?.subject || ''),
        items,
        timestamp: Date.now(),
      };
      setBoundedCache(memoryKisiKisiCache, cacheKey, entry, MAX_KISI_KISI_CACHE_SIZE, KISI_KISI_CACHE_TTL_MS);
      return {
        success: true as const,
        code: entry.code,
        status: entry.status,
        version: entry.version,
        subject: entry.subject,
        items: entry.items,
        source: 'turso_encrypted_server',
      };
    }
  }

  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  let { data, error } = await primaryDb
    .from('exams')
    .select('code, status, config, questions')
    .eq('code', code)
    .maybeSingle();

  if ((error || !data) && isServiceRole) {
    const retryRes = await fallbackDb
      .from('exams')
      .select('code, status, config, questions')
      .eq('code', code)
      .maybeSingle();
    if (!retryRes.error && retryRes.data) {
      data = retryRes.data;
      error = null;
    }
  }

  if (data) {
    if (data.status === 'DRAFT' && !isPreview) {
      return { success: false as const, status: 403, error: 'EXAM_IS_DRAFT' };
    }
    const cfg = (data.config && typeof data.config === 'object' ? data.config : {}) as Record<string, any>;
    const items = extractSafeKisiKisiItems(Array.isArray(data.questions) ? data.questions : []);
    const version = typeof cfg.version === 'number' ? cfg.version : 1;
    const entry: CachedKisiKisiBundle = {
      code: data.code,
      status: data.status,
      version,
      subject: String(cfg.subject || ''),
      items,
      timestamp: Date.now(),
    };
    setBoundedCache(memoryKisiKisiCache, cacheKey, entry, MAX_KISI_KISI_CACHE_SIZE, KISI_KISI_CACHE_TTL_MS);
    return {
      success: true as const,
      code: entry.code,
      status: entry.status,
      version: entry.version,
      subject: entry.subject,
      items: entry.items,
      source: 'origin_database',
    };
  }

  // Fallback when running without SUPABASE_SERVICE_ROLE_KEY (anon SELECT on `questions` is revoked)
  const { data: rpcData, error: rpcError } = await fallbackDb.rpc('get_exam_kisi_kisi', {
    p_exam_code: code,
  });
  if (!rpcError && rpcData && (rpcData as any).success) {
    const rpcPayload = rpcData as Record<string, any>;
    const items = extractSafeKisiKisiItems(Array.isArray(rpcPayload.items) ? rpcPayload.items : []);
    const entry: CachedKisiKisiBundle = {
      code,
      status: String(rpcPayload.status || 'PUBLISHED'),
      version: typeof rpcPayload.version === 'number' ? rpcPayload.version : 1,
      subject: String(rpcPayload.subject || ''),
      items,
      timestamp: Date.now(),
    };
    setBoundedCache(memoryKisiKisiCache, cacheKey, entry, MAX_KISI_KISI_CACHE_SIZE, KISI_KISI_CACHE_TTL_MS);
    return {
      success: true as const,
      code: entry.code,
      status: entry.status,
      version: entry.version,
      subject: entry.subject,
      items: entry.items,
      source: 'supabase_rpc',
    };
  }

  const rpcErrCode = String((rpcData as any)?.error || '');
  if (rpcErrCode === 'EXAM_IS_DRAFT' && !isPreview) {
    return { success: false as const, status: 403, error: 'EXAM_IS_DRAFT' };
  }
  if (rpcErrCode === 'EXAM_NOT_FOUND') {
    return { success: false as const, status: 404, error: 'EXAM_NOT_FOUND' };
  }

  if (error && String(error.message || '').toLowerCase().includes('permission denied')) {
    const { data: safeRow } = await fallbackDb
      .from('exams')
      .select('code, status')
      .eq('code', code)
      .maybeSingle();
    if (!safeRow) {
      return { success: false as const, status: 404, error: 'EXAM_NOT_FOUND' };
    }
    if (safeRow.status === 'DRAFT' && !isPreview) {
      return { success: false as const, status: 403, error: 'EXAM_IS_DRAFT' };
    }
    return { success: false as const, status: 404, error: 'KISI_KISI_UNAVAILABLE' };
  }

  return {
    success: false as const,
    status: error ? 500 : 404,
    error: error?.message || 'EXAM_NOT_FOUND',
  };
}

export async function getExamMetaBundle(
  rawCode: string,
  isPreview = false,
  options?: { fresh?: boolean }
) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return { success: false as const, status: 400, error: 'EXAM_CODE_REQUIRED' };
  }

  const forceFresh = Boolean(options?.fresh);
  const metaCacheKey = `${code}:${isPreview ? 'preview' : 'std'}`;

  if (!forceFresh) {
    const cachedMeta = memoryMetaCache.get(metaCacheKey);
    if (cachedMeta && Date.now() - cachedMeta.timestamp < META_CACHE_TTL_MS) {
      return {
        success: true as const,
        code: cachedMeta.code,
        authorId: cachedMeta.authorId,
        authorName: cachedMeta.authorName,
        authorSchool: cachedMeta.authorSchool,
        status: cachedMeta.status,
        version: cachedMeta.version,
        config: cachedMeta.config,
        source: 'memory_edge_meta',
      };
    }

    if (!isPreview) {
      const warmedBundle = memoryBundleCache.get(`${code}:latest:std`);
      if (warmedBundle && Date.now() - warmedBundle.timestamp < BUNDLE_CACHE_TTL_MS) {
        return {
          success: true as const,
          code: warmedBundle.code,
          authorId: warmedBundle.authorId,
          authorName: warmedBundle.authorName,
          authorSchool: warmedBundle.authorSchool,
          status: warmedBundle.status,
          version: warmedBundle.version,
          config: warmedBundle.config,
          source: 'memory_edge_bundle',
        };
      }
    }
  }

  if (!isPreview && !forceFresh) {
    const [tursoPublicRow, tursoRegs] = await Promise.all([
      fetchTursoPublicKisiKisiRow(code).catch(() => null),
      fetchTursoSchoolRegistrations(code).catch(() => []),
    ]);

    if (tursoPublicRow && tursoPublicRow.status !== 'DRAFT') {
      const mergedConfig = mergeSupplementalSchoolDataIntoConfig(
        tursoPublicRow.config,
        tursoRegs,
        []
      );
      const sanitizedConfig = sanitizeConfigForStudent(mergedConfig, tursoPublicRow.status);
      const version =
        typeof sanitizedConfig.version === 'number'
          ? sanitizedConfig.version
          : tursoPublicRow.version || 1;
      const authorName = String(sanitizedConfig.authorName || 'Pengajar');

      const entry: CachedMetaBundle = {
        code: tursoPublicRow.code,
        authorName,
        authorSchool: String(sanitizedConfig.authorSchool || ''),
        status: tursoPublicRow.status,
        version,
        config: sanitizedConfig,
        timestamp: Date.now(),
      };

      setBoundedCache(memoryMetaCache, metaCacheKey, entry, MAX_META_CACHE_SIZE, META_CACHE_TTL_MS);

      return {
        success: true as const,
        code: entry.code,
        authorId: entry.authorId,
        authorName: entry.authorName,
        authorSchool: entry.authorSchool,
        status: entry.status,
        version: entry.version,
        config: entry.config,
        source: 'turso_public_meta',
      };
    }
  }

  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  let dbUsed = primaryDb;
  let { data, error } = await primaryDb
    .from('exams')
    .select('code, author_id, school, config, status, created_at')
    .eq('code', code)
    .maybeSingle();

  if (error && isServiceRole) {
    dbUsed = fallbackDb;
    const retryRes = await fallbackDb
      .from('exams')
      .select('code, author_id, school, config, status, created_at')
      .eq('code', code)
      .maybeSingle();
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    const { data: rpcMeta, error: rpcMetaErr } = await fallbackDb.rpc('get_exam_public_metadata', {
      p_exam_code: code,
    });
    if (!rpcMetaErr) {
      const metaRow = rpcMeta as {
        code?: string;
        author_id?: string;
        school?: string;
        status?: string;
        config?: Record<string, any>;
      } | null;
      if (metaRow && metaRow.config) {
        data = {
          code: metaRow.code || code,
          author_id: metaRow.author_id,
          school: metaRow.school || '',
          status: metaRow.status || 'PUBLISHED',
          config: metaRow.config,
          created_at: undefined,
        };
        error = null;
      } else {
        const { data: safeRow } = await fallbackDb
          .from('exams')
          .select('code, status')
          .eq('code', code)
          .maybeSingle();
        if (safeRow && safeRow.status === 'DRAFT' && !isPreview) {
          return { success: false as const, status: 403, error: 'EXAM_IS_DRAFT' };
        }
        return { success: false as const, status: 404, error: 'EXAM_NOT_FOUND' };
      }
    } else {
      return { success: false as const, status: 503, error: 'DATABASE_UNAVAILABLE' };
    }
  }
  if (!data) {
    return { success: false as const, status: 404, error: 'EXAM_NOT_FOUND' };
  }

  if (data.status === 'DRAFT' && !isPreview) {
    return { success: false as const, status: 403, error: 'EXAM_IS_DRAFT' };
  }

  const [tursoRegs, studentRows] = await Promise.all([
    fetchTursoSchoolRegistrations(code).catch(() => []),
    fetchRegisteredStudentsForExamServer(code, dbUsed).catch(() => []),
  ]);

  const mergedConfig = mergeSupplementalSchoolDataIntoConfig(
    data.config as Record<string, any>,
    tursoRegs,
    studentRows
  );
  const sanitizedConfig = sanitizeConfigForStudent(mergedConfig, data.status);
  const version = typeof sanitizedConfig.version === 'number' ? sanitizedConfig.version : 1;
  const authorName = String(sanitizedConfig.authorName || 'Pengajar');

  const entry: CachedMetaBundle = {
    code: data.code,
    authorId: data.author_id,
    authorName,
    authorSchool: data.school || '',
    status: data.status,
    version,
    config: sanitizedConfig,
    timestamp: Date.now(),
  };

  setBoundedCache(memoryMetaCache, metaCacheKey, entry, MAX_META_CACHE_SIZE, META_CACHE_TTL_MS);

  return {
    success: true as const,
    code: entry.code,
    authorId: entry.authorId,
    authorName: entry.authorName,
    authorSchool: entry.authorSchool,
    status: entry.status,
    version: entry.version,
    config: entry.config,
    source: 'origin_database',
  };
}

/**
 * Fetch and prepare the sanitized student question package + student-allowed config.
 * Answers, solution steps, and collaborator secret tokens are 100% stripped before return.
 */
export async function getStudentQuestionBundle(
  rawCode: string,
  requestedVersion?: number,
  isPreview = false,
  options?: { fresh?: boolean }
) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return { success: false as const, status: 400, error: 'EXAM_CODE_REQUIRED' };
  }

  const forceFresh = Boolean(options?.fresh);
  const modeKey = isPreview ? 'preview' : 'std';
  const cacheKey = `${code}:${requestedVersion || 'latest'}:${modeKey}`;
  const cached = !forceFresh
    ? memoryBundleCache.get(cacheKey) ||
      (!isPreview ? memoryBundleCache.get(`${code}:latest:std`) : undefined)
    : undefined;

  if (
    cached &&
    Date.now() - cached.timestamp < BUNDLE_CACHE_TTL_MS &&
    (!requestedVersion || cached.version === requestedVersion)
  ) {
    return {
      success: true as const,
      code: cached.code,
      authorId: cached.authorId,
      authorName: cached.authorName,
      authorSchool: cached.authorSchool,
      status: cached.status,
      version: cached.version,
      config: cached.config,
      questions: cached.questions,
      source: 'memory_edge_origin',
    };
  }

  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  let dbUsed = primaryDb;
  let { data, error } = await primaryDb
    .from('exams')
    .select('code, author_id, school, questions, config, status, created_at')
    .eq('code', code)
    .maybeSingle();

  if (error && isServiceRole) {
    dbUsed = fallbackDb;
    const retryRes = await fallbackDb
      .from('exams')
      .select('code, author_id, school, questions, config, status, created_at')
      .eq('code', code)
      .maybeSingle();
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    return {
      success: false as const,
      status: 503,
      error: 'DATABASE_UNAVAILABLE',
    };
  }
  if (!data) {
    return {
      success: false as const,
      status: 404,
      error: 'EXAM_NOT_FOUND',
    };
  }

  if (data.status === 'DRAFT' && !isPreview) {
    return {
      success: false as const,
      status: 403,
      error: 'EXAM_IS_DRAFT',
    };
  }

  const [tursoRegs, studentRows] = await Promise.all([
    fetchTursoSchoolRegistrations(code).catch(() => []),
    fetchRegisteredStudentsForExamServer(code, dbUsed).catch(() => []),
  ]);

  const rawQuestions: any[] = Array.isArray(data.questions) ? data.questions : [];
  const sanitizedQuestions = rawQuestions.map((q) => stripAnswersFromQuestion(q));
  const mergedConfig = mergeSupplementalSchoolDataIntoConfig(
    data.config as Record<string, any>,
    tursoRegs,
    studentRows
  );
  const sanitizedConfig = sanitizeConfigForStudent(mergedConfig, data.status);
  const examVersion = typeof sanitizedConfig.version === 'number' ? sanitizedConfig.version : 1;
  const authorName = String(sanitizedConfig.authorName || 'Pengajar');

  const bundleEntry: CachedQuestionBundle = {
    code: data.code,
    authorId: data.author_id,
    authorName,
    authorSchool: data.school || '',
    status: data.status,
    version: examVersion,
    config: sanitizedConfig,
    questions: sanitizedQuestions,
    timestamp: Date.now(),
  };

  setBoundedCache(memoryBundleCache, cacheKey, bundleEntry, MAX_BUNDLE_CACHE_SIZE, BUNDLE_CACHE_TTL_MS);
  if (!isPreview) {
    setBoundedCache(
      memoryBundleCache,
      `${code}:latest:std`,
      bundleEntry,
      MAX_BUNDLE_CACHE_SIZE,
      BUNDLE_CACHE_TTL_MS
    );
    setBoundedCache(
      memoryBundleCache,
      `${code}:v${examVersion}:std`,
      bundleEntry,
      MAX_BUNDLE_CACHE_SIZE,
      BUNDLE_CACHE_TTL_MS
    );
    const metaEntry: CachedMetaBundle = {
      code: bundleEntry.code,
      authorId: bundleEntry.authorId,
      authorName: bundleEntry.authorName,
      authorSchool: bundleEntry.authorSchool,
      status: bundleEntry.status,
      version: bundleEntry.version,
      config: bundleEntry.config,
      timestamp: bundleEntry.timestamp,
    };
    setBoundedCache(memoryMetaCache, `${code}:std`, metaEntry, MAX_META_CACHE_SIZE, META_CACHE_TTL_MS);
  }

  return {
    success: true as const,
    code: bundleEntry.code,
    authorId: bundleEntry.authorId,
    authorName: bundleEntry.authorName,
    authorSchool: bundleEntry.authorSchool,
    status: bundleEntry.status,
    version: bundleEntry.version,
    config: bundleEntry.config,
    questions: bundleEntry.questions,
    source: 'origin_database',
  };
}

export function storeWarmBundleInMemory(rawCode: string, rawBundle: any) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  const bundleStatus = String(rawBundle?.status || 'PUBLISHED');
  if (bundleStatus === 'DRAFT') return null;

  const sanitizedConfig = sanitizeConfigForStudent(rawBundle?.config, bundleStatus);
  const version =
    typeof rawBundle?.version === 'number'
      ? rawBundle.version
      : typeof sanitizedConfig.version === 'number'
        ? sanitizedConfig.version
        : 1;
  sanitizedConfig.version = version;

  const rawQuestions: any[] = Array.isArray(rawBundle?.questions) ? rawBundle.questions : [];
  const sanitizedQuestions = rawQuestions.map((q) => stripAnswersFromQuestion(q));
  const authorName = String(rawBundle?.authorName || sanitizedConfig.authorName || 'Pengajar');

  const entry: CachedQuestionBundle = {
    code,
    authorId: rawBundle?.authorId,
    authorName,
    authorSchool: rawBundle?.authorSchool || '',
    status: bundleStatus,
    version,
    config: sanitizedConfig,
    questions: sanitizedQuestions,
    timestamp: Date.now(),
  };

  setBoundedCache(memoryBundleCache, `${code}:latest:std`, entry, MAX_BUNDLE_CACHE_SIZE, BUNDLE_CACHE_TTL_MS);
  setBoundedCache(memoryBundleCache, `${code}:${version}:std`, entry, MAX_BUNDLE_CACHE_SIZE, BUNDLE_CACHE_TTL_MS);
  setBoundedCache(memoryBundleCache, `${code}:v${version}:std`, entry, MAX_BUNDLE_CACHE_SIZE, BUNDLE_CACHE_TTL_MS);
  const metaEntry: CachedMetaBundle = {
    code: entry.code,
    authorId: entry.authorId,
    authorName: entry.authorName,
    authorSchool: entry.authorSchool,
    status: entry.status,
    version: entry.version,
    config: entry.config,
    timestamp: entry.timestamp,
  };
  setBoundedCache(memoryMetaCache, `${code}:std`, metaEntry, MAX_META_CACHE_SIZE, META_CACHE_TTL_MS);

  return entry;
}

export async function getAuthorizedExamSolutions(
  rawCode: string,
  studentId?: string,
  proctorToken?: string,
  proof?: SolutionOwnershipProof
) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    return { success: false as const, status: 400, error: 'EXAM_CODE_REQUIRED' };
  }

  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  let db = primaryDb;

  let { data: exam, error: examError } = await db
    .from('exams')
    .select('code, config, status')
    .eq('code', code)
    .maybeSingle();

  if (examError && isServiceRole) {
    db = fallbackDb;
    const retryRes = await db
      .from('exams')
      .select('code, config, status')
      .eq('code', code)
      .maybeSingle();
    exam = retryRes.data;
    examError = retryRes.error;
  }

  if (examError) {
    return { success: false as const, status: 503, error: 'EXAM_LOOKUP_FAILED' };
  }

  if (!exam) {
    return { success: false as const, status: 404, error: 'EXAM_NOT_FOUND' };
  }

  const config = exam.config || {};
  const allowCorrectAnswer = Boolean(config.showCorrectAnswer);
  const allowSolutionSteps = Boolean(config.showSolutionSteps);
  const isSolutionsAllowed = allowCorrectAnswer || allowSolutionSteps;

  let isEditor = false;
  let isAuthorized = false;

  const trimmedProctorToken = String(proctorToken || '').trim();
  if (trimmedProctorToken && Array.isArray(config.collaborators)) {
    isEditor = config.collaborators.some(
      (c: any) =>
        Boolean(c?.token) &&
        String(c.token).trim() === trimmedProctorToken &&
        c.role === 'editor'
    );
    if (isEditor) isAuthorized = true;
  }

  if (!isAuthorized && studentId && studentId !== 'monitor') {
    if (!isSolutionsAllowed) {
      return {
        success: false as const,
        status: 403,
        error: 'SOLUTIONS_DISABLED_BY_TEACHER',
      };
    }

    const { data: result, error: resultError } = await db
      .from('results')
      .select('id, status, device_id, answers')
      .eq('exam_code', code)
      .eq('student_id', studentId)
      .maybeSingle();

    if (resultError) {
      return { success: false as const, status: 503, error: 'RESULT_LOOKUP_FAILED' };
    }

    if (result && result.status === 'completed') {
      const dbDeviceId = String(
        result.device_id || (result.answers as Record<string, unknown> | null)?._deviceId || ''
      ).trim();
      const dbResultId = result.id ? String(result.id) : '';
      const providedDeviceId = String(proof?.deviceId || '').trim();
      const providedResultId =
        proof?.resultId !== undefined && proof?.resultId !== null
          ? String(proof.resultId).trim()
          : '';

      const hasValidProof = dbDeviceId
        ? Boolean(providedDeviceId) && providedDeviceId === dbDeviceId
        : Boolean(dbResultId) && Boolean(providedResultId) && providedResultId === dbResultId;

      if (!hasValidProof) {
        return {
          success: false as const,
          status: 403,
          error: 'ACCESS_DENIED_OWNERSHIP_PROOF',
        };
      }
      isAuthorized = true;
    }
  }

  if (!isAuthorized) {
    return {
      success: false as const,
      status: 403,
      error: 'ACCESS_DENIED_EXAM_NOT_COMPLETED',
    };
  }

  const filterForCaller = (fullSolutions: Record<string, SolutionEntry>): Record<string, SolutionEntry> => {
    if (isEditor) return fullSolutions;
    const filtered: Record<string, SolutionEntry> = {};
    for (const [id, entry] of Object.entries(fullSolutions)) {
      const next: SolutionEntry = {};
      if (allowCorrectAnswer) {
        next.correctAnswer = entry.correctAnswer;
        if (entry.trueFalseRows) next.trueFalseRows = entry.trueFalseRows;
        if (entry.matchingPairs) next.matchingPairs = entry.matchingPairs;
      }
      if (allowSolutionSteps) {
        next.explanation = entry.explanation;
        next.solutionSteps = entry.solutionSteps;
      }
      filtered[id] = next;
    }
    return filtered;
  };

  const examVersion = typeof config.version === 'number' ? config.version : 1;
  const solCacheKey = `${code}:v${examVersion}`;
  const cachedSolutions = memorySolutionsCache.get(solCacheKey);
  if (cachedSolutions && Date.now() - cachedSolutions.timestamp < SOLUTIONS_CACHE_TTL_MS) {
    return {
      success: true as const,
      code,
      solutions: filterForCaller(cachedSolutions.solutions),
    };
  }

  const { data: qRow, error: qErr } = await db
    .from('exams')
    .select('questions')
    .eq('code', code)
    .maybeSingle();

  if (qErr) {
    return { success: false as const, status: 503, error: 'EXAM_SOLUTIONS_LOOKUP_FAILED' };
  }

  if (!qRow) {
    return { success: false as const, status: 404, error: 'EXAM_NOT_FOUND' };
  }

  const rawQuestions: any[] = Array.isArray(qRow.questions) ? qRow.questions : [];
  const solutions: Record<string, SolutionEntry> = {};

  rawQuestions.forEach((q) => {
    solutions[q.id] = {
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      solutionSteps: q.solutionSteps,
      trueFalseRows: q.trueFalseRows?.map((r: any) => ({ text: r.text, answer: r.answer })),
      matchingPairs: q.matchingPairs?.map((m: any) => ({ left: m.left, right: m.right })),
    };
  });

  setBoundedCache(
    memorySolutionsCache,
    solCacheKey,
    {
      solutions,
      timestamp: Date.now(),
    },
    MAX_SOLUTIONS_CACHE_SIZE,
    SOLUTIONS_CACHE_TTL_MS
  );

  return {
    success: true as const,
    code,
    solutions: filterForCaller(solutions),
  };
}

export async function handleExamMetaRequest(params: {
  code: string;
  isPreview?: boolean;
  fresh?: boolean;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  if (!code) {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: { success: false, error: 'Exam code is required' },
    };
  }

  const isPreview = Boolean(params.isPreview);
  const isFresh = Boolean(params.fresh);
  const meta = await getExamMetaBundle(code, isPreview, { fresh: isFresh });

  if (!meta.success) {
    return {
      status: typeof meta.status === 'number' ? meta.status : 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: meta,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (isPreview || isFresh) {
    headers['Cache-Control'] = 'no-store';
  } else {
    headers['Cache-Control'] = 'public, max-age=0, s-maxage=10, stale-while-revalidate=30';
    headers['CDN-Cache-Control'] = 'public, s-maxage=10';
    headers['Vercel-CDN-Cache-Control'] = 'public, s-maxage=10';
  }

  let tursoPublicConn: { tursoUrl?: string; tursoReadToken?: string } = {};
  if (!isPreview) {
    try {
      const { getServerTursoConfig, inspectTursoJwtRole } = await import('./tursoServerCore.ts');
      const tursoCfg = getServerTursoConfig();
      const rawRoToken = String(
        process.env.VITE_TURSO_READ_TOKEN || process.env.TURSO_READ_TOKEN || ''
      ).trim();
      const safeRoToken = inspectTursoJwtRole(rawRoToken) === 'ro' ? rawRoToken : undefined;
      if (tursoCfg.url && safeRoToken) {
        tursoPublicConn = { tursoUrl: tursoCfg.url, tursoReadToken: safeRoToken };
      }
    } catch {
      /* ignore */
    }
  }

  return { status: 200, headers, body: { ...meta, ...tursoPublicConn } };
}

export async function handleExamKisiKisiRequest(params: {
  code: string;
  isPreview?: boolean;
  fresh?: boolean;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  if (!code) {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: { success: false, error: 'Exam code is required' },
    };
  }

  const isPreview = Boolean(params.isPreview);
  const isFresh = Boolean(params.fresh);
  const kisi = await getExamKisiKisiBundle(code, isPreview, { fresh: isFresh });

  if (!kisi.success) {
    return {
      status: typeof kisi.status === 'number' ? kisi.status : 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: kisi,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (isPreview || isFresh) {
    headers['Cache-Control'] = 'no-store';
  } else {
    headers['Cache-Control'] = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
    headers['CDN-Cache-Control'] = 'public, s-maxage=60';
    headers['Vercel-CDN-Cache-Control'] = 'public, s-maxage=60';
  }

  let tursoPublicConn: { tursoUrl?: string; tursoReadToken?: string } = {};
  if (!isPreview) {
    try {
      const { getServerTursoConfig, inspectTursoJwtRole } = await import('./tursoServerCore.ts');
      const tursoCfg = getServerTursoConfig();
      const rawRoToken = String(
        process.env.VITE_TURSO_READ_TOKEN || process.env.TURSO_READ_TOKEN || ''
      ).trim();
      const safeRoToken = inspectTursoJwtRole(rawRoToken) === 'ro' ? rawRoToken : undefined;
      if (tursoCfg.url && safeRoToken) {
        tursoPublicConn = { tursoUrl: tursoCfg.url, tursoReadToken: safeRoToken };
      }
    } catch {
      /* ignore */
    }
  }

  return { status: 200, headers, body: { ...kisi, ...tursoPublicConn } };
}

export async function handleExamTestRequest(params: {
  code: string;
  versionNum?: number;
  isPreview?: boolean;
  fresh?: boolean;
  ifNoneMatch?: string;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  if (!code) {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: { success: false, error: 'Exam code is required' },
    };
  }

  let hasStaffAuth = false;
  if (params.bearerToken || params.proctorToken) {
    const { verifyTeacherOrProctorBypass } = await import('./tursoServerCore.ts');
    hasStaffAuth = await verifyTeacherOrProctorBypass({
      code,
      bearerToken: params.bearerToken,
      proctorToken: params.proctorToken,
    }).catch(() => false);
  }

  const effectivePreview = Boolean(params.isPreview && hasStaffAuth);
  const bundle = await getStudentQuestionBundle(code, params.versionNum, effectivePreview, {
    fresh: params.fresh,
  });

  if (!bundle.success) {
    return {
      status: typeof bundle.status === 'number' ? bundle.status : 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: bundle,
    };
  }

  if (!hasStaffAuth) {
    const gate = evaluateExamContentScheduleGate(bundle.config, bundle.status);
    if (!gate.allowed) {
      return {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        body: {
          success: false,
          error: gate.reason || 'EXAM_NOT_STARTED_YET',
          startsAt: gate.startsAt,
        },
      };
    }
  }

  if (!effectivePreview && !params.fresh) {
    const etag = `"${code}-v${bundle.version}"`;
    const cacheHeaders: Record<string, string> = {
      ETag: etag,
      'Cache-Control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=3600',
      'CDN-Cache-Control': 'public, s-maxage=86400',
      'Vercel-CDN-Cache-Control': 'public, s-maxage=86400',
    };

    if (params.ifNoneMatch === etag) {
      return {
        status: 304,
        headers: cacheHeaders,
        notModified: true,
      };
    }

    return {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...cacheHeaders },
      body: bundle,
    };
  }

  return {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: bundle,
  };
}

export async function handleExamSolutionsRequest(params: {
  code: string;
  studentId?: string;
  proctorToken?: string;
  deviceId?: string;
  resultId?: string;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  if (!code) {
    return {
      status: 400,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      },
      body: { success: false, error: 'Exam code is required' },
    };
  }

  const result = await getAuthorizedExamSolutions(code, params.studentId, params.proctorToken, {
    deviceId: params.deviceId,
    resultId: params.resultId,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'private, no-cache, no-store, must-revalidate',
  };

  if (!result.success) {
    return {
      status: result.status || 403,
      headers,
      body: result,
    };
  }

  return {
    status: 200,
    headers,
    body: result,
  };
}

function isValidInternalWarmSecret(bearerToken?: string): boolean {
  const configuredSecret = String(process.env.CRON_SECRET || '').trim();
  const provided = String(bearerToken || '').trim();
  if (!configuredSecret || !provided) return false;
  const expectedHash = crypto.createHash('sha256').update(configuredSecret).digest();
  const providedHash = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

export async function handleExamWarmRequest(params: {
  code: string;
  versionNum?: number;
  method?: string;
  examBundle?: any;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!code) {
    return {
      status: 400,
      headers: baseHeaders,
      body: { success: false, error: 'Exam code is required' },
    };
  }

  if (
    String(params.method || '').toUpperCase() === 'POST' &&
    params.examBundle &&
    Array.isArray(params.examBundle.questions)
  ) {
    const hasInternalSecret = isValidInternalWarmSecret(params.bearerToken);
    if (!hasInternalSecret) {
      const bearerToken = String(params.bearerToken || '').trim();
      const proctorToken = String(params.proctorToken || '').trim();
      if (!bearerToken && !proctorToken) {
        return {
          status: 401,
          headers: baseHeaders,
          body: {
            success: false,
            warmed: false,
            error: 'UNAUTHORIZED_WARM_PUSH_REQUIRED',
          },
        };
      }
      const { verifyTeacherWriteAccess } = await import('./tursoServerCore.ts');
      const auth = await verifyTeacherWriteAccess({
        code,
        bearerToken,
        proctorToken,
      });
      if (auth.ok === false) {
        return {
          status: auth.status,
          headers: baseHeaders,
          body: {
            success: false,
            warmed: false,
            error: auth.error,
          },
        };
      }
    }

    const bundleCode = String(params.examBundle?.code || '').trim().toUpperCase();
    if (bundleCode && bundleCode !== code) {
      return {
        status: 400,
        headers: baseHeaders,
        body: {
          success: false,
          warmed: false,
          error: 'EXAM_BUNDLE_CODE_MISMATCH',
        },
      };
    }

    const stored = storeWarmBundleInMemory(code, params.examBundle);
    if (stored) {
      return {
        status: 200,
        headers: baseHeaders,
        body: {
          success: true,
          warmed: true,
          version: stored.version,
          source: 'publish_push',
        },
      };
    }
  }

  const bundle = await getStudentQuestionBundle(code, params.versionNum);
  if (!bundle.success) {
    return {
      status: typeof bundle.status === 'number' ? bundle.status : 500,
      headers: baseHeaders,
      body: bundle,
    };
  }

  return {
    status: 200,
    headers: baseHeaders,
    body: {
      success: true,
      warmed: true,
      version: bundle.version,
      source: bundle.source,
    },
  };
}

export function sendExamContentResponse(res: any, result: ExamContentHttpResult) {
  for (const [key, value] of Object.entries(result.headers)) {
    res.setHeader(key, value);
  }
  if (result.notModified || result.status === 304) {
    return res.status(304).end();
  }
  return res.status(result.status).json(result.body);
}
