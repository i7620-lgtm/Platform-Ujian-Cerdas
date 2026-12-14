import {
  extractSafeKisiKisiItems,
  getExamMetaBundle,
  getServerSupabase,
  getUserScopedSupabase,
  invalidateExamCache,
  storeWarmBundleInMemory,
  type ExamContentHttpResult,
} from './examContentCore.ts';
import { evaluateExamContentScheduleGate } from './examScheduleGate.ts';
import {
  buildTursoSafeBundle,
  deriveTursoExamKeyBase64Url,
  encryptTursoBundlePayload,
  sanitizeConfigForTurso,
} from './tursoCryptoCore.ts';

export interface TursoSqlArg {
  type: 'null' | 'integer' | 'float' | 'text';
  value?: string | number;
}

export interface TursoDiagnostics {
  readyForServerSync: boolean;
  readyForClientConfig: boolean;
  hasSupabaseServiceRole: boolean;
  hasServerUrl: boolean;
  hasServerAuthToken: boolean;
  serverAuthTokenRole: 'rw' | 'ro' | 'invalid' | 'missing';
  hasServerExamSecret: boolean;
  serverExamSecretLength: number;
  hasClientUrl: boolean;
  hasClientReadToken: boolean;
  clientReadTokenRole: 'rw' | 'ro' | 'invalid' | 'missing';
  pingAttempted?: boolean;
  pingOk?: boolean;
  pingError?: string;
}

let schemaInitPromise: Promise<void> | null = null;

export function normalizeTursoHttpUrl(rawUrl?: string): string {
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

export function getServerTursoConfig() {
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
    isKeyConfigured: Boolean(url && examSecret),
  };
}

