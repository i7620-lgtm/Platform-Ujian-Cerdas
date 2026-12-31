// Self-contained Vercel ESM Serverless Handler (Zero relative .ts imports)
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://fidxmkjpdlfawagawrrm.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZpZHhta2pwZGxmYXdhZ2F3cnJtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk3NDgzNjksImV4cCI6MjA4NTMyNDM2OX0.X-ln0rn5tpGgrCpPxiv-FkfPuvAAmORdNRaqwa9RetM';

interface CachedMetaBundle {
  code: string;
  authorId?: string;
  authorName: string;
  authorSchool?: string;
  status: string;
  version: number;
  config: Record<string, any>;
  timestamp: number;
}

interface CachedQuestionBundle<Q = any> extends CachedMetaBundle {
  questions: Q[];
}

interface SolutionEntry {
  correctAnswer?: string;
  explanation?: string;
  solutionSteps?: string;
  trueFalseRows?: { text: string; answer: boolean }[];
  matchingPairs?: { left: string; right: string }[];
}

interface CachedSolutionsBundle {
  solutions: Record<string, SolutionEntry>;
  timestamp: number;
}

interface KisiKisiItem {
  id: string;
  questionType: string;
  level: string;
  category: string;
  kisiKisi: string;
}

interface CachedKisiKisiBundle {
  code: string;
  status: string;
  version: number;
  subject: string;
  items: KisiKisiItem[];
  timestamp: number;
}

interface SolutionOwnershipProof {
  deviceId?: string;
  resultId?: string | number;
}

interface ExamContentHttpResult {
  status: number;
  headers: Record<string, string>;
  body?: Record<string, any>;
  notModified?: boolean;
}

interface TursoSqlArg {
  type: 'null' | 'integer' | 'float' | 'text';
  value?: string | number;
}

const EXAM_CONTENT_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Proctor-Token, X-Device-Id, X-Result-Id',
};

const TURSO_KEY_CONTEXT = 'turso-exam-v1';
const ENVELOPE_PREFIX = 'v1';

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

let schemaInitPromise: Promise<void> | null = null;
let schoolTableInitPromise: Promise<void> | null = null;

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

