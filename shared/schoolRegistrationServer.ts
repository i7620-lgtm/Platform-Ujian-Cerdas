import {
  getExamMetaBundle,
  getServerSupabase,
  getUserScopedSupabase,
  invalidateExamCache,
  type ExamContentHttpResult,
} from './examContentCore.ts';
import {
  mergeSchoolRegistrationIntoConfig,
  mergeSupplementalSchoolDataIntoConfig,
  validateAndNormalizeSchoolRegistration,
  type SchoolRegistrationRequestInput,
} from './schoolRegistrationCore.ts';
import {
  fetchRegisteredStudentsForExamServer,
  fetchTursoSchoolRegistrations,
  syncUpdatedConfigIntoTursoExamBundle,
  upsertTursoSchoolRegistration,
} from './tursoSchoolStore.ts';

async function insertDeduplicatedRegisteredStudents(
  dbClient: any,
  examCode: string,
  schoolName: string,
  classes: string[],
  students: Array<{
    fullName: string;
    absentNumber: string;
    className: string;
    schoolName: string;
  }>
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

      if (fetchErr) {
        console.warn('Fetch existing registered_students failed:', fetchErr.message);
        return false;
      }
      if (!Array.isArray(existingRows) || existingRows.length === 0) break;

      for (const r of existingRows) {
        existingKeys.add(
          [
            String(r.school_name || '').trim().toLowerCase(),
            String(r.class_name || '').trim().toLowerCase(),
            String(r.student_name || '').trim().toLowerCase(),
            String(r.absent_number || '').trim().replace(/^0+/, '').toLowerCase(),
          ].join('|')
        );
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
          : [
              {
                exam_code: examCode,
                school_name: schoolName,
                class_name: null,
                student_name: null,
                absent_number: null,
                is_active: false,
              },
            ];

    const toInsert = candidates.filter((row) => {
      const k = [
        String(row.school_name || '').trim().toLowerCase(),
        String(row.class_name || '').trim().toLowerCase(),
        String(row.student_name || '').trim().toLowerCase(),
        String(row.absent_number || '').trim().replace(/^0+/, '').toLowerCase(),
      ].join('|');
      return !existingKeys.has(k);
    });

    if (toInsert.length === 0) return true;

    const BATCH = 200;
    for (let i = 0; i < toInsert.length; i += BATCH) {
      const { error } = await dbClient
        .from('registered_students')
        .insert(toInsert.slice(i, i + BATCH));
      if (error) {
        console.warn('registered_students batch insert failed:', error.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.warn('insertDeduplicatedRegisteredStudents error:', err);
    return false;
  }
}

export async function handleRegisterSchoolRequest(params: {
  code: string;
  bearerToken?: string;
  body?: SchoolRegistrationRequestInput;
}): Promise<ExamContentHttpResult> {
  const code = String(params.code || '').trim().toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!code) {
    return {
      status: 400,
      headers,
      body: { success: false, error: 'EXAM_CODE_REQUIRED' },
    };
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
    return {
      status: 503,
      headers,
      body: { success: false, error: 'EXAM_LOOKUP_FAILED' },
    };
  }

  if (!examRow) {
    return {
      status: 404,
      headers,
      body: { success: false, error: 'EXAM_NOT_FOUND' },
    };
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

  const validation = validateAndNormalizeSchoolRegistration(
    (params.body || {}) as SchoolRegistrationRequestInput,
    effectiveBaseConfig
  );

  if (!validation.ok) {
    const validationErr = (validation as { ok: false; error: string }).error;
    return {
      status: 400,
      headers,
      body: { success: false, error: validationErr },
    };
  }

  const merged = mergeSchoolRegistrationIntoConfig(effectiveBaseConfig, validation.data);
  let persistedConfig = merged.updatedConfig;
  let persistedVersion = merged.nextVersion;
  let persistedToExamConfig = false;

  const rpcClient = isServiceRole ? primaryDb : userDb || primaryDb;
  const { data: rpcData, error: rpcError } = await rpcClient.rpc(
    'register_school_for_exam',
    {
      p_exam_code: code,
      p_school_name: validation.data.schoolName,
      p_classes: validation.data.classes,
      p_students: validation.data.students,
      p_assignments: validation.data.assignments,
    }
  );

  if (!rpcError && rpcData && (rpcData as any).success) {
    persistedToExamConfig = true;
    if ((rpcData as any).config) {
      persistedConfig = (rpcData as any).config as Record<string, any>;
      persistedVersion =
        typeof persistedConfig.version === 'number'
          ? persistedConfig.version
          : persistedVersion;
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
      if (updatedRows[0]?.config) {
        persistedConfig = updatedRows[0].config as Record<string, any>;
      }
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
      if (updatedRows[0]?.config) {
        persistedConfig = updatedRows[0].config as Record<string, any>;
      }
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
        error:
          'Pendaftaran sekolah tidak dapat disimpan ke server database. Pastikan aturan RPC database atau kredensial server telah terpasang.',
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
