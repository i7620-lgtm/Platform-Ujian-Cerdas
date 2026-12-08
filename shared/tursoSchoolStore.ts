import {
  resolveSchoolAndClassFromTag,
  type SupplementalSchoolRecord,
} from './schoolRegistrationCore.ts';
import {
  decryptTursoBundlePayloadServer,
  deriveTursoExamKeyBase64Url,
  encryptTursoBundlePayload,
  sanitizeConfigForTurso,
} from './tursoCryptoCore.ts';
import { extractSafeKisiKisiItems } from './kisiKisiUtils.ts';
import { getServerTursoConfig } from './tursoServerCore.ts';

interface TursoSqlArg {
  type: 'null' | 'integer' | 'float' | 'text';
  value?: string | number;
}

let schoolTableInitPromise: Promise<void> | null = null;
let kisiTableInitPromise: Promise<void> | null = null;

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

function decodeTursoCellValue(cell: any): any {
  if (!cell || cell.type === 'null') return null;
  if (cell.type === 'integer') return Number(cell.value);
  if (cell.type === 'float') return Number(cell.value);
  return cell.value ?? null;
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

async function ensurePublicKisiKisiTable(url: string, authToken: string): Promise<void> {
  if (!kisiTableInitPromise) {
    kisiTableInitPromise = executeTursoPipeline(url, authToken, [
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
        kisiTableInitPromise = null;
        throw err;
      });
  }
  return kisiTableInitPromise;
}

export async function fetchTursoSchoolRegistrations(
  examCode: string
): Promise<SupplementalSchoolRecord[]> {
  const cfg = getServerTursoConfig();
  if (!cfg.url || !cfg.authToken) return [];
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
          /* ignore malformed row */
        }
      }
    }
    return records;
  } catch {
    return [];
  }
}

export async function upsertTursoSchoolRegistration(
  examCode: string,
  record: SupplementalSchoolRecord
): Promise<boolean> {
  const cfg = getServerTursoConfig();
  if (!cfg.url || !cfg.authToken) return false;
  const code = String(examCode || '').trim().toUpperCase();
  const schoolKey = String(record.schoolName || '').trim().toLowerCase();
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
        const normalizePart = (v: unknown) =>
          String(v ?? '')
            .trim()
            .replace(/\s+/g, ' ')
            .toLowerCase();
        const studentKey = (st: Record<string, any>) =>
          [
            normalizePart(st.schoolName || st.school_name || record.schoolName),
            normalizePart(st.className || st.class_name || ''),
            normalizePart(st.fullName || st.student_name || ''),
            normalizePart(st.absentNumber ?? st.absent_number ?? '').replace(/^0+/, ''),
          ].join('|');

        const mergedStudents: Array<Record<string, any>> = [];
        const seenStudentKeys = new Set<string>();
        for (const st of [...(prev.students || []), ...(record.students || [])]) {
          if (!st || typeof st !== 'object') continue;
          const k = studentKey(st);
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

export async function reconcileTursoSchoolRegistrationsWithExamConfig(
  examCode: string,
  activeConfig: Record<string, any>
): Promise<boolean> {
  const cfg = getServerTursoConfig();
  if (!cfg.url || !cfg.authToken) return false;
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return false;

  try {
    await ensureSchoolRegistrationTable(cfg.url, cfg.authToken);
    const existingRegs = await fetchTursoSchoolRegistrations(code);
    if (!existingRegs || existingRegs.length === 0) return true;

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
      const schoolKey = String(rec.schoolName).trim().replace(/\s+/g, ' ').toLowerCase();

      // Find all sessions in activeDailySessions that strictly belong to this school
      const matchingActiveSessions = activeDailySessions.filter((sess) => {
        if (Array.isArray(sess.targetClasses)) {
          if (
            sess.targetClasses.some(
              (tc: string) =>
                resolveSchoolAndClassFromTag(tc, '').schoolName.toLowerCase() === schoolKey
            )
          ) {
            return true;
          }
        }
        const sessNameLower = String(sess.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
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
          const activeTargets = new Set<string>(
            Array.isArray(activeSess.targetClasses) ? activeSess.targetClasses : []
          );
          const filteredClasses = (Array.isArray(link.targetClasses) ? link.targetClasses : []).filter(
            (tc) => activeTargets.has(tc)
          );
          if (filteredClasses.length === 0) return null;
          return {
            sessionId: link.sessionId,
            targetClasses: filteredClasses,
          };
        })
        .filter((x): x is { sessionId: string; targetClasses: string[] } => x !== null);

      // Update rec.sessions and rec.existingSessionLinks to match author's active schedule
      const updatedRecord: SupplementalSchoolRecord = {
        ...rec,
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


export async function syncUpdatedConfigIntoTursoExamBundle(
  examCode: string,
  updatedConfig: Record<string, any>,
  nextVersion: number
): Promise<boolean> {
  const cfg = getServerTursoConfig();
  if (!cfg.url || !cfg.authToken) return false;
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return false;

  try {
    await ensurePublicKisiKisiTable(cfg.url, cfg.authToken);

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
        if (status !== 'PUBLISHED' || typeof encryptedPayload !== 'string' || !encryptedPayload) {
          return false;
        }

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

    // Fallback when `turso_exams` row does not exist yet: update `turso_exam_kisi_kisi` directly if present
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

export async function fetchTursoPublicKisiKisiRow(rawCode: string): Promise<{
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
    (() => {
      const raw = String(process.env.VITE_TURSO_DB_URL || '').trim().replace(/\/+$/, '');
      if (!raw) return '';
      if (/^libsql:\/\//i.test(raw)) return raw.replace(/^libsql:\/\//i, 'https://');
      return /^https?:\/\//i.test(raw) ? raw : '';
    })();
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

export async function fetchDecryptedExamBundleFromTursoServer(rawCode: string): Promise<{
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
    (() => {
      const raw = String(process.env.VITE_TURSO_DB_URL || '').trim().replace(/\/+$/, '');
      if (!raw) return '';
      if (/^libsql:\/\//i.test(raw)) return raw.replace(/^libsql:\/\//i, 'https://');
      return /^https?:\/\//i.test(raw) ? raw : '';
    })();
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

export async function fetchRegisteredStudentsForExamServer(
  examCode: string,
  dbClient: any
) {
  if (!dbClient) return [];
  const code = String(examCode || '').trim().toUpperCase();
  if (!code) return [];
  try {
    const { data, error } = await dbClient
      .from('registered_students')
      .select('school_name, class_name, student_name, absent_number')
      .eq('exam_code', code)
      .limit(2500);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}