function getServerSupabase() {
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

function getUserScopedSupabase(bearerToken?: string) {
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

function invalidateExamCache(rawCode: string) {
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

function sanitizeConfigForStudent(config: any, status?: string): Record<string, any> {
  const clean: Record<string, any> = config && typeof config === 'object' ? { ...config } : {};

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

function stripAnswersFromQuestion<T extends Record<string, any>>(q: T): T {
  const sanitizedQ: Record<string, any> = q && typeof q === 'object' ? { ...q } : {};
  if (Array.isArray(sanitizedQ.options)) {
    sanitizedQ.options = [...sanitizedQ.options];
  }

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

const INFO_QUESTION_TYPES = new Set(['INFO', 'KETERANGAN', 'INFORMASI']);

function extractSafeKisiKisiItems(questions: any[]): KisiKisiItem[] {
  if (!Array.isArray(questions)) return [];
  const items: KisiKisiItem[] = [];
  for (let idx = 0; idx < questions.length; idx++) {
    const q = questions[idx];
    if (!q || typeof q !== 'object') continue;
    const rawType = String(q.questionType || q.type || 'MULTIPLE_CHOICE').trim();
    if (INFO_QUESTION_TYPES.has(rawType.toUpperCase())) continue;
    items.push({
      id: String(q.id || `kisi_${idx + 1}`),
      questionType: rawType || 'MULTIPLE_CHOICE',
      level: String(q.level || ''),
      category: String(q.category || ''),
      kisiKisi: String(q.kisiKisi || ''),
    });
  }
  return items;
}

async function getExamKisiKisiBundle(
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

async function getExamMetaBundle(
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

async function getStudentQuestionBundle(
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

function storeWarmBundleInMemory(rawCode: string, rawBundle: any) {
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

async function getAuthorizedExamSolutions(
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

function deriveTursoExamKeyBytes(masterSecret: string, examCode: string): Buffer {
  const secret = String(masterSecret || '').trim();
  const cleanCode = String(examCode || '').trim().toUpperCase();
  if (!secret || !cleanCode) {
    throw new Error('TURSO_EXAM_SECRET and examCode are required to derive key');
  }
  return crypto.createHmac('sha256', secret).update(`${TURSO_KEY_CONTEXT}:${cleanCode}`).digest();
}

function deriveTursoExamKeyBase64Url(masterSecret: string, examCode: string): string {
  return deriveTursoExamKeyBytes(masterSecret, examCode).toString('base64url');
}

function encryptTursoBundlePayload(
  masterSecret: string,
  examCode: string,
  payloadObj: unknown
): string {
  const keyBytes = deriveTursoExamKeyBytes(masterSecret, examCode);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, iv);
  const plaintext = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const cipherWithTag = Buffer.concat([ciphertext, authTag]);

  return `${ENVELOPE_PREFIX}.${iv.toString('base64url')}.${cipherWithTag.toString('base64url')}`;
}

function decryptTursoBundlePayloadServer<T = any>(examKeyBase64Url: string, envelope: string): T | null {
  const parts = String(envelope || '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== ENVELOPE_PREFIX) return null;
  const keyBytes = Buffer.from(examKeyBase64Url, 'base64url');
  const iv = Buffer.from(parts[1], 'base64url');
  const cipherWithTag = Buffer.from(parts[2], 'base64url');
  if (keyBytes.length !== 32 || iv.length !== 12 || cipherWithTag.length <= 16) return null;
  const ciphertext = cipherWithTag.subarray(0, cipherWithTag.length - 16);
  const authTag = cipherWithTag.subarray(cipherWithTag.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(plaintext) as T;
}

function sanitizeQuestionForTurso<T extends Record<string, any>>(q: T): T {
  const clean: Record<string, any> = q && typeof q === 'object' ? { ...q } : {};

  if (Array.isArray(clean.options)) {
    clean.options = [...clean.options];
  }

  delete clean.correctAnswer;
  delete clean.explanation;
  delete clean.solutionSteps;
  delete clean.correctAnswerChart;
  delete clean.optionWeights;
  delete clean.imagePrompt;
  delete clean.svgPrompt;
  // clean.listeningScript is required for student audio player text-to-speech stimulus

  if (Array.isArray(clean.trueFalseRows)) {
    clean.trueFalseRows = clean.trueFalseRows.map((row: any) => {
      const cleanRow = row && typeof row === 'object' ? { ...row } : {};
      delete cleanRow.answer;
      delete cleanRow.trueWeight;
      delete cleanRow.falseWeight;
      return cleanRow;
    });
  }

  if (Array.isArray(clean.matchingPairs)) {
    const rightList = clean.matchingPairs.map((pair: any) => ({
      right: pair?.right,
      rightChart: pair?.rightChart,
    }));
    for (let i = rightList.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [rightList[i], rightList[j]] = [rightList[j], rightList[i]];
    }

    clean.matchingPairs = clean.matchingPairs.map((pair: any, idx: number) => ({
      left: pair?.left,
      leftChart: pair?.leftChart,
      right: rightList[idx]?.right,
      rightChart: rightList[idx]?.rightChart,
    }));
  }

  return clean as T;
}

function sanitizeConfigForTurso(config: any, status?: string): Record<string, any> {
  const clean: Record<string, any> = config && typeof config === 'object' ? { ...config } : {};

  if (Array.isArray(clean.collaborators)) {
    clean.collaborators = clean.collaborators.map((c: any) => ({
      label: c?.label,
      role: c?.role,
      createdAt: c?.createdAt,
    }));
  }

  delete clean.registeredStudents;
  delete clean.certificateSettings;
  delete clean.removedTargetClasses;

  if (status === 'closed') {
    clean.isFinished = true;
  }

  return clean;
}

function buildTursoSafeBundle(rawExam: {
  code: string;
  authorId?: string;
  authorName?: string;
  authorSchool?: string;
  status?: string;
  version?: number;
  config?: any;
  questions?: any[];
}) {
  const code = String(rawExam.code || '').trim().toUpperCase();
  const status = String(rawExam.status || 'PUBLISHED');
  const sanitizedConfig = sanitizeConfigForTurso(rawExam.config, status);
  const version =
    typeof rawExam.version === 'number'
      ? rawExam.version
      : typeof sanitizedConfig.version === 'number'
        ? sanitizedConfig.version
        : 1;
  sanitizedConfig.version = version;

  const rawQuestions = Array.isArray(rawExam.questions) ? rawExam.questions : [];
  const sanitizedQuestions = rawQuestions.map((q) => sanitizeQuestionForTurso(q));
  const authorName = String(rawExam.authorName || sanitizedConfig.authorName || 'Pengajar');

  return {
    code,
    authorId: rawExam.authorId,
    authorName,
    authorSchool: rawExam.authorSchool || '',
    status,
    version,
    config: sanitizedConfig,
    questions: sanitizedQuestions,
  };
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

function getServerTursoConfig() {
  const url = normalizeTursoHttpUrl(
    process.env.TURSO_DATABASE_URL ||
      process.env.TURSO_URL ||
      process.env.VITE_TURSO_DATABASE_URL ||
      process.env.VITE_TURSO_URL
  );
  const authToken = String(
    process.env.TURSO_AUTH_TOKEN ||
      process.env.TURSO_WRITE_TOKEN ||
      process.env.TURSO_RW_TOKEN ||
      ''
  ).trim();
  const examSecret = String(process.env.TURSO_EXAM_SECRET || '').trim();

  return {
    url,
    authToken,
    examSecret,
    isSyncConfigured: Boolean(url && authToken && examSecret),
    isDbWritable: Boolean(url && authToken),
    isKeyConfigured: Boolean(url && examSecret),
  };
}

function decodeTursoCellValue(cell: any): any {
  if (!cell || cell.type === 'null') return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'float') return Number(cell.value);
  return cell.value ?? null;
}

function inspectTursoJwtRole(rawToken?: string): 'rw' | 'ro' | 'invalid' | 'missing' {
  const token = String(rawToken || '').trim();
  if (!token) return 'missing';
  const parts = token.split('.');
  if (parts.length !== 3) return 'invalid';
  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson) as { a?: string };
    if (payload.a === 'ro') return 'ro';
    return 'rw';
  } catch {
    return 'invalid';
  }
}

function encodeTursoArg(val: string | number | null | undefined): TursoSqlArg {
  if (val === null || val === undefined) {
    return { type: 'null' };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { type: 'integer', value: String(val) };
    }
    return { type: 'float', value: val };
  }
  return { type: 'text', value: String(val) };
}

async function executeTursoPipeline(
  url: string,
  authToken: string,
  statements: Array<{ sql: string; args?: Array<string | number | null | undefined> }>
) {
  const requests: any[] = statements.map((s) => ({
    type: 'execute',
    stmt: {
      sql: s.sql,
      ...(s.args && s.args.length > 0 ? { args: s.args.map(encodeTursoArg) } : {}),
    },
  }));
  requests.push({ type: 'close' });

  const response = await fetch(`${url}/v2/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Turso HTTP error ${response.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`);
  }

  const data = (await response.json()) as {
    results?: Array<{ type: string; error?: { message?: string }; response?: any }>;
  };

  for (const res of data.results || []) {
    if (res.type === 'error') {
      throw new Error(res.error?.message || 'Turso SQL execution error');
    }
  }

  return data.results || [];
}

async function ensureTursoSchema(url: string, authToken: string): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = executeTursoPipeline(url, authToken, [
      {
        sql: `CREATE TABLE IF NOT EXISTS turso_exams (
          code TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          version INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          encrypted_payload TEXT
        )`,
      },
      {
        sql: `CREATE TABLE IF NOT EXISTS turso_exam_kisi_kisi (
          code TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          version INTEGER NOT NULL,
          subject TEXT NOT NULL,
          config_json TEXT NOT NULL,
          kisi_kisi_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
      },
    ])
      .then(() => undefined)
      .catch((err) => {
        schemaInitPromise = null;
        throw err;
      });
  }
  return schemaInitPromise;
}

async function ensureSchoolRegistrationTable(url: string, authToken: string): Promise<void> {
  if (!schoolTableInitPromise) {
    schoolTableInitPromise = executeTursoPipeline(url, authToken, [
      {
        sql: `CREATE TABLE IF NOT EXISTS turso_school_registrations (
          exam_code TEXT NOT NULL,
          school_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (exam_code, school_key)
        )`,
      },
    ])
      .then(() => undefined)
      .catch((err) => {
        schoolTableInitPromise = null;
        throw err;
      });
  }
  return schoolTableInitPromise;
}

interface SupplementalSchoolRecord {
  schoolName: string;
  classes?: string[];
  students?: Array<Record<string, any>>;
  sessions?: Array<Record<string, any>>;
  targetClasses?: string[];
  existingSessionLinks?: Array<{ sessionId: string; targetClasses: string[] }>;
}

const cleanRegStr = (val: unknown, maxLen = 180): string =>
  String(val ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);

const regPad2 = (n: number): string => String(n).padStart(2, '0');

function extractRegExamDateInTz(rawDate?: unknown, tz?: string): string {
  const trimmed = String(rawDate ?? '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (trimmed.includes('T')) {
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms)) {
      const offsetH = tz === 'WITA' ? 8 : tz === 'WIT' ? 9 : 7;
      const shifted = new Date(ms + offsetH * 3600_000);
      return `${shifted.getUTCFullYear()}-${regPad2(shifted.getUTCMonth() + 1)}-${regPad2(shifted.getUTCDate())}`;
    }
  }
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return isoMatch ? isoMatch[1] : '';
}

function getRegExamDateBounds(config?: Record<string, any> | null) {
  const tz = typeof config?.timezone === 'string' ? config.timezone : 'WIB';
  const startDate = extractRegExamDateInTz(config?.startDate || config?.date, tz);
  const endRaw = extractRegExamDateInTz(config?.endDate || config?.date, tz);
  const endDate = endRaw && (!startDate || endRaw >= startDate) ? endRaw : startDate;
  return { startDate, endDate };
}

function parseRegMinutesStrict(hhmm?: unknown): number | null {
  const s = String(hhmm ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

const stripRegClassCapacity = (rawClass: string): string =>
  String(rawClass || '').replace(/\s*\(\d+\)\s*$/, '').trim();

function resolveRegSchoolAndClassFromTag(
  tag: string,
  hostSchool: string
): { schoolName: string; className: string } {
  const clean = stripRegClassCapacity(tag);
  if (!clean) return { schoolName: hostSchool, className: '' };

  if (clean.includes(' - ')) {
    const idx = clean.lastIndexOf(' - ');
    const potentialSchool = clean.slice(0, idx).trim();
    const potentialClass = clean.slice(idx + 3).trim();
    if (potentialSchool && potentialClass) {
      return { schoolName: potentialSchool, className: potentialClass };
    }
  }

  if (clean.includes('-') && !clean.startsWith('-')) {
    const idx = clean.lastIndexOf('-');
    const potentialSchool = clean.slice(0, idx).trim();
    const potentialClass = clean.slice(idx + 1).trim();
    if (potentialSchool && potentialClass && !/^kelas\s*\d+$/i.test(potentialSchool)) {
      return { schoolName: potentialSchool, className: potentialClass };
    }
  }

  return { schoolName: hostSchool, className: clean };
}

const regStudentDedupeKey = (
  schoolName: unknown,
  className: unknown,
  fullName: unknown,
  absentNumber: unknown
): string =>
  [
    cleanRegStr(schoolName, 160).toLowerCase(),
    cleanRegStr(className, 80).toLowerCase(),
    cleanRegStr(fullName, 160).toLowerCase(),
    cleanRegStr(absentNumber, 30).replace(/^0+/, '').toLowerCase(),
  ].join('|');

function validateAndNormalizeSchoolRegistration(raw: any, examConfig?: Record<string, any> | null) {
  const schoolName = cleanRegStr(raw?.schoolName, 160);
  if (!schoolName) {
    return { ok: false as const, error: 'Nama sekolah tidak boleh kosong.' };
  }

  const rawStudents = Array.isArray(raw?.students) ? raw.students : [];
  if (rawStudents.length > 2500) {
    return { ok: false as const, error: 'Jumlah siswa melebihi batas maksimal 2500 per pendaftaran.' };
  }

  const students: any[] = [];
  const seenStudentKeys = new Set<string>();
  const classMap = new Map<string, string>();

  const registerClassName = (rawName: string): string => {
    const cleaned = cleanRegStr(rawName, 80);
    if (!cleaned) return '';
    const key = cleaned.toLowerCase();
    const existing = classMap.get(key);
    if (existing) return existing;
    classMap.set(key, cleaned);
    return cleaned;
  };

  if (Array.isArray(raw?.classes)) {
    for (const c of raw.classes) {
      registerClassName(c);
    }
  }

  for (const s of rawStudents) {
    if (!s || typeof s !== 'object') continue;
    const fullName = cleanRegStr(s.fullName || s.student_name, 160);
    const rawClassName = cleanRegStr(s.className || s.class_name, 80);
    const className = rawClassName ? registerClassName(rawClassName) : '';
    const absentNumber = cleanRegStr(s.absentNumber ?? s.absent_number ?? '', 30);
    const studentSchool = cleanRegStr(s.schoolName || s.school_name || schoolName, 160) || schoolName;
    if (!fullName && !className) continue;
    if (!fullName) continue;

    const key = regStudentDedupeKey(studentSchool, className, fullName, absentNumber);
    if (seenStudentKeys.has(key)) continue;
    seenStudentKeys.add(key);

    students.push({
      fullName,
      student_name: fullName,
      absentNumber,
      absent_number: absentNumber || null,
      className,
      class_name: className,
      schoolName: studentSchool,
      school_name: studentSchool,
    });
  }

  const classes = Array.from(classMap.values());
  const { startDate, endDate } = getRegExamDateBounds(examConfig);
  const defaultStart = cleanRegStr(examConfig?.startTime || '08:00', 10) || '08:00';
  const defaultEnd = cleanRegStr(examConfig?.endTime || '10:00', 10) || '10:00';
  const existingSessions = Array.isArray(examConfig?.dailySessions) ? examConfig!.dailySessions : [];
  const rawAssignments = raw?.assignments && typeof raw.assignments === 'object' ? raw.assignments : {};
  const assignments: Record<string, any> = {};

  for (const cls of classes) {
    const src = rawAssignments[cls];
    const mode =
      src?.mode === 'existing'
        ? 'existing'
        : src?.mode === 'new'
          ? 'new'
          : existingSessions.length > 0
            ? 'existing'
            : 'new';

    if (mode === 'existing') {
      const sessionId = cleanRegStr(src?.existingSessionId || existingSessions[0]?.id || '', 120);
      if (!sessionId) {
        return { ok: false as const, error: `Silakan pilih sesi untuk kelas ${cls}.` };
      }
      if (existingSessions.length > 0 && !existingSessions.some((s: any) => s?.id === sessionId)) {
        return { ok: false as const, error: `Sesi yang dipilih untuk kelas ${cls} tidak ditemukan.` };
      }
      assignments[cls] = { mode: 'existing', existingSessionId: sessionId };
    } else {
      const sessionDate = cleanRegStr(src?.newSessionDate || startDate, 20) || startDate;
      const startTime = cleanRegStr(src?.newSessionStartTime || defaultStart, 10) || defaultStart;
      const endTime = cleanRegStr(src?.newSessionEndTime || defaultEnd, 10) || defaultEnd;

      if (sessionDate && !/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
        return { ok: false as const, error: `Format tanggal sesi untuk kelas ${cls} tidak valid.` };
      }
      if (startDate && endDate && sessionDate && (sessionDate < startDate || sessionDate > endDate)) {
        return {
          ok: false as const,
          error: `Tanggal sesi untuk kelas ${cls} (${sessionDate}) harus berada dalam rentang ujian (${startDate} s.d. ${endDate}).`,
        };
      }
      const startMins = parseRegMinutesStrict(startTime);
      const endMins = parseRegMinutesStrict(endTime);
      if (startMins === null || endMins === null || endMins <= startMins) {
        return {
          ok: false as const,
          error: `Jam selesai (${endTime}) harus setelah jam mulai (${startTime}) untuk kelas ${cls}.`,
        };
      }
      assignments[cls] = {
        mode: 'new',
        newSessionDate: sessionDate,
        newSessionStartTime: startTime,
        newSessionEndTime: endTime,
      };
    }
  }

  return { ok: true as const, data: { schoolName, classes, students, assignments } };
}

function normApiTargetClassKey(raw: string): string {
  const clean = String(raw || '')
    .replace(/(?:\s*\(\s*\d+\s*\)|:\s*\d+)\s*$/, '')
    .trim();
  if (!clean) return '';
  const resolved = resolveRegSchoolAndClassFromTag(clean, '');
  const normSchool = resolved.schoolName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normClass = (resolved.className || clean)
    .toLowerCase()
    .replace(/^(?:kelas|kls)\s+/i, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
  if (!normClass) return clean.toLowerCase();
  return `${normSchool}::${normClass}`;
}

function pushApiUniqueTargetClass(list: string[], candidate: string): void {
  const clean = String(candidate || '').trim();
  if (!clean) return;
  const candidateKey = normApiTargetClassKey(clean);
  if (!list.some((item) => normApiTargetClassKey(item) === candidateKey)) {
    list.push(clean);
  }
}

function isApiSchoolClassTagEquivalent(tagA: string, tagB: string, hostSchool?: string): boolean {
  const stripCap = (s: string) => String(s || '').replace(/(?:\s*\(\s*\d+\s*\)|:\s*\d+)\s*$/, '').trim();
  const cleanA = stripCap(tagA);
  const cleanB = stripCap(tagB);
  if (!cleanA || !cleanB) return false;
  if (cleanA.toLowerCase() === cleanB.toLowerCase()) return true;

  const resA = resolveRegSchoolAndClassFromTag(cleanA, '');
  const resB = resolveRegSchoolAndClassFromTag(cleanB, '');
  const normCls = (s: string) =>
    s
      .toLowerCase()
      .replace(/^(?:kelas|kls)\s+/i, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();
  const normSch = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const clsA = normCls(resA.className || cleanA);
  const clsB = normCls(resB.className || cleanB);
  if (!clsA || !clsB || clsA !== clsB) return false;

  const schA = normSch(resA.schoolName);
  const schB = normSch(resB.schoolName);
  if (schA && schB) return schA === schB;
  if (!schA && !schB) return true;

  const hostNorm = normSch(hostSchool || '');
  if (hostNorm) {
    return (schA || schB) === hostNorm;
  }
  return false;
}

function mergeSchoolRegistrationIntoConfig(currentConfigRaw: Record<string, any> | null | undefined, registration: any) {
  const currentConfig =
    currentConfigRaw && typeof currentConfigRaw === 'object' ? { ...currentConfigRaw } : {};

  const existingTargetClasses: string[] = Array.isArray(currentConfig.targetClasses)
    ? [...currentConfig.targetClasses]
    : [];
  const newClassesWithSchool: string[] = [];
  const updatedTargetClasses = [...existingTargetClasses];
  for (const c of registration.classes) {
    const formatted = `${registration.schoolName} - ${c}`;
    newClassesWithSchool.push(formatted);
    pushApiUniqueTargetClass(updatedTargetClasses, formatted);
  }

  const existingStudents: any[] = Array.isArray(currentConfig.registeredStudents)
    ? [...currentConfig.registeredStudents]
    : [];
  const seenStudents = new Set<string>();
  for (const st of existingStudents) {
    if (!st || typeof st !== 'object') continue;
    seenStudents.add(
      regStudentDedupeKey(
        st.schoolName || st.school_name || '',
        st.className || st.class_name || '',
        st.fullName || st.student_name || '',
        st.absentNumber ?? st.absent_number ?? ''
      )
    );
  }
  const updatedStudents = [...existingStudents];
  for (const st of registration.students) {
    const key = regStudentDedupeKey(st.schoolName, st.className, st.fullName, st.absentNumber);
    if (!seenStudents.has(key)) {
      seenStudents.add(key);
      updatedStudents.push({ ...st });
    }
  }

  let updatedSessions: Array<Record<string, any>> = Array.isArray(currentConfig.dailySessions)
    ? currentConfig.dailySessions.map((s: any) => ({
        ...s,
        targetClasses: Array.isArray(s?.targetClasses) ? [...s.targetClasses] : [],
      }))
    : [];

  const createdSessions: Array<Record<string, any>> = [];
  const existingLinkMap = new Map<string, Set<string>>();
  const { startDate: examStartDate } = getRegExamDateBounds(currentConfig);
  const fallbackStart = String(currentConfig.startTime || '08:00');
  const fallbackEnd = String(currentConfig.endTime || '10:00');

  for (const className of registration.classes) {
    const fullClassName = `${registration.schoolName} - ${className}`;
    const assignment = registration.assignments[className] || {
      mode: updatedSessions.length > 0 ? 'existing' : 'new',
      existingSessionId: updatedSessions[0]?.id,
      newSessionDate: examStartDate,
      newSessionStartTime: fallbackStart,
      newSessionEndTime: fallbackEnd,
    };

    if (assignment.mode === 'existing' && assignment.existingSessionId) {
      updatedSessions = updatedSessions.map((session) => {
        if (session.id === assignment.existingSessionId) {
          const list = Array.isArray(session.targetClasses) ? [...session.targetClasses] : [];
          pushApiUniqueTargetClass(list, fullClassName);
          if (!existingLinkMap.has(session.id)) existingLinkMap.set(session.id, new Set());
          existingLinkMap.get(session.id)!.add(fullClassName);
          return { ...session, targetClasses: list };
        }
        return session;
      });
    } else if (assignment.mode === 'new') {
      const sDate = assignment.newSessionDate || examStartDate;
      const sStart = assignment.newSessionStartTime || fallbackStart;
      const sEnd = assignment.newSessionEndTime || fallbackEnd;
      const sessionName = `${registration.schoolName} - ${sStart}-${sEnd}`;

      const matchingIdx = updatedSessions.findIndex(
        (s) =>
          String(s.name || '').trim().toLowerCase() === sessionName.toLowerCase() &&
          String(s.date || '') === String(sDate || '') &&
          String(s.startTime || '') === sStart &&
          String(s.endTime || '') === sEnd &&
          s.isGeneral === false
      );

      if (matchingIdx !== -1) {
        const existingTarget = updatedSessions[matchingIdx];
        const clsList = Array.isArray(existingTarget.targetClasses) ? [...existingTarget.targetClasses] : [];
        if (!clsList.includes(fullClassName)) clsList.push(fullClassName);
        updatedSessions[matchingIdx] = { ...existingTarget, targetClasses: clsList };
      } else {
        const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const newSession = {
          id: `session_${suffix}`,
          name: sessionName,
          dateMode: sDate ? 'SPECIFIC_DATE' : 'ALL_DAYS',
          date: sDate,
          startTime: sStart,
          endTime: sEnd,
          targetClasses: [fullClassName],
          isGeneral: false,
        };
        updatedSessions.push(newSession);
        createdSessions.push(newSession);
      }
    }
  }

  const currentVersion =
    typeof currentConfig.version === 'number' && Number.isFinite(currentConfig.version)
      ? currentConfig.version
      : 1;
  const nextVersion = currentVersion + 1;

  const existingSessionLinks = Array.from(existingLinkMap.entries()).map(([sessionId, clsSet]) => ({
    sessionId,
    targetClasses: Array.from(clsSet),
  }));

  const existingRemoved: string[] = Array.isArray(currentConfig.removedTargetClasses)
    ? currentConfig.removedTargetClasses
    : [];
  const nextRemoved = existingRemoved.filter(
    (rt) =>
      !newClassesWithSchool.some((added) =>
        isApiSchoolClassTagEquivalent(rt, added, currentConfig.schoolName)
      )
  );

  const updatedConfig: Record<string, any> = {
    ...currentConfig,
    targetClasses: updatedTargetClasses,
    removedTargetClasses: nextRemoved,
    registeredStudents: updatedStudents,
    dailySessions: updatedSessions,
    enableDailyWindow: updatedSessions.length > 0 ? true : currentConfig.enableDailyWindow,
    version: nextVersion,
  };

  return {
    updatedConfig,
    newClassesWithSchool,
    createdSessions,
    existingSessionLinks,
    nextVersion,
  };
}

function mergeSupplementalSchoolDataIntoConfig(
  baseConfigRaw: Record<string, any> | null | undefined,
  supplementalRecords: SupplementalSchoolRecord[],
  registeredStudentRows?: Array<Record<string, any>>
): Record<string, any> {
  const baseConfig = baseConfigRaw && typeof baseConfigRaw === 'object' ? { ...baseConfigRaw } : {};
  const targetClasses: string[] = Array.isArray(baseConfig.targetClasses) ? [...baseConfig.targetClasses] : [];

  const mergedStudents: any[] = Array.isArray(baseConfig.registeredStudents)
    ? [...baseConfig.registeredStudents]
    : [];
  const seenStudents = new Set<string>();
  for (const st of mergedStudents) {
    if (!st || typeof st !== 'object') continue;
    seenStudents.add(
      regStudentDedupeKey(
        st.schoolName || st.school_name || '',
        st.className || st.class_name || '',
        st.fullName || st.student_name || '',
        st.absentNumber ?? st.absent_number ?? ''
      )
    );
  }

  let mergedSessions: Array<Record<string, any>> = Array.isArray(baseConfig.dailySessions)
    ? baseConfig.dailySessions.map((s: any) => ({
        ...s,
        targetClasses: Array.isArray(s?.targetClasses) ? [...s.targetClasses] : [],
      }))
    : [];

  const hostSchool = cleanRegStr(baseConfig.authorSchool || baseConfig.schoolName || '', 160);
  const removedTargets: string[] = Array.isArray(baseConfig.removedTargetClasses)
    ? baseConfig.removedTargetClasses.filter((x: unknown) => typeof x === 'string' && x.trim())
    : [];
  const isClassRemovedByAuthor = (candidateTag: string): boolean => {
    if (removedTargets.length === 0 || !candidateTag) return false;
    return removedTargets.some((rt) =>
      isApiSchoolClassTagEquivalent(rt, candidateTag, hostSchool)
    );
  };

  for (const rec of supplementalRecords || []) {
    if (!rec || !rec.schoolName) continue;
    const recSchool = cleanRegStr(rec.schoolName, 160);
    const recSchoolLower = recSchool.toLowerCase();

    // Check if baseConfig already has authoritative knowledge of this school
    const baseKnowsSchool =
      (Array.isArray(baseConfig.targetClasses) ? baseConfig.targetClasses : []).some((tc: string) => {
        const res = resolveRegSchoolAndClassFromTag(tc, '');
        return res.schoolName.toLowerCase() === recSchoolLower;
      }) ||
      (Array.isArray(baseConfig.registeredStudents) ? baseConfig.registeredStudents : []).some((st: any) => {
        const sName = cleanRegStr(st.schoolName || st.school_name || '', 160).toLowerCase();
        return sName === recSchoolLower;
      }) ||
      (Array.isArray(baseConfig.dailySessions) ? baseConfig.dailySessions : []).some((sess: any) => {
        if (Array.isArray(sess.targetClasses)) {
          if (
            sess.targetClasses.some(
              (tc: string) =>
                resolveRegSchoolAndClassFromTag(tc, '').schoolName.toLowerCase() === recSchoolLower
            )
          ) {
            return true;
          }
        }
        const sessNameLower = cleanRegStr(sess.name || '', 180).toLowerCase();
        if (
          sessNameLower &&
          (sessNameLower === recSchoolLower || sessNameLower.startsWith(`${recSchoolLower} - `))
        ) {
          return true;
        }
        return false;
      });

    if (Array.isArray(rec.targetClasses)) {
      rec.targetClasses.forEach((tc) => {
        if (tc && !isClassRemovedByAuthor(tc)) {
          pushApiUniqueTargetClass(targetClasses, tc);
        }
      });
    } else if (Array.isArray(rec.classes)) {
      rec.classes.forEach((c) => {
        const formatted = `${rec.schoolName} - ${c}`;
        if (c && !isClassRemovedByAuthor(formatted)) {
          pushApiUniqueTargetClass(targetClasses, formatted);
        }
      });
    }

    if (Array.isArray(rec.students)) {
      for (const st of rec.students) {
        const sSchool = st.schoolName || st.school_name || rec.schoolName;
        const sClass = st.className || st.class_name || '';
        const sName = st.fullName || st.student_name || '';
        const sAbsent = st.absentNumber ?? st.absent_number ?? '';
        if (!sName) continue;
        const studentClassTag = sSchool && sClass ? `${sSchool} - ${sClass}` : sClass;
        if (studentClassTag && isClassRemovedByAuthor(studentClassTag)) continue;
        const key = regStudentDedupeKey(sSchool, sClass, sName, sAbsent);
        if (!seenStudents.has(key)) {
          seenStudents.add(key);
          mergedStudents.push({
            fullName: sName,
            student_name: sName,
            absentNumber: String(sAbsent || ''),
            absent_number: sAbsent || null,
            className: sClass,
            class_name: sClass,
            schoolName: sSchool,
            school_name: sSchool,
          });
        }
      }
    }

    // Only merge supplemental sessions/links when baseConfig does not yet know this school
    if (!baseKnowsSchool) {
      if (Array.isArray(rec.existingSessionLinks)) {
        for (const link of rec.existingSessionLinks) {
          const validLinkClasses = (Array.isArray(link.targetClasses) ? link.targetClasses : [])
            .filter((tc) => !isClassRemovedByAuthor(tc));
          if (validLinkClasses.length === 0) continue;
          mergedSessions = mergedSessions.map((sess) => {
            if (sess.id !== link.sessionId) return sess;
            const set = new Set<string>([
              ...(Array.isArray(sess.targetClasses) ? sess.targetClasses : []),
              ...validLinkClasses,
            ]);
            return { ...sess, targetClasses: Array.from(set) };
          });
        }
      }

      if (Array.isArray(rec.sessions)) {
        for (const sess of rec.sessions) {
          if (!sess || !sess.id) continue;
          const existingIdx = mergedSessions.findIndex((s) => s.id === sess.id);
          if (existingIdx === -1) {
            const semIdx = mergedSessions.findIndex(
              (s) =>
                String(s.name || '').trim().toLowerCase() === String(sess.name || '').trim().toLowerCase() &&
                String(s.date || '') === String(sess.date || '') &&
                String(s.startTime || '') === String(sess.startTime || '') &&
                String(s.endTime || '') === String(sess.endTime || '')
            );
            if (semIdx === -1) {
              const assignedClasses = new Set<string>();
              mergedSessions.forEach((s) => {
                (s.targetClasses || []).forEach((tc: string) => assignedClasses.add(tc));
              });

              const candidateClasses = Array.isArray(sess.targetClasses)
                ? sess.targetClasses.filter((tc: string) => !assignedClasses.has(tc) && !isClassRemovedByAuthor(tc))
                : [];

              if (candidateClasses.length > 0 || sess.isGeneral) {
                mergedSessions.push({
                  ...sess,
                  targetClasses: candidateClasses,
                });
              }
            } else {
              const candidateClasses = Array.isArray(sess.targetClasses)
                ? sess.targetClasses.filter((tc: string) => !isClassRemovedByAuthor(tc))
                : [];
              if (candidateClasses.length > 0) {
                const set = new Set<string>([
                  ...(mergedSessions[semIdx].targetClasses || []),
                  ...candidateClasses,
                ]);
                mergedSessions[semIdx] = { ...mergedSessions[semIdx], targetClasses: Array.from(set) };
              }
            }
          }
        }
      }
    }
  }

  for (const row of registeredStudentRows || []) {
    if (!row) continue;
    const sSchool = cleanRegStr(row.school_name, 160);
    const sClass = cleanRegStr(row.class_name, 80);
    const sName = cleanRegStr(row.student_name, 160);
    const sAbsent = cleanRegStr(row.absent_number ?? '', 30);

    const studentClassTag = sSchool && sClass ? `${sSchool} - ${sClass}` : sClass;
    if (studentClassTag && isClassRemovedByAuthor(studentClassTag)) {
      continue;
    }

    if (sSchool && sClass) {
      pushApiUniqueTargetClass(targetClasses, `${sSchool} - ${sClass}`);
    }
    if (sName) {
      const key = regStudentDedupeKey(sSchool, sClass, sName, sAbsent);
      if (!seenStudents.has(key)) {
        seenStudents.add(key);
        mergedStudents.push({
          fullName: sName,
          student_name: sName,
          absentNumber: sAbsent,
          absent_number: sAbsent || null,
          className: sClass,
          class_name: sClass,
          schoolName: sSchool,
          school_name: sSchool,
        });
      }
    }
  }

  return {
    ...baseConfig,
    targetClasses,
    registeredStudents: mergedStudents,
    dailySessions: mergedSessions,
    enableDailyWindow: mergedSessions.length > 0 ? true : baseConfig.enableDailyWindow,
  };
}

async function fetchTursoSchoolRegistrations(examCode: string): Promise<SupplementalSchoolRecord[]> {
  const cfg = getServerTursoConfig();
  if (!cfg.isDbWritable) return [];
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return [];
  try {
    const res = await executeTursoPipeline(cfg.url, cfg.authToken, [
      {
        sql: 'SELECT payload_json FROM turso_school_registrations WHERE exam_code = ? ORDER BY updated_at ASC',
        args: [code],
      },
    ]);
    const rows = res?.[0]?.response?.result?.rows || [];
    const records: SupplementalSchoolRecord[] = [];
    for (const row of rows) {
      const jsonStr = decodeTursoCellValue(row?.[0]);
      if (typeof jsonStr === 'string' && jsonStr) {
        try {
          const parsed = JSON.parse(jsonStr) as SupplementalSchoolRecord;
          if (parsed && parsed.schoolName) records.push(parsed);
        } catch {
          /* ignore */
        }
      }
    }
    return records;
  } catch {
    return [];
  }
}

async function upsertTursoSchoolRegistration(examCode: string, record: SupplementalSchoolRecord): Promise<boolean> {
  const cfg = getServerTursoConfig();
  if (!cfg.isDbWritable) return false;
  const code = String(examCode || '').trim().toUpperCase();
  const schoolKey = cleanRegStr(record.schoolName, 160).toLowerCase();
  if (!code || !schoolKey) return false;

  try {
    await ensureSchoolRegistrationTable(cfg.url, cfg.authToken);
    const existingRows = await executeTursoPipeline(cfg.url, cfg.authToken, [
      {
        sql: 'SELECT payload_json FROM turso_school_registrations WHERE exam_code = ? AND school_key = ? LIMIT 1',
        args: [code, schoolKey],
      },
    ]);

    let finalRecord = record;
    const existingJson = decodeTursoCellValue(existingRows?.[0]?.response?.result?.rows?.[0]?.[0]);
    if (typeof existingJson === 'string' && existingJson) {
      try {
        const prev = JSON.parse(existingJson) as SupplementalSchoolRecord;
        const mergedStudents: Array<Record<string, any>> = [];
        const seenStudentKeys = new Set<string>();
        for (const st of [...(prev.students || []), ...(record.students || [])]) {
          if (!st || typeof st !== 'object') continue;
          const k = regStudentDedupeKey(
            st.schoolName || st.school_name || record.schoolName,
            st.className || st.class_name || '',
            st.fullName || st.student_name || '',
            st.absentNumber ?? st.absent_number ?? ''
          );
          if (!seenStudentKeys.has(k)) {
            seenStudentKeys.add(k);
            mergedStudents.push(st);
          }
        }

        const mergedSessionMap = new Map<string, Record<string, any>>();
        for (const sess of [...(prev.sessions || []), ...(record.sessions || [])]) {
          if (sess && sess.id) {
            mergedSessionMap.set(String(sess.id), sess);
          }
        }

        const mergedLinkMap = new Map<string, Set<string>>();
        for (const link of [...(prev.existingSessionLinks || []), ...(record.existingSessionLinks || [])]) {
          if (!link || !link.sessionId) continue;
          if (!mergedLinkMap.has(link.sessionId)) {
            mergedLinkMap.set(link.sessionId, new Set<string>());
          }
          const clsSet = mergedLinkMap.get(link.sessionId)!;
          (Array.isArray(link.targetClasses) ? link.targetClasses : []).forEach((tc) => {
            if (tc) clsSet.add(tc);
          });
        }

        finalRecord = {
          schoolName: record.schoolName,
          classes: Array.from(new Set([...(prev.classes || []), ...(record.classes || [])])),
          targetClasses: Array.from(new Set([...(prev.targetClasses || []), ...(record.targetClasses || [])])),
          students: mergedStudents,
          sessions: Array.from(mergedSessionMap.values()),
          existingSessionLinks: Array.from(mergedLinkMap.entries()).map(([sessionId, clsSet]) => ({
            sessionId,
            targetClasses: Array.from(clsSet),
          })),
        };
      } catch {
        finalRecord = record;
      }
    }

    await executeTursoPipeline(cfg.url, cfg.authToken, [
      {
        sql: `INSERT INTO turso_school_registrations (exam_code, school_key, payload_json, updated_at)
              VALUES (?, ?, ?, ?)
              ON CONFLICT(exam_code, school_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at`,
        args: [code, schoolKey, JSON.stringify(finalRecord), Date.now()],
      },
    ]);
    return true;
  } catch (err) {
    console.warn('Turso upsertTursoSchoolRegistration failed:', err);
    return false;
  }
}

async function reconcileTursoSchoolRegistrationsWithExamConfig(
  examCode: string,
  activeConfig: Record<string, any>
): Promise<boolean> {
  const cfg = getServerTursoConfig();
  if (!cfg.isDbWritable) return false;
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return false;

  try {
    await ensureSchoolRegistrationTable(cfg.url, cfg.authToken);
    const existingRegs = await fetchTursoSchoolRegistrations(code);
    if (!existingRegs || existingRegs.length === 0) return true;

    const hostSchool = cleanRegStr(activeConfig.authorSchool || activeConfig.schoolName || '', 160);
    const activeDailySessions: any[] = Array.isArray(activeConfig.dailySessions)
      ? activeConfig.dailySessions
      : [];
    const activeSessionsById = new Map<string, any>();
    for (const sess of activeDailySessions) {
      if (sess && sess.id) {
        activeSessionsById.set(String(sess.id), sess);
      }
    }

    const statements: Array<{ sql: string; args?: Array<string | number | null | undefined> }> = [];

    for (const rec of existingRegs) {
      if (!rec || !rec.schoolName) continue;
      const schoolNameClean = cleanRegStr(rec.schoolName, 160);
      const schoolKey = schoolNameClean.toLowerCase();

      const matchingActiveSessions = activeDailySessions.filter((sess) => {
        if (Array.isArray(sess.targetClasses)) {
          if (
            sess.targetClasses.some(
              (tc: string) =>
                cleanRegStr(resolveRegSchoolAndClassFromTag(tc, '').schoolName, 160).toLowerCase() === schoolKey
            )
          ) {
            return true;
          }
        }
        const sessNameLower = cleanRegStr(sess.name || '', 180).toLowerCase();
        if (
          sessNameLower &&
          (sessNameLower === schoolKey || sessNameLower.startsWith(`${schoolKey} - `))
        ) {
          return true;
        }
        return false;
      });

      const reconciledLinks = (Array.isArray(rec.existingSessionLinks) ? rec.existingSessionLinks : [])
        .map((link) => {
          const activeSess = activeSessionsById.get(String(link?.sessionId || ''));
          if (!activeSess) return null;
          const activeTargets = Array.isArray(activeSess.targetClasses) ? activeSess.targetClasses : [];
          const filteredClasses = (Array.isArray(link.targetClasses) ? link.targetClasses : []).filter(
            (tc) => activeTargets.some((at: string) => isApiSchoolClassTagEquivalent(tc, at, hostSchool))
          );
          if (filteredClasses.length === 0) return null;
          return {
            sessionId: link.sessionId,
            targetClasses: filteredClasses,
          };
        })
        .filter((x): x is { sessionId: string; targetClasses: string[] } => x !== null);

      const hasAuthoritativeTargets = Array.isArray(activeConfig.targetClasses);
      const hasAuthoritativeStudents = Array.isArray(activeConfig.registeredStudents);

      let reconciledClasses = Array.isArray(rec.classes) ? [...rec.classes] : [];
      let reconciledTargetClasses = Array.isArray(rec.targetClasses) ? [...rec.targetClasses] : [];
      let reconciledStudents = Array.isArray(rec.students) ? [...rec.students] : [];

      if (hasAuthoritativeTargets) {
        const activeTargetClasses = activeConfig.targetClasses as string[];
        const activeStudents = hasAuthoritativeStudents ? (activeConfig.registeredStudents as any[]) : [];

        const isClassActiveForSchool = (rawClassOrTag: string): boolean => {
          const candidateTag =
            rawClassOrTag.includes('-') || rawClassOrTag.includes('::')
              ? rawClassOrTag
              : `${schoolNameClean} - ${rawClassOrTag}`;
          if (
            activeTargetClasses.some((at) =>
              isApiSchoolClassTagEquivalent(candidateTag, at, hostSchool)
            )
          ) {
            return true;
          }
          if (hasAuthoritativeStudents) {
            return activeStudents.some((st) => {
              const stSchool = cleanRegStr(st?.schoolName || st?.school_name || '', 160);
              const stClass = cleanRegStr(st?.className || st?.class_name || '', 80);
              if (!stClass) return false;
              const stTag = stSchool ? `${stSchool} - ${stClass}` : stClass;
              return isApiSchoolClassTagEquivalent(candidateTag, stTag, hostSchool);
            });
          }
          return false;
        };

        reconciledClasses = reconciledClasses.filter((c) => isClassActiveForSchool(c));
        reconciledTargetClasses = reconciledTargetClasses.filter((tc) => isClassActiveForSchool(tc));

        if (hasAuthoritativeStudents) {
          const activeStudentKeySet = new Set<string>(
            activeStudents.map((st) =>
              regStudentDedupeKey(
                st?.schoolName || st?.school_name || hostSchool || '',
                st?.className || st?.class_name || '',
                st?.fullName || st?.student_name || '',
                st?.absentNumber ?? st?.absent_number ?? ''
              )
            )
          );
          reconciledStudents = reconciledStudents.filter((st) => {
            const sSchool = st?.schoolName || st?.school_name || schoolNameClean;
            const sClass = st?.className || st?.class_name || '';
            const sName = st?.fullName || st?.student_name || '';
            const sAbsent = st?.absentNumber ?? st?.absent_number ?? '';
            if (activeStudentKeySet.has(regStudentDedupeKey(sSchool, sClass, sName, sAbsent))) {
              return true;
            }
            if (!sSchool || sSchool.toLowerCase() === hostSchool.toLowerCase()) {
              if (
                activeStudentKeySet.has(regStudentDedupeKey(hostSchool || '', sClass, sName, sAbsent)) ||
                activeStudentKeySet.has(regStudentDedupeKey('', sClass, sName, sAbsent))
              ) {
                return true;
              }
            }
            return false;
          });
        } else {
          reconciledStudents = reconciledStudents.filter((st) => {
            const sSchool = st?.schoolName || st?.school_name || schoolNameClean;
            const sClass = st?.className || st?.class_name || '';
            return sClass ? isClassActiveForSchool(`${sSchool} - ${sClass}`) : false;
          });
        }

        if (
          reconciledClasses.length === 0 &&
          reconciledTargetClasses.length === 0 &&
          reconciledStudents.length === 0 &&
          matchingActiveSessions.length === 0 &&
          reconciledLinks.length === 0
        ) {
          statements.push({
            sql: `DELETE FROM turso_school_registrations WHERE exam_code = ? AND school_key = ?`,
            args: [code, schoolKey],
          });
          continue;
        }
      }

      const updatedRecord: SupplementalSchoolRecord = {
        ...rec,
        classes: reconciledClasses,
        targetClasses: reconciledTargetClasses,
        students: reconciledStudents,
        sessions: matchingActiveSessions,
        existingSessionLinks: reconciledLinks,
      };

      statements.push({
        sql: `UPDATE turso_school_registrations SET payload_json = ?, updated_at = ? WHERE exam_code = ? AND school_key = ?`,
        args: [JSON.stringify(updatedRecord), Date.now(), code, schoolKey],
      });
    }

    if (statements.length > 0) {
      await executeTursoPipeline(cfg.url, cfg.authToken, statements);
    }
    return true;
  } catch (err) {
    console.warn('reconcileTursoSchoolRegistrationsWithExamConfig error:', err);
    return false;
  }
}

async function syncUpdatedConfigIntoTursoExamBundle(
  examCode: string,
  updatedConfig: Record<string, any>,
  nextVersion: number
): Promise<boolean> {
  const cfg = getServerTursoConfig();
  if (!cfg.url || !cfg.authToken) return false;
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return false;

  try {
    await ensureTursoSchema(cfg.url, cfg.authToken);

    if (cfg.examSecret) {
      const res = await executeTursoPipeline(cfg.url, cfg.authToken, [
        {
          sql: 'SELECT status, encrypted_payload FROM turso_exams WHERE code = ? LIMIT 1',
          args: [code],
        },
      ]);
      const row = res?.[0]?.response?.result?.rows?.[0];
      if (row) {
        const status = String(decodeTursoCellValue(row[0]) || 'PUBLISHED');
        const encryptedPayload = decodeTursoCellValue(row[1]);
        if (status !== 'PUBLISHED' || typeof encryptedPayload !== 'string' || !encryptedPayload) return false;

        const examKey = deriveTursoExamKeyBase64Url(cfg.examSecret, code);
        const decrypted = decryptTursoBundlePayloadServer<Record<string, any>>(examKey, encryptedPayload);
        if (!decrypted || typeof decrypted !== 'object') return false;

        const nextConfig = sanitizeConfigForTurso(updatedConfig, status);
        nextConfig.version = nextVersion;
        const subject = String(nextConfig.subject || decrypted.config?.subject || '');
        const safeKisi = extractSafeKisiKisiItems(
          Array.isArray(decrypted.questions) ? decrypted.questions : []
        );
        const now = Date.now();

        const nextEncrypted = encryptTursoBundlePayload(cfg.examSecret, code, {
          ...decrypted,
          version: nextVersion,
          config: nextConfig,
        });

        await executeTursoPipeline(cfg.url, cfg.authToken, [
          {
            sql: 'UPDATE turso_exams SET version = ?, updated_at = ?, encrypted_payload = ? WHERE code = ?',
            args: [nextVersion, now, nextEncrypted, code],
          },
          {
            sql: `INSERT INTO turso_exam_kisi_kisi (code, status, version, subject, config_json, kisi_kisi_json, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(code) DO UPDATE SET
                    status = excluded.status,
                    version = excluded.version,
                    subject = excluded.subject,
                    config_json = excluded.config_json,
                    kisi_kisi_json = excluded.kisi_kisi_json,
                    updated_at = excluded.updated_at`,
            args: [
              code,
              status,
              nextVersion,
              subject,
              JSON.stringify(nextConfig),
              JSON.stringify(safeKisi),
              now,
            ],
          },
        ]);
        return true;
      }
    }

    const kisiRes = await executeTursoPipeline(cfg.url, cfg.authToken, [
      {
        sql: 'SELECT status FROM turso_exam_kisi_kisi WHERE code = ? LIMIT 1',
        args: [code],
      },
    ]);
    const kisiRow = kisiRes?.[0]?.response?.result?.rows?.[0];
    if (!kisiRow) return false;

    const kisiStatus = String(decodeTursoCellValue(kisiRow[0]) || 'PUBLISHED');
    if (kisiStatus !== 'PUBLISHED') return false;

    const nextConfig = sanitizeConfigForTurso(updatedConfig, kisiStatus);
    nextConfig.version = nextVersion;
    const subject = String(nextConfig.subject || '');

    await executeTursoPipeline(cfg.url, cfg.authToken, [
      {
        sql: 'UPDATE turso_exam_kisi_kisi SET version = ?, subject = ?, config_json = ?, updated_at = ? WHERE code = ?',
        args: [nextVersion, subject, JSON.stringify(nextConfig), Date.now(), code],
      },
    ]);
    return true;
  } catch (err) {
    console.warn('syncUpdatedConfigIntoTursoExamBundle failed:', err);
    return false;
  }
}

async function fetchTursoPublicKisiKisiRow(rawCode: string): Promise<{
  code: string;
  status: string;
  version: number;
  subject: string;
  config: Record<string, any>;
  items: any[];
} | null> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  const cfg = getServerTursoConfig();
  const url =
    cfg.url ||
    normalizeTursoHttpUrl(String(process.env.VITE_TURSO_DB_URL || ''));
  const authOrReadToken =
    cfg.authToken ||
    String(process.env.TURSO_READ_TOKEN || process.env.VITE_TURSO_READ_TOKEN || '').trim();

  if (!url || !authOrReadToken) return null;

  try {
    const res = await executeTursoPipeline(url, authOrReadToken, [
      {
        sql: 'SELECT code, status, version, subject, config_json, kisi_kisi_json FROM turso_exam_kisi_kisi WHERE code = ? LIMIT 1',
        args: [code],
      },
    ]);
    const row = res?.[0]?.response?.result?.rows?.[0];
    if (!row) return null;

    const status = String(decodeTursoCellValue(row[1]) || 'PUBLISHED');
    if (status === 'DRAFT') return null;

    const version = Number(decodeTursoCellValue(row[2])) || 1;
    const subject = String(decodeTursoCellValue(row[3]) || '');
    const rawConfigJson = decodeTursoCellValue(row[4]);
    const rawKisiJson = decodeTursoCellValue(row[5]);

    let config: Record<string, any> = {};
    if (typeof rawConfigJson === 'string' && rawConfigJson) {
      const parsedCfg = JSON.parse(rawConfigJson);
      if (parsedCfg && typeof parsedCfg === 'object') {
        config = parsedCfg;
      }
    }

    let items: any[] = [];
    if (typeof rawKisiJson === 'string' && rawKisiJson) {
      const parsedItems = JSON.parse(rawKisiJson);
      if (Array.isArray(parsedItems)) {
        items = parsedItems;
      }
    }

    return {
      code: String(decodeTursoCellValue(row[0]) || code),
      status,
      version,
      subject: subject || String(config.subject || ''),
      config,
      items,
    };
  } catch {
    return null;
  }
}

async function fetchDecryptedExamBundleFromTursoServer(rawCode: string): Promise<{
  code: string;
  status: string;
  version: number;
  config: Record<string, any>;
  questions: any[];
} | null> {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  const cfg = getServerTursoConfig();
  const url =
    cfg.url ||
    normalizeTursoHttpUrl(String(process.env.VITE_TURSO_DB_URL || ''));
  const authOrReadToken =
    cfg.authToken ||
    String(process.env.TURSO_READ_TOKEN || process.env.VITE_TURSO_READ_TOKEN || '').trim();
  const examSecret = cfg.examSecret;

  if (!url || !authOrReadToken || !examSecret) return null;

  try {
    const res = await executeTursoPipeline(url, authOrReadToken, [
      {
        sql: 'SELECT code, status, version, encrypted_payload FROM turso_exams WHERE code = ? LIMIT 1',
        args: [code],
      },
    ]);
    const row = res?.[0]?.response?.result?.rows?.[0];
    if (!row) return null;

    const status = String(decodeTursoCellValue(row[1]) || 'PUBLISHED');
    if (status === 'DRAFT' || status === 'closed') {
      return null;
    }

    const encryptedPayload = decodeTursoCellValue(row[3]);
    if (typeof encryptedPayload !== 'string' || !encryptedPayload) {
      return null;
    }

    const examKey = deriveTursoExamKeyBase64Url(examSecret, code);
    const decrypted = decryptTursoBundlePayloadServer<Record<string, any>>(examKey, encryptedPayload);
    if (!decrypted || typeof decrypted !== 'object') {
      return null;
    }

    const rowVersion = Number(decodeTursoCellValue(row[2])) || Number(decrypted.version) || 1;
    return {
      code: String(decodeTursoCellValue(row[0]) || code),
      status,
      version: rowVersion,
      config: decrypted.config && typeof decrypted.config === 'object' ? decrypted.config : {},
      questions: Array.isArray(decrypted.questions) ? decrypted.questions : [],
    };
  } catch (err) {
    console.warn('fetchDecryptedExamBundleFromTursoServer failed:', err);
    return null;
  }
}

async function fetchRegisteredStudentsForExamServer(examCode: string, dbClient: any) {
  if (!dbClient) return [];
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return [];
  try {
    const PAGE_SIZE = 1000;
    const allRows: any[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await dbClient
        .from('registered_students')
        .select('school_name, class_name, student_name, absent_number')
        .eq('exam_code', code)
        .range(from, from + PAGE_SIZE - 1);
      if (error || !Array.isArray(data) || data.length === 0) break;
      allRows.push(...data);
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }
    return allRows;
  } catch {
    return [];
  }
}

async function insertDeduplicatedRegisteredStudents(
  dbClient: any,
  examCode: string,
  schoolName: string,
  classes: string[],
  students: any[]
): Promise<boolean> {
  if (!dbClient) return false;
  try {
    const PAGE_SIZE = 1000;
    const existingKeys = new Set<string>();
    let from = 0;
    while (true) {
      const { data: existingRows, error: fetchErr } = await dbClient
        .from('registered_students')
        .select('school_name, class_name, student_name, absent_number')
        .eq('exam_code', examCode)
        .range(from, from + PAGE_SIZE - 1);

      if (fetchErr) return false;
      if (!Array.isArray(existingRows) || existingRows.length === 0) break;

      for (const r of existingRows) {
        existingKeys.add(regStudentDedupeKey(r.school_name, r.class_name, r.student_name, r.absent_number));
      }

      if (existingRows.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    const candidates =
      students.length > 0
        ? students.map((s) => ({
            exam_code: examCode,
            school_name: s.schoolName || schoolName,
            class_name: s.className,
            student_name: s.fullName,
            absent_number: s.absentNumber || null,
            is_active: false,
          }))
        : classes.length > 0
          ? classes.map((c) => ({
              exam_code: examCode,
              school_name: schoolName,
              class_name: c,
              student_name: null,
              absent_number: null,
              is_active: false,
            }))
          : [{ exam_code: examCode, school_name: schoolName, class_name: null, student_name: null, absent_number: null, is_active: false }];

    const toInsert = candidates.filter(
      (row) => !existingKeys.has(regStudentDedupeKey(row.school_name, row.class_name, row.student_name, row.absent_number))
    );
    if (toInsert.length === 0) return true;

    for (let i = 0; i < toInsert.length; i += 200) {
      const { error } = await dbClient.from('registered_students').insert(toInsert.slice(i, i + 200));
      if (error) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchAuthoritativeExamRow(code: string, bearerToken?: string) {
  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  let metadataOnly = false;
  let dbForAuth = primaryDb;

  if (isServiceRole) {
    const res = await primaryDb
      .from('exams')
      .select('code, author_id, school, config, questions, status')
      .eq('code', code)
      .maybeSingle();
    if (!res.error && res.data) {
      return { data: res.data, error: null, primaryDb, metadataOnly: false };
    }
  }

  const userDb = getUserScopedSupabase(bearerToken);
  if (userDb) {
    dbForAuth = userDb;
    const userRes = await userDb
      .from('exams')
      .select('code, author_id, school, config, questions, status')
      .eq('code', code)
      .maybeSingle();
    if (!userRes.error && userRes.data) {
      return { data: userRes.data, error: null, primaryDb: userDb, metadataOnly: false };
    }
  }

  const anonFull = await fallbackDb
    .from('exams')
    .select('code, author_id, school, config, questions, status')
    .eq('code', code)
    .maybeSingle();
  if (!anonFull.error && anonFull.data) {
    return { data: anonFull.data, error: null, primaryDb: dbForAuth, metadataOnly: false };
  }

  const metaRes = await (userDb || fallbackDb)
    .from('exams')
    .select('code, author_id, school, config, status')
    .eq('code', code)
    .maybeSingle();
  if (!metaRes.error && metaRes.data) {
    metadataOnly = true;
    return {
      data: { ...metaRes.data, questions: null as any },
      error: null,
      primaryDb: dbForAuth,
      metadataOnly,
    };
  }

  return { data: null, error: metaRes.error || anonFull.error, primaryDb: dbForAuth, metadataOnly: false };
}

async function verifyTeacherWriteAccess(params: {
  code: string;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<
  | { ok: true; examRow: Record<string, any>; metadataOnly: boolean }
  | { ok: false; status: number; error: string }
> {
  const proctorToken = String(params.proctorToken || '').trim();
  const { data: examRow, error, primaryDb, metadataOnly } = await fetchAuthoritativeExamRow(
    params.code,
    params.bearerToken
  );

  if (proctorToken) {
    const collaborators = Array.isArray((examRow?.config as any)?.collaborators)
      ? (examRow!.config as any).collaborators
      : [];
    const isEditorCollab = collaborators.some(
      (c: any) =>
        Boolean(c?.token) &&
        String(c.token).trim() === proctorToken &&
        c?.role === 'editor'
    );
    if (isEditorCollab && examRow) {
      return { ok: true, examRow, metadataOnly };
    }

    if (!examRow || error || metadataOnly) {
      const { fallbackDb } = getServerSupabase();
      const { data: rpcData, error: rpcErr } = await fallbackDb.rpc(
        'get_exam_by_collaborator_token',
        {
          p_exam_code: String(params.code || '').trim().toUpperCase(),
          p_token: proctorToken,
        }
      );
      const rpcRow = rpcData as {
        role?: string;
        code?: string;
        author_id?: string;
        school?: string;
        status?: string;
        config?: Record<string, any>;
        questions?: any[];
      } | null;
      if (!rpcErr && rpcRow && rpcRow.role === 'editor') {
        const hasQuestions = Array.isArray(rpcRow.questions);
        return {
          ok: true,
          examRow: {
            code: rpcRow.code || String(params.code || '').trim().toUpperCase(),
            author_id: rpcRow.author_id,
            school: rpcRow.school || '',
            status: rpcRow.status || 'PUBLISHED',
            config: rpcRow.config || {},
            questions: hasQuestions ? rpcRow.questions : null,
          },
          metadataOnly: !hasQuestions,
        };
      }
    }
  }

  if (error || !examRow) {
    return { ok: false, status: 404, error: 'EXAM_NOT_FOUND' };
  }

  const bearer = String(params.bearerToken || '').trim();
  if (!bearer) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED_TEACHER_TOKEN_REQUIRED' };
  }

  try {
    const { data: userData, error: userErr } = await primaryDb.auth.getUser(bearer);
    if (userErr || !userData?.user?.id) {
      return { ok: false, status: 401, error: 'INVALID_TEACHER_SESSION' };
    }

    const userId = userData.user.id;
    if (examRow.author_id && examRow.author_id === userId) {
      return { ok: true, examRow, metadataOnly };
    }

    const { data: profile } = await primaryDb
      .from('profiles')
      .select('role, school')
      .eq('id', userId)
      .maybeSingle();

    if (profile?.role === 'super_admin') {
      return { ok: true, examRow, metadataOnly };
    }

    if (
      profile?.role === 'admin_sekolah' &&
      profile?.school &&
      examRow.school &&
      String(profile.school).trim().toLowerCase() === String(examRow.school).trim().toLowerCase()
    ) {
      return { ok: true, examRow, metadataOnly };
    }

    return { ok: false, status: 403, error: 'FORBIDDEN_NOT_EXAM_OWNER' };
  } catch {
    return { ok: false, status: 401, error: 'AUTH_VERIFICATION_FAILED' };
  }
}

async function handleExamMetaRequest(params: {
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
    const failed = meta as { status?: number };
    return {
      status: Number(failed.status) || 500,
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

async function handleExamKisiKisiRequest(params: {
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
    const failed = kisi as { status?: number };
    return {
      status: Number(failed.status) || 500,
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

async function handleRegisterSchoolRequest(params: {
  code: string;
  bearerToken?: string;
  body?: any;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!code) {
    return { status: 400, headers, body: { success: false, error: 'EXAM_CODE_REQUIRED' } };
  }

  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  const userDb = getUserScopedSupabase(params.bearerToken);
  const readerDb = isServiceRole ? primaryDb : userDb || fallbackDb;

  const { data: examRow, error: fetchError } = await readerDb
    .from('exams')
    .select('code, author_id, school, config, status')
    .eq('code', code)
    .maybeSingle();

  if (fetchError) {
    return { status: 503, headers, body: { success: false, error: 'EXAM_LOOKUP_FAILED' } };
  }

  if (!examRow) {
    return { status: 404, headers, body: { success: false, error: 'EXAM_NOT_FOUND' } };
  }

  if (
    examRow.status === 'DRAFT' ||
    examRow.status === 'closed' ||
    Boolean((examRow.config as Record<string, any> | null)?.isFinished)
  ) {
    return {
      status: 403,
      headers,
      body: {
        success: false,
        error: 'Ujian sedang dalam status draf atau sudah ditutup sehingga tidak menerima pendaftaran sekolah baru.',
      },
    };
  }

  const [existingTursoRegs, existingStudentRows] = await Promise.all([
    fetchTursoSchoolRegistrations(code),
    fetchRegisteredStudentsForExamServer(code, readerDb),
  ]);

  const effectiveBaseConfig = mergeSupplementalSchoolDataIntoConfig(
    examRow.config as Record<string, any>,
    existingTursoRegs,
    existingStudentRows
  );

  const validation = validateAndNormalizeSchoolRegistration(params.body || {}, effectiveBaseConfig);
  if (!validation.ok) {
    const errText = (validation as { ok: false; error: string }).error;
    return { status: 400, headers, body: { success: false, error: errText } };
  }

  const merged = mergeSchoolRegistrationIntoConfig(effectiveBaseConfig, validation.data);
  let persistedConfig = merged.updatedConfig;
  let persistedVersion = merged.nextVersion;
  let persistedToExamConfig = false;

  const rpcClient = isServiceRole ? primaryDb : userDb || primaryDb;
  const { data: rpcData, error: rpcError } = await rpcClient.rpc('register_school_for_exam', {
    p_exam_code: code,
    p_school_name: validation.data.schoolName,
    p_classes: validation.data.classes,
    p_students: validation.data.students,
    p_assignments: validation.data.assignments,
  });
  if (!rpcError && rpcData && (rpcData as any).success) {
    persistedToExamConfig = true;
    if ((rpcData as any).config) {
      persistedConfig = (rpcData as any).config as Record<string, any>;
      persistedVersion = typeof persistedConfig.version === 'number' ? persistedConfig.version : persistedVersion;
    }
  }

  if (!persistedToExamConfig && isServiceRole) {
    const { data: updatedRows, error: updateErr } = await primaryDb
      .from('exams')
      .update({ config: persistedConfig })
      .eq('code', code)
      .select('code, config');
    if (!updateErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
      persistedToExamConfig = true;
      if (updatedRows[0]?.config) persistedConfig = updatedRows[0].config as Record<string, any>;
    }
  }

  if (!persistedToExamConfig && userDb) {
    const { data: updatedRows, error: updateErr } = await userDb
      .from('exams')
      .update({ config: persistedConfig })
      .eq('code', code)
      .select('code, config');
    if (!updateErr && Array.isArray(updatedRows) && updatedRows.length > 0) {
      persistedToExamConfig = true;
      if (updatedRows[0]?.config) persistedConfig = updatedRows[0].config as Record<string, any>;
    }
  }

  const persistedToRegisteredStudents = await insertDeduplicatedRegisteredStudents(
    isServiceRole ? primaryDb : userDb || fallbackDb,
    code,
    validation.data.schoolName,
    validation.data.classes,
    validation.data.students
  );

  const persistedToTurso = await upsertTursoSchoolRegistration(code, {
    schoolName: validation.data.schoolName,
    classes: validation.data.classes,
    targetClasses: merged.newClassesWithSchool,
    students: validation.data.students,
    sessions: merged.createdSessions,
    existingSessionLinks: merged.existingSessionLinks,
  });

  await syncUpdatedConfigIntoTursoExamBundle(code, persistedConfig, persistedVersion);
  invalidateExamCache(code);
  await getExamMetaBundle(code, false, { fresh: true }).catch(() => null);

  if (!persistedToExamConfig && !persistedToTurso) {
    return {
      status: 403,
      headers,
      body: {
        success: false,
        error: 'Pendaftaran sekolah tidak dapat disimpan ke server database. Pastikan aturan RPC database atau kredensial server telah terpasang.',
      },
    };
  }

  return {
    status: 200,
    headers,
    body: {
      success: true,
      code,
      config: persistedConfig,
      version: persistedVersion,
      persistedToExamConfig,
      persistedToTurso,
      persistedToRegisteredStudents,
    },
  };
}

function getGateTzOffsetHours(rawTz?: unknown): number {
  const upper = String(rawTz || 'WIB').trim().toUpperCase();
  if (upper === 'WIT') return 9;
  if (upper === 'WITA') return 8;
  return 7;
}

function normalizeGateDateStr(rawDate?: unknown, tz?: unknown): string {
  const trimmed = String(rawDate || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('T')) {
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
      const ms = Date.parse(trimmed);
      if (Number.isFinite(ms)) {
        const shifted = new Date(ms + getGateTzOffsetHours(tz) * 3600_000);
        const y = shifted.getUTCFullYear();
        const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
        const d = String(shifted.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    const part = trimmed.split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(part)) return part;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const shifted = new Date(parsed.getTime() + getGateTzOffsetHours(tz) * 3600_000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

function parseGateTimeParts(rawTime?: unknown): {
  hh: string;
  mm: string;
  minutes: number;
  isEndOfDay: boolean;
} {
  const trimmed = String(rawTime || '00:00').trim();
  const [hStr, mStr] = trimmed.split(':');
  const rawH = parseInt(hStr || '0', 10);
  const rawM = parseInt(mStr || '0', 10);
  if (rawH === 24 && (!Number.isFinite(rawM) || rawM === 0)) {
    return { hh: '00', mm: '00', minutes: 24 * 60, isEndOfDay: true };
  }
  const h = Math.max(0, Math.min(23, Number.isFinite(rawH) ? rawH : 0));
  const m = Math.max(0, Math.min(59, Number.isFinite(rawM) ? rawM : 0));
  return {
    hh: String(h).padStart(2, '0'),
    mm: String(m).padStart(2, '0'),
    minutes: h * 60 + m,
    isEndOfDay: false,
  };
}

function toGateUtcTimestampMs(dateStr: string, timeStr: unknown, tz: unknown): number | null {
  const cleanDate = normalizeGateDateStr(dateStr, tz);
  if (!cleanDate) return null;
  const { hh, mm, isEndOfDay } = parseGateTimeParts(timeStr);
  const offsetHours = getGateTzOffsetHours(tz);
  const offsetStr = `+${String(offsetHours).padStart(2, '0')}:00`;
  const ms = Date.parse(`${cleanDate}T${hh}:${mm}:00${offsetStr}`);
  if (!Number.isFinite(ms)) return null;
  return isEndOfDay ? ms + 24 * 60 * 60 * 1000 : ms;
}

function evaluateExamContentScheduleGate(
  config: Record<string, any> | null | undefined,
  status?: string,
  nowMs: number = Date.now()
): { allowed: boolean; reason?: 'EXAM_NOT_STARTED_YET'; startsAt?: number } {
  const cfg = config && typeof config === 'object' ? config : {};
  if (String(cfg.examMode || '').trim().toUpperCase() === 'PR') return { allowed: true };
  if (String(status || '').trim() === 'closed' || Boolean(cfg.isFinished)) return { allowed: true };

  const tz = cfg.timezone || 'WIB';
  const rawStartDate = normalizeGateDateStr(cfg.startDate || cfg.date, tz);
  const globalStartMs = rawStartDate ? toGateUtcTimestampMs(rawStartDate, cfg.startTime || '00:00', tz) : null;
  if (globalStartMs !== null && nowMs < globalStartMs) {
    return { allowed: false, reason: 'EXAM_NOT_STARTED_YET', startsAt: globalStartMs };
  }

  if (cfg.enableDailyWindow && Array.isArray(cfg.dailySessions) && cfg.dailySessions.length > 0) {
    const specificStarts: number[] = [];
    let hasAllDaysSession = false;
    let earliestAllDaysMinutes = Infinity;

    for (const session of cfg.dailySessions) {
      if (!session || typeof session !== 'object') continue;
      if (session.dateMode === 'SPECIFIC_DATE' && session.date) {
        const ms = toGateUtcTimestampMs(String(session.date), session.startTime || '00:00', tz);
        if (ms !== null) specificStarts.push(ms);
      } else {
        hasAllDaysSession = true;
        const { minutes } = parseGateTimeParts(session.startTime || '00:00');
        if (minutes < earliestAllDaysMinutes) earliestAllDaysMinutes = minutes;
      }
    }

    if (!hasAllDaysSession && specificStarts.length > 0) {
      const earliestSpecificStart = Math.min(...specificStarts);
      if (nowMs < earliestSpecificStart) {
        return { allowed: false, reason: 'EXAM_NOT_STARTED_YET', startsAt: earliestSpecificStart };
      }
    } else if (hasAllDaysSession && rawStartDate && earliestAllDaysMinutes < Infinity) {
      const hh = String(Math.floor(earliestAllDaysMinutes / 60)).padStart(2, '0');
      const mm = String(earliestAllDaysMinutes % 60).padStart(2, '0');
      const dayOneFirstStartMs = toGateUtcTimestampMs(rawStartDate, `${hh}:${mm}`, tz);
      if (dayOneFirstStartMs !== null && nowMs < dayOneFirstStartMs) {
        return { allowed: false, reason: 'EXAM_NOT_STARTED_YET', startsAt: dayOneFirstStartMs };
      }
    }
  }

  return { allowed: true };
}

async function verifyTeacherOrProctorBypass(params: {
  code: string;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<boolean> {
  const proctorToken = String(params.proctorToken || '').trim();
  const bearer = String(params.bearerToken || '').trim();
  if (!proctorToken && !bearer) return false;

  const { data: examRow } = await fetchAuthoritativeExamRow(params.code, bearer);
  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();

  if (proctorToken) {
    if (examRow) {
      const collaborators = Array.isArray((examRow.config as any)?.collaborators)
        ? (examRow.config as any).collaborators
        : [];
      const hasCollab = collaborators.some(
        (c: any) =>
          Boolean(c?.token) &&
          String(c.token).trim() === proctorToken &&
          (c?.role === 'editor' || c?.role === 'viewer')
      );
      if (hasCollab) return true;
    } else {
      const { data: rpcData, error: rpcErr } = await fallbackDb.rpc(
        'get_exam_by_collaborator_token',
        {
          p_exam_code: String(params.code || '').trim().toUpperCase(),
          p_token: proctorToken,
        }
      );
      const role = (rpcData as { role?: string } | null)?.role;
      if (!rpcErr && (role === 'editor' || role === 'viewer')) {
        return true;
      }
    }
  }

  if (!examRow || !bearer) return false;

  try {
    const authDb = isServiceRole ? primaryDb : getUserScopedSupabase(bearer) || primaryDb;
    const { data: userData, error: userErr } = await primaryDb.auth.getUser(bearer);
    if (userErr || !userData?.user?.id) return false;
    const userId = userData.user.id;
    if (examRow.author_id && examRow.author_id === userId) return true;

    const { data: profile } = await authDb
      .from('profiles')
      .select('role, school')
      .eq('id', userId)
      .maybeSingle();

    if (profile?.role === 'super_admin') return true;
    if (
      profile?.role === 'admin_sekolah' &&
      profile?.school &&
      examRow.school &&
      String(profile.school).trim().toLowerCase() === String(examRow.school).trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function handleExamTestRequest(params: {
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

  const hasStaffAuth = await verifyTeacherOrProctorBypass({
    code,
    bearerToken: params.bearerToken,
    proctorToken: params.proctorToken,
  });

  const effectivePreview = Boolean(params.isPreview && hasStaffAuth);
  const bundle = await getStudentQuestionBundle(code, params.versionNum, effectivePreview, {
    fresh: params.fresh,
  });

  if (!bundle.success) {
    const failed = bundle as { status?: number };
    return {
      status: Number(failed.status) || 500,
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

async function handleExamSolutionsRequest(params: {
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

async function handleExamWarmRequest(params: {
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
    const failed = bundle as { status?: number };
    return {
      status: Number(failed.status) || 500,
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

async function reconcileRegisteredStudentsOnServerApi(
  examCode: string,
  authorSchool: string,
  rawConfig: Record<string, any>
): Promise<void> {
  if (!Array.isArray(rawConfig.registeredStudents)) return;
  try {
    const { primaryDb, isServiceRole } = getServerSupabase();
    if (!isServiceRole || !primaryDb) return;

    const authStudents = rawConfig.registeredStudents as Array<Record<string, any>>;
    const makeKey = (sSchool: unknown, sClass: unknown, sName: unknown, sAbsent: unknown) =>
      [
        String(sSchool ?? '').trim().replace(/\s+/g, ' ').toLowerCase(),
        String(sClass ?? '').trim().replace(/\s+/g, ' ').toLowerCase(),
        String(sName ?? '').trim().replace(/\s+/g, ' ').toLowerCase(),
        String(sAbsent ?? '').trim().replace(/^0+/, '').toLowerCase(),
      ].join('|');

    const PAGE_SIZE = 1000;
    const currentRows: Array<Record<string, any>> = [];
    let from = 0;
    while (true) {
      const { data: pageRows, error: fetchErr } = await primaryDb
        .from('registered_students')
        .select('exam_code, school_name, class_name, student_name, absent_number, is_active')
        .eq('exam_code', examCode)
        .range(from, from + PAGE_SIZE - 1);

      if (fetchErr) {
        console.warn('Fetch existing registered_students failed in reconcile:', fetchErr.message || fetchErr);
        return;
      }
      if (!Array.isArray(pageRows) || pageRows.length === 0) break;
      currentRows.push(...pageRows);
      if (pageRows.length < PAGE_SIZE) break;
      from += pageRows.length;
    }

    const existingActiveMap = new Map<string, boolean>();
    const existingKeys = new Set<string>();
    const backupRecords: Array<Record<string, any>> = [];
    for (const r of currentRows) {
      const key = makeKey(r.school_name, r.class_name, r.student_name, r.absent_number);
      existingKeys.add(key);
      if (r.is_active === true) {
        existingActiveMap.set(key, true);
      }
      backupRecords.push({
        exam_code: r.exam_code || examCode,
        school_name: r.school_name ?? '',
        class_name: r.class_name ?? '',
        student_name: r.student_name ?? '',
        absent_number: r.absent_number ?? null,
        is_active: Boolean(r.is_active),
      });
    }

    const expectedMap = new Map<string, Record<string, any>>();
    for (const s of authStudents) {
      const rec = {
        exam_code: examCode,
        school_name: String(s?.school_name || s?.schoolName || authorSchool || '').trim(),
        class_name: String(s?.class_name || s?.className || '').trim(),
        student_name: String(s?.student_name || s?.fullName || '').trim(),
        absent_number: s?.absent_number || s?.absentNumber || null,
        is_active: false,
      };
      const key = makeKey(rec.school_name, rec.class_name, rec.student_name, rec.absent_number);
      rec.is_active = existingActiveMap.get(key) === true;
      if (!expectedMap.has(key)) {
        expectedMap.set(key, rec);
      }
    }

    const expectedRecords = Array.from(expectedMap.values());
    const expectedKeys = new Set(expectedMap.keys());

    const hasMismatch =
      expectedKeys.size !== existingKeys.size ||
      Array.from(existingKeys).some((k) => !expectedKeys.has(k)) ||
      Array.from(expectedKeys).some((k) => !existingKeys.has(k));

    if (!hasMismatch) return;

    const { error: delErr } = await primaryDb
      .from('registered_students')
      .delete()
      .eq('exam_code', examCode);
    if (delErr) {
      console.warn('Delete existing registered_students failed in reconcile:', delErr.message || delErr);
      return;
    }

    const BATCH = 200;
    let insertError: any = null;
    for (let i = 0; i < expectedRecords.length; i += BATCH) {
      const { error: insErr } = await primaryDb
        .from('registered_students')
        .insert(expectedRecords.slice(i, i + BATCH));
      if (insErr) {
        insertError = insErr;
        break;
      }
    }

    if (insertError) {
      console.warn('Batch insert failed during reconcileRegisteredStudentsOnServerApi, attempting rollback:', insertError.message || insertError);
      await primaryDb.from('registered_students').delete().eq('exam_code', examCode);
      for (let i = 0; i < backupRecords.length; i += BATCH) {
        const { error: rbErr } = await primaryDb
          .from('registered_students')
          .insert(backupRecords.slice(i, i + BATCH));
        if (rbErr) {
          console.error('Rollback insert failed during reconcileRegisteredStudentsOnServerApi:', rbErr.message || rbErr);
          break;
        }
      }
    }
  } catch (err: any) {
    console.warn('Non-fatal error in reconcileRegisteredStudentsOnServerApi:', err?.message || err);
  }
}

async function handleExamTursoSyncRequest(params: {
  code: string;
  bearerToken?: string;
  proctorToken?: string;
  fallbackBundle?: { config?: any; questions?: any[]; status?: string; version?: number };
  syncStudents?: boolean;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!code) {
    return { status: 400, headers, body: { success: false, error: 'EXAM_CODE_REQUIRED' } };
  }

  const auth = await verifyTeacherWriteAccess({
    code,
    bearerToken: params.bearerToken,
    proctorToken: params.proctorToken,
  });

  if (auth.ok === false) {
    const denied = auth as { status: number; error: string };
    return { status: denied.status, headers, body: { success: false, error: denied.error } };
  }

  const examRow = auth.examRow;
  const rawConfig = (examRow.config || {}) as Record<string, any>;
  const version = typeof rawConfig.version === 'number' ? rawConfig.version : 1;
  const isClosed = examRow.status === 'closed' || Boolean(rawConfig.isFinished);
  const isDraft = examRow.status === 'DRAFT';

  const authoritativeQuestions = Array.isArray(examRow.questions)
    ? examRow.questions
    : auth.metadataOnly && Array.isArray(params.fallbackBundle?.questions)
      ? params.fallbackBundle.questions
      : null;

  if (!isDraft && !isClosed && !authoritativeQuestions) {
    return {
      status: 503,
      headers,
      body: {
        success: false,
        tursoSynced: false,
        error: 'EXAM_QUESTIONS_UNREADABLE_CHECK_SERVICE_ROLE_KEY',
      },
    };
  }

  const resolvedQuestions = authoritativeQuestions || [];

  if (!isDraft) {
    storeWarmBundleInMemory(code, {
      code,
      authorId: examRow.author_id,
      authorName: rawConfig.authorName || 'Pengajar',
      authorSchool: examRow.school || '',
      status: isClosed ? 'closed' : examRow.status || 'PUBLISHED',
      version,
      config: rawConfig,
      questions: resolvedQuestions,
    });
  }

  if (params.syncStudents) {
    await reconcileRegisteredStudentsOnServerApi(code, examRow.school || '', rawConfig);
  }

  const tursoCfg = getServerTursoConfig();
  const reconcileConfig = isDraft || isClosed ? { ...rawConfig, dailySessions: [] } : rawConfig;

  if (!tursoCfg.isSyncConfigured) {
    if (tursoCfg.isDbWritable) {
      await reconcileTursoSchoolRegistrationsWithExamConfig(code, reconcileConfig).catch(() => false);
    }
    invalidateExamCache(code);
    return {
      status: 200,
      headers,
      body: {
        success: true,
        tursoSynced: false,
        reason: 'TURSO_NOT_CONFIGURED',
        version,
      },
    };
  }

  try {
    await ensureTursoSchema(tursoCfg.url, tursoCfg.authToken);
    const nowMs = Date.now();

    if (isDraft) {
      await executeTursoPipeline(tursoCfg.url, tursoCfg.authToken, [
        { sql: 'DELETE FROM turso_exams WHERE code = ?', args: [code] },
        { sql: 'DELETE FROM turso_exam_kisi_kisi WHERE code = ?', args: [code] },
      ]);
      await reconcileTursoSchoolRegistrationsWithExamConfig(code, { ...rawConfig, dailySessions: [] }).catch(() => false);
      invalidateExamCache(code);
      return {
        status: 200,
        headers,
        body: { success: true, tursoSynced: true, action: 'deleted_draft', version },
      };
    }

    const safePublicConfig = sanitizeConfigForTurso(rawConfig, isClosed ? 'closed' : 'PUBLISHED');
    safePublicConfig.version = version;
    const safeKisiItems = extractSafeKisiKisiItems(resolvedQuestions);
    const subjectStr = String(safePublicConfig.subject || '');

    if (isClosed) {
      await executeTursoPipeline(tursoCfg.url, tursoCfg.authToken, [
        {
          sql: `INSERT INTO turso_exams (code, status, version, updated_at, encrypted_payload)
                VALUES (?, 'closed', ?, ?, NULL)
                ON CONFLICT(code) DO UPDATE SET
                  status = 'closed',
                  version = excluded.version,
                  updated_at = excluded.updated_at,
                  encrypted_payload = NULL`,
          args: [code, version, nowMs],
        },
        {
          sql: `INSERT INTO turso_exam_kisi_kisi (code, status, version, subject, config_json, kisi_kisi_json, updated_at)
                VALUES (?, 'closed', ?, ?, ?, ?, ?)
                ON CONFLICT(code) DO UPDATE SET
                  status = 'closed',
                  version = excluded.version,
                  subject = excluded.subject,
                  config_json = excluded.config_json,
                  kisi_kisi_json = excluded.kisi_kisi_json,
                  updated_at = excluded.updated_at`,
          args: [
            code,
            version,
            subjectStr,
            JSON.stringify(safePublicConfig),
            JSON.stringify(safeKisiItems),
            nowMs,
          ],
        },
      ]);
      await reconcileTursoSchoolRegistrationsWithExamConfig(code, { ...rawConfig, dailySessions: [] }).catch(() => false);
      invalidateExamCache(code);
      return {
        status: 200,
        headers,
        body: { success: true, tursoSynced: true, action: 'closed_wiped', version },
      };
    }

    const safeBundle = buildTursoSafeBundle({
      code,
      authorId: examRow.author_id,
      authorName: rawConfig.authorName || 'Pengajar',
      authorSchool: examRow.school || '',
      status: 'PUBLISHED',
      version,
      config: rawConfig,
      questions: resolvedQuestions,
    });

    const encryptedPayload = encryptTursoBundlePayload(tursoCfg.examSecret, code, safeBundle);

    await executeTursoPipeline(tursoCfg.url, tursoCfg.authToken, [
      {
        sql: `INSERT INTO turso_exams (code, status, version, updated_at, encrypted_payload)
              VALUES (?, 'PUBLISHED', ?, ?, ?)
              ON CONFLICT(code) DO UPDATE SET
                status = excluded.status,
                version = excluded.version,
                updated_at = excluded.updated_at,
                encrypted_payload = excluded.encrypted_payload`,
        args: [code, version, nowMs, encryptedPayload],
      },
      {
        sql: `INSERT INTO turso_exam_kisi_kisi (code, status, version, subject, config_json, kisi_kisi_json, updated_at)
              VALUES (?, 'PUBLISHED', ?, ?, ?, ?, ?)
              ON CONFLICT(code) DO UPDATE SET
                status = excluded.status,
                version = excluded.version,
                subject = excluded.subject,
                config_json = excluded.config_json,
                kisi_kisi_json = excluded.kisi_kisi_json,
                updated_at = excluded.updated_at`,
        args: [
          code,
          version,
          subjectStr,
          JSON.stringify(safePublicConfig),
          JSON.stringify(safeKisiItems),
          nowMs,
        ],
      },
    ]);

    await reconcileTursoSchoolRegistrationsWithExamConfig(code, rawConfig).catch(() => false);
    invalidateExamCache(code);

    return {
      status: 200,
      headers,
      body: {
        success: true,
        tursoSynced: true,
        action: 'upserted_encrypted',
        version,
        questionCount: safeBundle.questions.length,
        kisiKisiCount: safeKisiItems.length,
      },
    };
  } catch (err: any) {
    console.error('Turso sync error:', err?.message || err);
    return {
      status: 500,
      headers,
      body: {
        success: false,
        tursoSynced: false,
        error: err?.message || 'TURSO_SYNC_FAILED',
      },
    };
  }
}

async function handleExamTursoDeleteRequest(params: {
  code: string;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!code) {
    return { status: 400, headers, body: { success: false, error: 'EXAM_CODE_REQUIRED' } };
  }

  const auth = await verifyTeacherWriteAccess({
    code,
    bearerToken: params.bearerToken,
    proctorToken: params.proctorToken,
  });

  if (auth.ok === false) {
    const denied = auth as { status: number; error: string };
    return { status: denied.status, headers, body: { success: false, error: denied.error } };
  }

  const tursoCfg = getServerTursoConfig();
  if (!tursoCfg.url || !tursoCfg.authToken) {
    invalidateExamCache(code);
    return {
      status: 200,
      headers,
      body: { success: true, tursoDeleted: false, reason: 'TURSO_NOT_CONFIGURED' },
    };
  }

  try {
    await ensureTursoSchema(tursoCfg.url, tursoCfg.authToken);
    await executeTursoPipeline(tursoCfg.url, tursoCfg.authToken, [
      { sql: 'DELETE FROM turso_exams WHERE code = ?', args: [code] },
      { sql: 'DELETE FROM turso_exam_kisi_kisi WHERE code = ?', args: [code] },
    ]);
    invalidateExamCache(code);
    return {
      status: 200,
      headers,
      body: { success: true, tursoDeleted: true },
    };
  } catch (err: any) {
    console.error('Turso delete error:', err?.message || err);
    return {
      status: 500,
      headers,
      body: { success: false, tursoDeleted: false, error: err?.message || 'TURSO_DELETE_FAILED' },
    };
  }
}

async function handleExamDeleteRequest(params: {
  code: string;
  bearerToken?: string;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!code) {
    return { status: 400, headers, body: { success: false, error: 'EXAM_CODE_REQUIRED' } };
  }

  const bearer = String(params.bearerToken || '').trim();
  if (!bearer) {
    return { status: 401, headers, body: { success: false, error: 'UNAUTHORIZED_TEACHER_TOKEN_REQUIRED' } };
  }

  const { primaryDb, isServiceRole } = getServerSupabase();
  let userId = '';
  try {
    const { data: userData, error: userErr } = await primaryDb.auth.getUser(bearer);
    if (userErr || !userData?.user?.id) {
      return { status: 401, headers, body: { success: false, error: 'INVALID_TEACHER_SESSION' } };
    }
    userId = userData.user.id;
  } catch {
    return { status: 401, headers, body: { success: false, error: 'AUTH_VERIFICATION_FAILED' } };
  }

  const authDb = isServiceRole ? primaryDb : getUserScopedSupabase(bearer) || primaryDb;
  const { data: examRow, error: examFetchError } = await fetchAuthoritativeExamRow(code, bearer);

  let isSuperAdmin = false;
  const checkIsSuperAdmin = async () => {
    const { data: profile } = await authDb
      .from('profiles')
      .select('role, school')
      .eq('id', userId)
      .maybeSingle();
    if (profile?.role === 'super_admin') {
      isSuperAdmin = true;
    }
    return profile;
  };

  if (examRow) {
    let isAuthorized = Boolean(examRow.author_id && examRow.author_id === userId);
    if (!isAuthorized) {
      const profile = await checkIsSuperAdmin();
      if (isSuperAdmin) {
        isAuthorized = true;
      } else if (
        profile?.role === 'admin_sekolah' &&
        profile?.school &&
        examRow.school &&
        String(profile.school).trim().toLowerCase() === String(examRow.school).trim().toLowerCase()
      ) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      return { status: 403, headers, body: { success: false, error: 'FORBIDDEN_NOT_EXAM_OWNER' } };
    }
  } else {
    await checkIsSuperAdmin();
    if (!isSuperAdmin) {
      if (examFetchError) {
        return {
          status: 503,
          headers,
          body: { success: false, sqlDeleted: false, tursoDeleted: false, error: 'EXAM_LOOKUP_FAILED' },
        };
      }
      return {
        status: 404,
        headers,
        body: {
          success: false,
          sqlDeleted: false,
          tursoDeleted: false,
          error: isServiceRole ? 'EXAM_NOT_FOUND' : 'EXAM_NOT_FOUND_OR_FORBIDDEN',
        },
      };
    }
  }

  let tursoDeleted = false;
  const tursoCfg = getServerTursoConfig();
  if (tursoCfg.url && tursoCfg.authToken) {
    try {
      await ensureTursoSchema(tursoCfg.url, tursoCfg.authToken);
      await executeTursoPipeline(tursoCfg.url, tursoCfg.authToken, [
        { sql: 'DELETE FROM turso_exams WHERE code = ?', args: [code] },
        { sql: 'DELETE FROM turso_exam_kisi_kisi WHERE code = ?', args: [code] },
      ]);
      tursoDeleted = true;
    } catch (err: any) {
      console.warn('Turso delete warning during exam delete:', err?.message || err);
    }
  }
  invalidateExamCache(code);

  if (!examRow) {
    const confirmedAbsent = Boolean(isServiceRole && !examFetchError);
    return {
      status: 200,
      headers,
      body: {
        success: true,
        sqlDeleted: confirmedAbsent,
        alreadyDeleted: confirmedAbsent,
        tursoDeleted,
        ...(!confirmedAbsent ? { reason: examFetchError ? 'EXAM_LOOKUP_FAILED' : 'NO_SERVICE_ROLE' } : {}),
      },
    };
  }

  if (!isServiceRole) {
    return {
      status: 200,
      headers,
      body: { success: true, sqlDeleted: false, tursoDeleted, reason: 'NO_SERVICE_ROLE' },
    };
  }

  try {
    const { error: regErr } = await primaryDb.from('registered_students').delete().eq('exam_code', code);
    if (regErr) throw new Error(`registered_students delete failed: ${regErr.message}`);

    const { error: resErr } = await primaryDb.from('results').delete().eq('exam_code', code);
    if (resErr) throw new Error(`results delete failed: ${resErr.message}`);

    const { error: examErr } = await primaryDb.from('exams').delete().eq('code', code);
    if (examErr) throw new Error(`exams delete failed: ${examErr.message}`);

    const { data: leftover, error: verifyErr } = await primaryDb
      .from('exams')
      .select('code')
      .eq('code', code)
      .maybeSingle();
    if (verifyErr) throw new Error(`exams delete verification failed: ${verifyErr.message}`);
    if (leftover) throw new Error('EXAM_STILL_EXISTS_AFTER_DELETE');

    try {
      const PAGE_SIZE = 100;
      const bucket = primaryDb.storage.from('soal');
      const allPaths: string[] = [];
      const seenPaths = new Set<string>();
      let offset = 0;
      while (true) {
        const { data: files, error: listErr } = await bucket.list(code, {
          limit: PAGE_SIZE,
          offset,
        });
        if (listErr || !files || files.length === 0) break;
        for (const f of files) {
          if (!f || typeof f.name !== 'string' || !f.name.trim()) continue;
          const fullPath = `${code}/${f.name}`;
          if (!seenPaths.has(fullPath)) {
            seenPaths.add(fullPath);
            allPaths.push(fullPath);
          }
        }
        if (files.length < PAGE_SIZE) break;
        offset += files.length;
      }
      for (let i = 0; i < allPaths.length; i += PAGE_SIZE) {
        await bucket.remove(allPaths.slice(i, i + PAGE_SIZE));
      }
    } catch {
      /* ignore non-fatal storage asset cleanup errors */
    }

    return {
      status: 200,
      headers,
      body: { success: true, sqlDeleted: true, tursoDeleted },
    };
  } catch (err: any) {
    console.error('Server SQL delete error:', err?.message || err);
    return {
      status: 500,
      headers,
      body: { success: false, sqlDeleted: false, tursoDeleted, error: err?.message || 'SQL_DELETE_FAILED' },
    };
  }
}

async function handleExamKeyRequest(params: {
  code: string;
  isPreview?: boolean;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'private, no-cache, no-store, must-revalidate',
  };

  if (!code) {
    return { status: 400, headers, body: { success: false, error: 'EXAM_CODE_REQUIRED' } };
  }

  const hasStaffAuth = await verifyTeacherOrProctorBypass({
    code,
    bearerToken: params.bearerToken,
    proctorToken: params.proctorToken,
  });

  const meta = await getExamMetaBundle(code, Boolean(params.isPreview && hasStaffAuth));
  if (!meta.success) {
    const failed = meta as { status?: number; error?: string };
    return {
      status: Number(failed.status) || 404,
      headers,
      body: { success: false, error: failed.error },
    };
  }

  const isClosed = meta.status === 'closed' || Boolean(meta.config?.isFinished);
  if (isClosed) {
    return {
      status: 200,
      headers,
      body: {
        success: true,
        code: meta.code,
        status: 'closed',
        version: meta.version,
        tursoEnabled: false,
        isClosed: true,
      },
    };
  }

  if (!hasStaffAuth) {
    const gate = evaluateExamContentScheduleGate(meta.config, meta.status);
    if (!gate.allowed) {
      return {
        status: 403,
        headers,
        body: {
          success: false,
          error: gate.reason || 'EXAM_NOT_STARTED_YET',
          startsAt: gate.startsAt,
        },
      };
    }
  }

  const tursoCfg = getServerTursoConfig();
  if (!tursoCfg.isKeyConfigured) {
    return {
      status: 200,
      headers,
      body: {
        success: true,
        code: meta.code,
        status: meta.status,
        version: meta.version,
        tursoEnabled: false,
      },
    };
  }

  const examKey = deriveTursoExamKeyBase64Url(tursoCfg.examSecret, code);
  const rawClientReadToken = String(
    process.env.VITE_TURSO_READ_TOKEN || process.env.TURSO_READ_TOKEN || ''
  ).trim();
  const safeClientReadToken =
    inspectTursoJwtRole(rawClientReadToken) === 'ro' ? rawClientReadToken : undefined;
  return {
    status: 200,
    headers,
    body: {
      success: true,
      code: meta.code,
      status: meta.status,
      version: meta.version,
      examKey,
      tursoUrl: tursoCfg.url,
      ...(safeClientReadToken ? { tursoReadToken: safeClientReadToken } : {}),
      tursoEnabled: true,
    },
  };
}

function sendExamContentResponse(res: any, result: ExamContentHttpResult) {
  for (const [key, value] of Object.entries(result.headers)) {
    res.setHeader(key, value);
  }
  if (result.notModified || result.status === 304) {
    return res.status(304).end();
  }
  return res.status(result.status).json(result.body);
}

function extractBearerToken(req: any): string {
  const rawAuth =
    (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const str = String(rawAuth).trim();
  if (/^Bearer\s+/i.test(str)) {
    return str.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

function safePathname(raw: unknown): string {
  try {
    return new URL(String(raw || '/'), 'http://localhost').pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export default async function handler(req: any, res: any) {
  for (const [key, value] of Object.entries(EXAM_CONTENT_CORS_HEADERS)) {
    res.setHeader(key, value);
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const invokePath =
    (req.headers && (req.headers['x-invoke-path'] || req.headers['x-matched-path'])) ||
    reqUrl.pathname ||
    '/';
  const invokePathname = safePathname(invokePath);
  const reqPathname = reqUrl.pathname.replace(/\/+$/, '');

  const routeMatch =
    reqPathname.match(/\/api\/exam-content\/([^/]+)\/(meta|kisi-kisi|test|solutions|warm|key|sync-turso|delete-turso|delete|register-school)/) ||
    invokePathname.match(/\/api\/exam-content\/([^/]+)\/(meta|kisi-kisi|test|solutions|warm|key|sync-turso|delete-turso|delete|register-school)/);

  let parsedBody: any = req.body;
  if (Buffer.isBuffer(parsedBody)) {
    parsedBody = parsedBody.toString('utf8');
  }
  if (typeof parsedBody === 'string') {
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      parsedBody = {};
    }
  }

  const rawCode = routeMatch
    ? routeMatch[1]
    : req.query?.code || reqUrl.searchParams.get('code') || parsedBody?.code || parsedBody?.examBundle?.code || '';
  const code = String(rawCode || '').trim().toUpperCase();

  const action = routeMatch
    ? routeMatch[2]
    : req.query?.action ||
      req.query?.type ||
      reqUrl.searchParams.get('action') ||
      reqUrl.searchParams.get('type') ||
      (reqPathname.endsWith('/warm') || invokePathname.endsWith('/warm')
        ? 'warm'
        : reqPathname.endsWith('/kisi-kisi') || invokePathname.endsWith('/kisi-kisi')
          ? 'kisi-kisi'
          : reqPathname.endsWith('/register-school') || invokePathname.endsWith('/register-school')
            ? 'register-school'
            : 'test');

  const versionParam = req.query?.v || reqUrl.searchParams.get('v');
  const parsedVersion = versionParam ? parseInt(String(versionParam), 10) : NaN;
  const versionNum = Number.isFinite(parsedVersion) ? parsedVersion : undefined;

  const isPreview =
    req.query?.preview === 'true' ||
    req.query?.isPreview === 'true' ||
    reqUrl.searchParams.get('preview') === 'true' ||
    reqUrl.searchParams.get('isPreview') === 'true';

  const isFresh =
    req.query?.fresh === '1' ||
    req.query?.fresh === 'true' ||
    reqUrl.searchParams.get('fresh') === '1' ||
    reqUrl.searchParams.get('fresh') === 'true';

  if (!code) {
    res.setHeader('Content-Type', 'application/json');
    return res.status(400).json({ success: false, error: 'Exam code is required' });
  }

  try {
    if (action === 'meta') {
      const result = await handleExamMetaRequest({ code, isPreview, fresh: isFresh });
      return sendExamContentResponse(res, result);
    }

    if (action === 'kisi-kisi') {
      const result = await handleExamKisiKisiRequest({ code, isPreview, fresh: isFresh });
      return sendExamContentResponse(res, result);
    }

    if (action === 'register-school') {
      const bearerToken = extractBearerToken(req);
      const result = await handleRegisterSchoolRequest({
        code,
        bearerToken,
        body: parsedBody || {},
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'test') {
      const ifNoneMatch =
        req.headers && typeof req.headers['if-none-match'] === 'string'
          ? req.headers['if-none-match']
          : undefined;
      const bearerToken = extractBearerToken(req);
      const proctorToken =
        (req.headers && req.headers['x-proctor-token']) ||
        req.query?.token ||
        reqUrl.searchParams.get('token') ||
        '';
      const result = await handleExamTestRequest({
        code,
        versionNum,
        isPreview,
        fresh: isFresh,
        ifNoneMatch,
        bearerToken,
        proctorToken: String(proctorToken),
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'solutions') {
      const studentId = req.query?.studentId || reqUrl.searchParams.get('studentId') || '';
      const proctorToken =
        req.query?.token || reqUrl.searchParams.get('token') || (req.headers && req.headers['x-proctor-token']) || '';
      const deviceId =
        req.query?.deviceId || reqUrl.searchParams.get('deviceId') || (req.headers && req.headers['x-device-id']) || '';
      const resultId =
        req.query?.resultId || reqUrl.searchParams.get('resultId') || (req.headers && req.headers['x-result-id']) || '';

      const result = await handleExamSolutionsRequest({
        code,
        studentId: String(studentId),
        proctorToken: String(proctorToken),
        deviceId: String(deviceId),
        resultId: String(resultId),
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'warm') {
      const bearerToken = extractBearerToken(req);
      const proctorToken =
        (req.headers && req.headers['x-proctor-token']) ||
        req.query?.token ||
        reqUrl.searchParams.get('token') ||
        '';
      const result = await handleExamWarmRequest({
        code,
        versionNum,
        method: req.method,
        examBundle: parsedBody?.examBundle,
        bearerToken,
        proctorToken: String(proctorToken),
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'key') {
      const bearerToken = extractBearerToken(req);
      const proctorToken =
        (req.headers && req.headers['x-proctor-token']) ||
        req.query?.token ||
        reqUrl.searchParams.get('token') ||
        '';
      const result = await handleExamKeyRequest({
        code,
        isPreview,
        bearerToken,
        proctorToken: String(proctorToken),
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'sync-turso') {
      const bearerToken = extractBearerToken(req);
      const proctorToken =
        (req.headers && req.headers['x-proctor-token']) ||
        req.query?.token ||
        reqUrl.searchParams.get('token') ||
        '';
      const result = await handleExamTursoSyncRequest({
        code,
        bearerToken,
        proctorToken: String(proctorToken),
        fallbackBundle: parsedBody?.examBundle,
        syncStudents: Boolean(parsedBody?.syncStudents),
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'delete-turso') {
      const bearerToken = extractBearerToken(req);
      const proctorToken =
        (req.headers && req.headers['x-proctor-token']) ||
        req.query?.token ||
        reqUrl.searchParams.get('token') ||
        '';
      const result = await handleExamTursoDeleteRequest({
        code,
        bearerToken,
        proctorToken: String(proctorToken),
      });
      return sendExamContentResponse(res, result);
    }

    if (action === 'delete') {
      const bearerToken = extractBearerToken(req);
      const result = await handleExamDeleteRequest({
        code,
        bearerToken,
      });
      return sendExamContentResponse(res, result);
    }

    res.setHeader('Content-Type', 'application/json');
    return res.status(400).json({ success: false, error: `Invalid action: ${action}` });
  } catch (err: any) {
    console.error('Exam content handler error:', err);
    res.setHeader('Content-Type', 'application/json');
    return res.status(500).json({ success: false, error: err?.message || 'Internal server error' });
  }
}