export function inspectTursoJwtRole(rawToken?: string): 'rw' | 'ro' | 'invalid' | 'missing' {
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

export async function getTursoServerDiagnostics(options?: { ping?: boolean }): Promise<TursoDiagnostics> {
  const cfg = getServerTursoConfig();
  const clientUrl = normalizeTursoHttpUrl(
    process.env.VITE_TURSO_DATABASE_URL ||
      process.env.VITE_TURSO_URL ||
      process.env.VITE_TURSO_DB_URL
  );
  const clientReadToken = String(process.env.VITE_TURSO_READ_TOKEN || '').trim();

  const serverAuthTokenRole = inspectTursoJwtRole(cfg.authToken);
  const clientReadTokenRole = inspectTursoJwtRole(clientReadToken);
  const { isServiceRole } = getServerSupabase();

  const diag: TursoDiagnostics = {
    readyForServerSync:
      cfg.isSyncConfigured && serverAuthTokenRole === 'rw' && cfg.examSecret.length >= 16,
    readyForClientConfig: Boolean(clientUrl && clientReadToken && clientReadTokenRole === 'ro'),
    hasSupabaseServiceRole: isServiceRole,
    hasServerUrl: Boolean(cfg.url),
    hasServerAuthToken: Boolean(cfg.authToken),
    serverAuthTokenRole,
    hasServerExamSecret: Boolean(cfg.examSecret),
    serverExamSecretLength: cfg.examSecret.length,
    hasClientUrl: Boolean(clientUrl),
    hasClientReadToken: Boolean(clientReadToken),
    clientReadTokenRole,
  };

  if (options?.ping && cfg.url && cfg.authToken) {
    diag.pingAttempted = true;
    try {
      await executeTursoPipeline(cfg.url, cfg.authToken, [{ sql: 'SELECT 1' }]);
      diag.pingOk = true;
    } catch (err: any) {
      diag.pingOk = false;
      diag.pingError = err?.message || 'Connection failed';
    }
  }

  return diag;
}

async function fetchAuthoritativeExamRow(code: string, bearerToken?: string) {
  const { primaryDb, fallbackDb, isServiceRole } = getServerSupabase();
  let metadataOnly = false;
  let dbForAuth = primaryDb;

  // 1. If service_role is active, read full row including questions directly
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

  // 2. If teacher JWT is provided (and no service_role or service_role missed), query via user-scoped client
  // so Supabase RLS ("Authenticated authors can manage own exams") grants SELECT on `questions`.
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

  // 3. Fallback: try anon full select (if permissive RLS) then safe metadata-only columns (if column-level RLS revokes `questions`)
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
  const { data: examRow, error, primaryDb, metadataOnly } = await fetchAuthoritativeExamRow(
    params.code,
    params.bearerToken
  );
  if (error || !examRow) {
    return { ok: false, status: 404, error: 'EXAM_NOT_FOUND' };
  }

  const proctorToken = String(params.proctorToken || '').trim();
  const collaborators = Array.isArray((examRow.config as any)?.collaborators)
    ? (examRow.config as any).collaborators
    : [];

  if (proctorToken) {
    const isEditorCollab = collaborators.some(
      (c: any) => c?.token === proctorToken && c?.role === 'editor'
    );
    if (isEditorCollab) {
      return { ok: true, examRow, metadataOnly };
    }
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

async function reconcileRegisteredStudentsOnServer(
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

    const { data: existingRows, error: fetchErr } = await primaryDb
      .from('registered_students')
      .select('school_name, class_name, student_name, absent_number')
      .eq('exam_code', examCode)
      .limit(2500);

    if (fetchErr) return;

    const currentRows = Array.isArray(existingRows) ? existingRows : [];
    const expectedRecords = authStudents.map((s) => ({
      exam_code: examCode,
      school_name: String(s?.school_name || s?.schoolName || authorSchool || '').trim(),
      class_name: String(s?.class_name || s?.className || '').trim(),
      student_name: String(s?.student_name || s?.fullName || '').trim(),
      absent_number: s?.absent_number || s?.absentNumber || null,
      is_active: false,
    }));

    const expectedKeys = new Set(
      expectedRecords.map((r) =>
        makeKey(r.school_name, r.class_name, r.student_name, r.absent_number)
      )
    );
    const existingKeys = new Set(
      currentRows.map((r: any) =>
        makeKey(r.school_name, r.class_name, r.student_name, r.absent_number)
      )
    );

    const hasMismatch =
      expectedKeys.size !== existingKeys.size ||
      Array.from(existingKeys).some((k) => !expectedKeys.has(k)) ||
      Array.from(expectedKeys).some((k) => !existingKeys.has(k));

    if (!hasMismatch) return;

    const { error: delErr } = await primaryDb
      .from('registered_students')
      .delete()
      .eq('exam_code', examCode);
    if (delErr) return;

    const BATCH = 200;
    for (let i = 0; i < expectedRecords.length; i += BATCH) {
      await primaryDb
        .from('registered_students')
        .insert(expectedRecords.slice(i, i + BATCH));
    }
  } catch {
    /* non-fatal server backup sync */
  }
}

export async function handleExamTursoSyncRequest(params: {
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

  if (!auth.ok) {
    return { status: auth.status, headers, body: { success: false, error: auth.error } };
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

  // Keep in-memory Edge bundle synchronized as fallback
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
    await reconcileRegisteredStudentsOnServer(code, examRow.school || '', rawConfig);
  }

  const tursoCfg = getServerTursoConfig();
  const reconcileConfig = isDraft || isClosed ? { ...rawConfig, dailySessions: [] } : rawConfig;

  const tryReconcileSchools = async () => {
    if (!tursoCfg.url || !tursoCfg.authToken) return;
    try {
      const { reconcileTursoSchoolRegistrationsWithExamConfig } = await import('./tursoSchoolStore.ts');
      await reconcileTursoSchoolRegistrationsWithExamConfig(code, reconcileConfig);
    } catch {
      /* non-fatal */
    }
  };

  if (!tursoCfg.isSyncConfigured) {
    await tryReconcileSchools();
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
      await tryReconcileSchools();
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
      await tryReconcileSchools();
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

    // Keep registered school sessions in Turso synchronized with author's active exam dailySessions
    await tryReconcileSchools();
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

export async function handleExamTursoDeleteRequest(params: {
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

  if (!auth.ok) {
    return { status: auth.status, headers, body: { success: false, error: auth.error } };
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

export async function handleExamDeleteRequest(params: {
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

  const { data: examRow } = await fetchAuthoritativeExamRow(code, bearer);

  if (examRow) {
    let isAuthorized = Boolean(examRow.author_id && examRow.author_id === userId);
    if (!isAuthorized) {
      const { data: profile } = await primaryDb
        .from('profiles')
        .select('role, school')
        .eq('id', userId)
        .maybeSingle();

      if (profile?.role === 'super_admin') {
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
    return {
      status: 200,
      headers,
      body: { success: true, sqlDeleted: true, alreadyDeleted: true, tursoDeleted },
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
      const { data: files } = await primaryDb.storage.from('soal').list(code);
      if (files && files.length > 0) {
        await primaryDb.storage.from('soal').remove(files.map((f) => `${code}/${f.name}`));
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

export async function verifyTeacherOrProctorBypass(params: {
  code: string;
  bearerToken?: string;
  proctorToken?: string;
}): Promise<boolean> {
  const proctorToken = String(params.proctorToken || '').trim();
  const bearer = String(params.bearerToken || '').trim();
  if (!proctorToken && !bearer) return false;

  const { data: examRow } = await fetchAuthoritativeExamRow(params.code, bearer);
  if (!examRow) return false;

  if (proctorToken) {
    const collaborators = Array.isArray((examRow.config as any)?.collaborators)
      ? (examRow.config as any).collaborators
      : [];
    const hasCollab = collaborators.some(
      (c: any) =>
        c?.token === proctorToken &&
        (c?.role === 'editor' || c?.role === 'viewer' || c?.role === 'public')
    );
    if (hasCollab) return true;
  }

  if (!bearer) return false;

  try {
    const { primaryDb } = getServerSupabase();
    const { data: userData, error: userErr } = await primaryDb.auth.getUser(bearer);
    if (userErr || !userData?.user?.id) return false;
    const userId = userData.user.id;
    if (examRow.author_id && examRow.author_id === userId) return true;

    const { data: profile } = await primaryDb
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

export async function handleExamKeyRequest(params: {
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
    return {
      status: meta.status || 404,
      headers,
      body: { success: false, error: meta.error },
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
  const rawClientReadToken = String(process.env.VITE_TURSO_READ_TOKEN || '').trim();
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
