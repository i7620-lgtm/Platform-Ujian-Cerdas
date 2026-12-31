import { supabase } from '../lib/supabase';
import { offlineService } from './offline';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { Result, ResultStatus, Exam, ExamConfig } from '../types';
import { examService } from './exam';
import {
  isSameStudentIdentity,
  normalizeAbsentNumber,
  normalizeClassToken,
  normalizeTextToken,
  stripClassCapacity,
  type StudentIdentityCandidate,
} from '../utils/studentIdentity';
import { formatTimeInIndonesianTimezone } from '../utils/timezoneUtils';

export async function broadcastForceSubmitOverChannel(
  examCode: string,
  payload: Record<string, unknown>,
  options?: { flushDelayMs?: number; timeoutMs?: number },
): Promise<void> {
  const cleanCode = String(examCode || '').trim().toUpperCase();
  if (!cleanCode) return;

  const flushDelayMs = options?.flushDelayMs ?? 400;
  const timeoutMs = options?.timeoutMs ?? 2500;

  const channelName = `exam-room-${cleanCode}`;
  const expectedTopic = `realtime:${channelName}`;
  const existingChannel =
    typeof supabase.getChannels === 'function'
      ? supabase
          .getChannels()
          .find((ch) => ch.topic === expectedTopic && ch.state === 'joined')
      : undefined;

  // Reuse active monitor/exam channel without calling removeChannel() on it
  if (existingChannel) {
    try {
      await Promise.resolve(
        existingChannel.send({
          type: 'broadcast',
          event: 'force_submit_exam',
          payload,
        }),
      );
    } catch {
      /* ignore */
    }
    return;
  }

  let channel: RealtimeChannel | null = null;
  try {
    channel = supabase.channel(channelName);
  } catch {
    return;
  }
  if (!channel || typeof channel.subscribe !== 'function') return;

  await new Promise<void>((resolve) => {
    let settled = false;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (deadlineTimer) {
        clearTimeout(deadlineTimer);
        deadlineTimer = null;
      }
      if (channel) {
        try {
          supabase.removeChannel(channel);
        } catch {
          /* ignore */
        }
      }
      resolve();
    };

    deadlineTimer = setTimeout(cleanup, timeoutMs);

    try {
      channel.subscribe((status) => {
        if (settled) return;
        if (status === 'SUBSCRIBED') {
          void Promise.resolve(
            channel!.send({
              type: 'broadcast',
              event: 'force_submit_exam',
              payload,
            }),
          )
            .catch(() => undefined)
            .finally(() => {
              if (settled) return;
              if (flushDelayMs <= 0) {
                cleanup();
              } else {
                flushTimer = setTimeout(cleanup, flushDelayMs);
              }
            });
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          cleanup();
        }
      });
    } catch {
      cleanup();
    }
  });
}

export class ResultService {
  parseStudentFromRow(row: Record<string, unknown>) {
        const studentIdStr = row.student_id as string;
        let absentNumber = '00';
        let dbSchoolName = '';
        let dbClassName = row.class_name as string;
        let studentName = row.student_name as string;

        // Parse Format 2 if applicable
        if (studentIdStr && studentIdStr.startsWith('@') && studentIdStr.includes('#') && studentIdStr.includes('$') && studentIdStr.includes('%')) {
            const match = studentIdStr.match(/^@(.*?)#(.*?)\$(.*?)%(.*)$/);
            if (match) {
                dbSchoolName = match[1];
                studentName = match[2];
                dbClassName = match[3];
                absentNumber = match[4];
            }
        } else {
            // Format 1 Fallback
            const student = row.student as Record<string, string> | undefined;
            absentNumber = student?.absentNumber || '00';
            if (absentNumber === '00' && typeof studentIdStr === 'string') {
                const parts = studentIdStr.includes('_') ? studentIdStr.split('_') : studentIdStr.split('-');
                if (parts.length >= 2) {
                    const lastPart = parts[parts.length - 1];
                    const isUnixTimestampSuffix = /^\d{12,}$/.test(lastPart);
                    if (!isUnixTimestampSuffix && !isNaN(parseInt(lastPart, 10))) {
                        absentNumber = lastPart;
                    } else if (parts.length > 2) {
                        const prevPart = parts[parts.length - 2];
                        if (!/^\d{12,}$/.test(prevPart)) {
                            absentNumber = prevPart;
                        }
                    }
                }
            }
            dbSchoolName = student?.schoolName || (row.school_name as string) || '';
            if (dbClassName && dbClassName.includes('::')) {
                const parts = dbClassName.split('::');
                dbSchoolName = parts[0];
                dbClassName = parts[1];
            }
        }

        // Clean dbClassName if it contains embedded School or limit, e.g. "SD NEGERI 2 PADANGSAMBIAN-6A(33)"
        if (dbClassName) {
            let clean = dbClassName.trim().replace(/\(\d+\)$/, '').trim();
            if (clean.includes('-')) {
                const parts = clean.split('-');
                if (!dbSchoolName && parts.length > 1) {
                    dbSchoolName = parts.slice(0, parts.length - 1).join('-').trim();
                }
                clean = parts[parts.length - 1].trim();
            }
            dbClassName = clean;
        }

        return {
            studentId: studentIdStr,
            fullName: studentName,
            class: dbClassName,
            schoolName: dbSchoolName,
            absentNumber: absentNumber,
            resultId: row.id as number | undefined,
        };
  }

  mapRowToResult(row: Record<string, unknown>): Result {
        const studentInfo = this.parseStudentFromRow(row);
        const answers = (row.answers as Record<string, string>) || {};
        const durationStr = answers['_duration'];
        const completionTime = durationStr ? parseInt(durationStr, 10) : undefined;
        const validCompletionTime = !isNaN(completionTime as number) ? completionTime : 0;

        return {
            id: row.id as number, // Primary Key
            student: studentInfo,
            examCode: row.exam_code as string, 
            answers: answers, // CRITICAL FIX: Fallback to empty object if null
            score: typeof row.score === 'number' ? Math.round(row.score) || 0 : Math.round(Number(row.score ?? 0)) || 0, 
            correctAnswers: typeof row.correct_answers === 'number' ? Math.round(row.correct_answers) || 0 : Math.round(Number(row.correct_answers ?? 0)) || 0,
            totalQuestions: row.total_questions as number, 
            completionTime: validCompletionTime,
            status: row.status as ResultStatus, 
            activityLog: row.activity_log as string[],
            timestamp: row.updated_at ? new Date(row.updated_at as string).getTime() : 0, 
            location: row.location as { lat: number; lng: number } | undefined,
            device_id: (row.device_id as string | undefined) || answers['_deviceId'] || undefined
        };
  }

  async getResults(examCodeOrCodes?: string | string[], className?: string, schoolName?: string): Promise<Result[]> {
    const PAGE_SIZE = 1000;
    const CODE_BATCH_SIZE = 100;
    const SELECT_COLUMNS = 'id, exam_code, student_id, student_name, class_name, status, score, correct_answers, total_questions, answers, updated_at, location';

    let batches: (string | string[] | undefined)[];
    if (Array.isArray(examCodeOrCodes)) {
        const cleanCodes = Array.from(new Set(examCodeOrCodes.map(c => String(c || '').trim()).filter(Boolean)));
        if (cleanCodes.length === 0) return [];
        batches = [];
        for (let i = 0; i < cleanCodes.length; i += CODE_BATCH_SIZE) {
            batches.push(cleanCodes.slice(i, i + CODE_BATCH_SIZE));
        }
    } else {
        batches = [examCodeOrCodes];
    }

    const allRows: Record<string, unknown>[] = [];

    for (const batchFilter of batches) {
        let from = 0;
        while (true) {
            let query = supabase
                .from('results')
                .select(SELECT_COLUMNS)
                .order('updated_at', { ascending: false })
                .range(from, from + PAGE_SIZE - 1);

            if (Array.isArray(batchFilter)) {
                query = query.in('exam_code', batchFilter);
            } else if (batchFilter) {
                query = query.eq('exam_code', batchFilter);
            }

            const { data, error } = await query;
            if (error || !data || data.length === 0) break;

            allRows.push(...(data as Record<string, unknown>[]));
            if (data.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }
    }

    let results = allRows.map((row) => this.mapRowToResult(row));

    if (className && className !== 'ALL') {
        const targetClassTok = normalizeClassToken(className);
        results = results.filter((r) => normalizeClassToken(r.student.class) === targetClassTok);
    }
    if (schoolName && schoolName !== 'ALL') {
        const targetSchoolTok = normalizeTextToken(schoolName);
        results = results.filter((r) => normalizeTextToken(r.student.schoolName) === targetSchoolTok);
    }
    return results;
  }

  async findDuplicateAbsentStudent(
    examCode: string,
    className: string,
    schoolName: string,
    absentNumber: string,
    fullName: string,
  ): Promise<{ fullName: string } | null> {
    const cleanExamCode = String(examCode || '').trim().toUpperCase();
    const normInputAbsent = normalizeAbsentNumber(absentNumber);
    const normInputName = normalizeTextToken(fullName);
    if (!cleanExamCode || !normInputAbsent) return null;

    const PAGE_SIZE = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('results')
        .select('student_id, student_name, class_name')
        .eq('exam_code', cleanExamCode)
        .range(from, from + PAGE_SIZE - 1);

      if (error || !data || data.length === 0) break;

      const targetClassTok = className && className !== 'ALL' ? normalizeClassToken(className) : '';
      const targetSchoolTok = schoolName && schoolName !== 'ALL' ? normalizeTextToken(schoolName) : '';
      for (const row of data as Record<string, unknown>[]) {
        const parsed = this.parseStudentFromRow(row);
        if (targetClassTok && normalizeClassToken(parsed.class) !== targetClassTok) {
          continue;
        }
        if (targetSchoolTok && normalizeTextToken(parsed.schoolName) !== targetSchoolTok) {
          continue;
        }
        const rAbsentNorm = normalizeAbsentNumber(parsed.absentNumber);
        if (
          rAbsentNorm &&
          rAbsentNorm === normInputAbsent &&
          normalizeTextToken(parsed.fullName) !== normInputName
        ) {
          return { fullName: parsed.fullName };
        }
      }

      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return null;
  }

  async getExamParticipantCounts(examCodes: string[]): Promise<Record<string, number>> {
    const cleanCodes = Array.from(new Set(examCodes.map((c) => String(c || '').trim()).filter(Boolean)));
    const counts: Record<string, number> = {};
    cleanCodes.forEach((code) => {
      counts[code] = 0;
    });
    if (cleanCodes.length === 0) return counts;

    const PAGE_SIZE = 1000;
    const CODE_BATCH_SIZE = 100;

    for (let i = 0; i < cleanCodes.length; i += CODE_BATCH_SIZE) {
      const batchCodes = cleanCodes.slice(i, i + CODE_BATCH_SIZE);
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from('results')
          .select('exam_code')
          .in('exam_code', batchCodes)
          .range(from, from + PAGE_SIZE - 1);

        if (error || !data || data.length === 0) break;

        for (const row of data as { exam_code?: string }[]) {
          if (row.exam_code) {
            counts[row.exam_code] = (counts[row.exam_code] || 0) + 1;
          }
        }

        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
    }

    return counts;
  }

  async getOngoingExamResults(
    examCode: string,
    options?: { includeAnswers?: boolean; updatedAfterIso?: string },
  ): Promise<Result[]> {
    const cleanCode = String(examCode || '').trim().toUpperCase();
    if (!cleanCode) return [];

    const includeAnswers = options?.includeAnswers ?? true;
    const SELECT_COLUMNS = includeAnswers
      ? 'id, exam_code, student_id, student_name, class_name, status, score, correct_answers, total_questions, answers, updated_at'
      : 'id, exam_code, student_id, student_name, class_name, status, score, correct_answers, total_questions, updated_at';

    const PAGE_SIZE = 1000;
    const allRows: Record<string, unknown>[] = [];
    let from = 0;

    while (true) {
      let query = supabase
        .from('results')
        .select(SELECT_COLUMNS)
        .eq('exam_code', cleanCode)
        .order('updated_at', { ascending: false })
        .range(from, from + PAGE_SIZE - 1);

      if (options?.updatedAfterIso) {
        query = query.gt('updated_at', options.updatedAfterIso);
      }

      const { data, error } = await query;
      if (error || !data || data.length === 0) break;

      allRows.push(...(data as unknown as Record<string, unknown>[]));
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return allRows.map((row) => this.mapRowToResult(row));
  }

  /**
   * Lightweight non-realtime answers-only auto-save.
   * Sends ONLY { answers, updated_at } over REST, guards with status = 'in_progress',
   * and verifies via .select('id') that a database row was actually updated.
   */
  async autoSaveStudentAnswers(params: {
    resultId?: number;
    examCode: string;
    studentId: string;
    studentName?: string;
    className?: string;
    schoolName?: string;
    answers: Record<string, string>;
  }): Promise<{ ok: boolean; resultId?: number; lockedStatus?: ResultStatus }> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { ok: false };
    }
    try {
        const validResultId =
            typeof params.resultId === 'number' &&
            params.resultId > 0 &&
            params.resultId < 1e12
                ? params.resultId
                : undefined;

        let query = supabase
            .from('results')
            .update({
                answers: params.answers,
                updated_at: new Date().toISOString()
            });

        if (validResultId) {
            query = query.eq('id', validResultId);
        } else {
            query = query.eq('exam_code', params.examCode).eq('student_id', params.studentId);
        }

        const { data: updatedRow, error } = await query
            .eq('status', 'in_progress')
            .select('id')
            .maybeSingle();

        if (!error && updatedRow?.id) {
            return { ok: true, resultId: Number(updatedRow.id) };
        }

        if (error) {
            return { ok: false };
        }

        // 0 rows matched: check whether row is locked/completed or never initialized (e.g., offline start)
        const { data: existing, error: checkErr } = await supabase
            .from('results')
            .select('id, status')
            .eq('exam_code', params.examCode)
            .eq('student_id', params.studentId)
            .maybeSingle();

        if (checkErr) {
            return { ok: false };
        }

        if (existing) {
            if (existing.status === 'completed' || existing.status === 'force_closed') {
                return { ok: false, lockedStatus: existing.status as ResultStatus };
            }
            if (existing.status === 'in_progress' && existing.id) {
                const { data: retried, error: retryErr } = await supabase
                    .from('results')
                    .update({
                        answers: params.answers,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', existing.id)
                    .eq('status', 'in_progress')
                    .select('id')
                    .maybeSingle();
                if (!retryErr && retried?.id) {
                    return { ok: true, resultId: Number(retried.id) };
                }
            }
            return { ok: false };
        }

        // Row does not exist yet on server (student likely started offline): initialize via Zero-Trust RPC
        const deviceId = params.answers?.['_deviceId'] || null;
        const { data: rpcData, error: rpcErr } = await supabase.rpc('calculate_and_submit_exam', {
            p_exam_code: params.examCode,
            p_student_id: params.studentId,
            p_student_name: params.studentName || 'Peserta Ujian',
            p_class_name: params.className || '-',
            p_school_name: params.schoolName || '',
            p_answers: params.answers,
            p_status: 'in_progress',
            p_device_info: null,
            p_location: null,
            p_activity_log: [],
            p_result_id: null,
            p_device_id: deviceId
        });
        if (!rpcErr && rpcData?.id) {
            return { ok: true, resultId: Number(rpcData.id) };
        }

        return { ok: false };
    } catch {
        return { ok: false };
    }
  }

  private sanitizeClientAnswers(
      clientAnswers?: Record<string, string>,
      existingAnswers?: Record<string, string>
  ): Record<string, string> {
      const clean: Record<string, string> = {};
      if (clientAnswers) {
          for (const [k, v] of Object.entries(clientAnswers)) {
              if (!k.startsWith('_grade_')) {
                  clean[k] = v;
              }
          }
      }
      if (existingAnswers) {
          for (const [k, v] of Object.entries(existingAnswers)) {
              if (k.startsWith('_grade_')) {
                  clean[k] = v;
              }
          }
      }
      return clean;
  }

  private async persistRawAnswersBackup(resultPayload: Result): Promise<{ ok: boolean; id?: number }> {
      try {
          const student = resultPayload.student;
          const rawResultId = student.resultId ?? resultPayload.id;
          let targetId =
              typeof rawResultId === 'number' && !isNaN(rawResultId) && rawResultId < 1e12
                  ? rawResultId
                  : undefined;

          let existingAnswers: Record<string, string> = {};
          let existingStatus: string | undefined;

          if (targetId) {
              const { data: existingRow } = await supabase
                  .from('results')
                  .select('id, answers, status')
                  .eq('id', targetId)
                  .maybeSingle();
              if (existingRow) {
                  existingAnswers = (existingRow.answers as Record<string, string>) || {};
                  existingStatus = existingRow.status as string | undefined;
              }
          } else {
              const { data: existingRow } = await supabase
                  .from('results')
                  .select('id, answers, status')
                  .eq('exam_code', resultPayload.examCode)
                  .eq('student_id', student.studentId)
                  .order('updated_at', { ascending: false })
                  .limit(1)
                  .maybeSingle();
              if (existingRow) {
                  targetId = Number(existingRow.id);
                  existingAnswers = (existingRow.answers as Record<string, string>) || {};
                  existingStatus = existingRow.status as string | undefined;
              }
          }

          if (existingStatus === 'completed' || existingStatus === 'force_closed') {
              return { ok: true, id: targetId };
          }

          const mergedAnswers = this.sanitizeClientAnswers(resultPayload.answers, existingAnswers);
          const deviceId = resultPayload.device_id || mergedAnswers['_deviceId'] || null;
          const hasActivityLog = Array.isArray(resultPayload.activityLog) && resultPayload.activityLog.length > 0;

          if (targetId) {
              // Persist raw answers and session state ONLY; never write score/correct_answers/total_questions from client,
              // never lock status to completed/force_closed before authoritative server RPC grading succeeds,
              // and never wipe an existing server activity_log with an empty array.
              const { error: updateErr } = await supabase
                  .from('results')
                  .update({
                      answers: mergedAnswers,
                      status: 'in_progress',
                      ...(hasActivityLog ? { activity_log: resultPayload.activityLog } : {}),
                      location: resultPayload.location || null,
                      ...(deviceId ? { device_id: deviceId } : {}),
                      updated_at: new Date().toISOString(),
                  })
                  .eq('id', targetId);
              return { ok: !updateErr, id: targetId };
          }

          const classNameWithSchool = student.schoolName
              ? `${student.schoolName}::${student.class}`
              : student.class;

          const { data: upsertData, error: upsertErr } = await supabase
              .from('results')
              .upsert({
                  exam_code: resultPayload.examCode,
                  student_id: student.studentId,
                  student_name: student.fullName,
                  class_name: classNameWithSchool,
                  answers: mergedAnswers,
                  status: 'in_progress',
                  activity_log: hasActivityLog ? resultPayload.activityLog : [],
                  score: 0,
                  correct_answers: 0,
                  total_questions: 0,
                  location: resultPayload.location || null,
                  ...(deviceId ? { device_id: deviceId } : {}),
                  updated_at: new Date().toISOString(),
              }, { onConflict: 'exam_code,student_id' })
              .select('id')
              .maybeSingle();

          return {
              ok: !upsertErr,
              id: upsertData?.id ? Number(upsertData.id) : targetId,
          };
      } catch {
          return { ok: false };
      }
  }

  async submitExamResult(resultPayload: Result): Promise<Result> {
    const durationStr = resultPayload.answers?.['_duration'];
    const parsedCompletion = durationStr ? parseInt(durationStr, 10) : undefined;
    const validCompletionTime = !isNaN(parsedCompletion as number) ? parsedCompletion : 0;

    // Never trust client-provided score or correctAnswers
    const sanitizedBase: Result = {
        ...resultPayload,
        answers: this.sanitizeClientAnswers(resultPayload.answers),
        score: 0,
        correctAnswers: 0,
        totalQuestions: resultPayload.totalQuestions || 0,
        completionTime: validCompletionTime,
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        await offlineService.addToQueue(sanitizedBase, { skipImmediateProcess: true });
        return { ...sanitizedBase, isSynced: false, status: sanitizedBase.status || 'in_progress' };
    }

    // 1. Primary & sole grading authority: Server RPC calculate_and_submit_exam
    try {
        const rawResultId = sanitizedBase.student.resultId ?? sanitizedBase.id;
        const numericResultId =
            typeof rawResultId === 'number' && !isNaN(rawResultId) && rawResultId < 1e12
                ? rawResultId
                : (typeof rawResultId === 'string' && /^\d+$/.test(rawResultId) && Number(rawResultId) < 1e12
                    ? Number(rawResultId)
                    : null);
        const deviceId = sanitizedBase.device_id || sanitizedBase.answers?.['_deviceId'] || null;

        const { data: rpcData, error: rpcError } = await supabase.rpc('calculate_and_submit_exam', {
            p_exam_code: sanitizedBase.examCode,
            p_student_id: sanitizedBase.student.studentId,
            p_student_name: sanitizedBase.student.fullName,
            p_class_name: sanitizedBase.student.class,
            p_school_name: sanitizedBase.student.schoolName || '',
            p_answers: sanitizedBase.answers || {},
            p_status: sanitizedBase.status || 'in_progress',
            p_device_info: null,
            p_location: sanitizedBase.location || null,
            p_activity_log: sanitizedBase.activityLog || [],
            p_result_id: numericResultId,
            p_device_id: deviceId
        });

        if (!rpcError && rpcData) {
            return {
                ...sanitizedBase,
                id: rpcData.id,
                student: {
                    ...sanitizedBase.student,
                    resultId: rpcData.id
                },
                score: Math.round(Number(rpcData.score ?? 0)) || 0,
                correctAnswers: Math.round(Number(rpcData.correct_answers ?? 0)) || 0,
                wrongAnswers: rpcData.wrong_answers !== undefined && rpcData.wrong_answers !== null ? Math.round(Number(rpcData.wrong_answers)) || 0 : undefined,
                unansweredQuestions: rpcData.unanswered_questions !== undefined && rpcData.unanswered_questions !== null ? Math.round(Number(rpcData.unanswered_questions)) || 0 : undefined,
                totalQuestions: rpcData.total_questions || sanitizedBase.totalQuestions,
                maxScore: rpcData.max_score !== undefined && rpcData.max_score !== null ? Math.round(Number(rpcData.max_score)) || 0 : undefined,
                minScore: rpcData.min_score !== undefined && rpcData.min_score !== null ? Math.round(Number(rpcData.min_score)) || 0 : undefined,
                isOlympiadMode: rpcData.is_olympiad,
                status: rpcData.status,
                device_id: deviceId || undefined,
                completionTime: validCompletionTime,
                isSynced: true
            };
        }

        console.warn("RPC calculate_and_submit_exam unavailable/failed, saving raw answers & queuing for server grading:", rpcError?.message);
    } catch (rpcEx) {
        console.warn("RPC calculate_and_submit_exam exception, saving raw answers & queuing:", rpcEx);
    }

    // 2. Resilient raw-answer-only backup + auto-retry queue (ZERO client score calculation/writes)
    const backup = await this.persistRawAnswersBackup(sanitizedBase);
    const resolvedId = backup.id ?? sanitizedBase.student.resultId ?? sanitizedBase.id;
    const resultWithId: Result = {
        ...sanitizedBase,
        id: resolvedId ? Number(resolvedId) : undefined,
        student: {
            ...sanitizedBase.student,
            resultId: resolvedId ? Number(resolvedId) : undefined
        },
        score: 0,
        correctAnswers: 0,
        isSynced: false
    };

    const isFinalSubmission = sanitizedBase.status === 'completed' || sanitizedBase.status === 'force_closed';
    if (isFinalSubmission || !backup.ok) {
        await offlineService.addToQueue(resultWithId, { skipImmediateProcess: true });
        return { ...resultWithId, isSynced: false };
    }

    return { ...resultWithId, isSynced: true };
  }

  async getStudentResult(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): Promise<Result | null> {
      const { result } = await this.getStudentResultStatus(examCode, studentId, studentHint);
      return result;
  }

  async getStudentResultStatus(
      examCode: string,
      studentId: string,
      studentHint?: StudentIdentityCandidate,
  ): Promise<{ result: Result | null; isNetworkError: boolean }> {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          return { result: null, isNetworkError: true };
      }
      const cleanExamCode = String(examCode || '').trim().toUpperCase();
      const SELECT_COLS = 'id, exam_code, student_id, student_name, class_name, status, score, correct_answers, total_questions, answers, activity_log, updated_at, location, device_id';
      try {
          const { data, error } = await supabase
              .from('results')
              .select(SELECT_COLS)
              .eq('exam_code', cleanExamCode)
              .eq('student_id', studentId)
              .maybeSingle();

          if (error) {
              const msg = String(error.message || '').toLowerCase();
              const isNet = !error.code || msg.includes('failed to fetch') || msg.includes('network');
              return { result: null, isNetworkError: isNet };
          }

          if (data) {
              const mapped = this.mapRowToResult(data as Record<string, unknown>);
              const mappedName = normalizeTextToken(mapped.student.fullName);
              const hintName = normalizeTextToken(studentHint?.fullName);
              const hasNameMismatch = Boolean(mappedName && hintName && mappedName !== hintName);

              if (!hasNameMismatch) {
                  return {
                      result: {
                          ...mapped,
                          student: {
                              ...mapped.student,
                              schoolName: mapped.student.schoolName || undefined,
                          },
                      },
                      isNetworkError: false,
                  };
              }
          }

          // Fallback: 2-step tolerant identity matching (lightweight identity scan first, then single-row full fetch)
          if (studentHint && (studentHint.fullName || studentHint.absentNumber)) {
              const hintCandidate: StudentIdentityCandidate = {
                  studentId,
                  ...studentHint,
              };
              const PAGE_SIZE = 1000;
              let from = 0;
              const matchCandidates: { id: number; status: ResultStatus }[] = [];

              while (true) {
                  const { data: rows, error: listErr } = await supabase
                      .from('results')
                      .select('id, student_id, student_name, class_name, status, updated_at')
                      .eq('exam_code', cleanExamCode)
                      .order('updated_at', { ascending: false })
                      .range(from, from + PAGE_SIZE - 1);

                  if (listErr) {
                      const msg = String(listErr.message || '').toLowerCase();
                      const isNet = !listErr.code || msg.includes('failed to fetch') || msg.includes('network');
                      return { result: null, isNetworkError: isNet };
                  }
                  if (!rows || rows.length === 0) break;

                  for (const row of rows as Record<string, unknown>[]) {
                      const studentInfo = this.parseStudentFromRow(row);
                      if (isSameStudentIdentity(studentInfo, hintCandidate) && row.id) {
                          matchCandidates.push({
                              id: Number(row.id),
                              status: row.status as ResultStatus,
                          });
                      }
                  }

                  if (rows.length < PAGE_SIZE) break;
                  from += PAGE_SIZE;
              }

              if (matchCandidates.length > 0) {
                  const completedMatch = matchCandidates.find((m) => m.status === 'completed');
                  const forceClosedMatch = matchCandidates.find((m) => m.status === 'force_closed');
                  const targetMatch = completedMatch || forceClosedMatch || matchCandidates[0];

                  const { data: fullRow, error: fullErr } = await supabase
                      .from('results')
                      .select(SELECT_COLS)
                      .eq('id', targetMatch.id)
                      .maybeSingle();

                  if (fullErr) {
                      const msg = String(fullErr.message || '').toLowerCase();
                      const isNet = !fullErr.code || msg.includes('failed to fetch') || msg.includes('network');
                      return { result: null, isNetworkError: isNet };
                  }

                  if (fullRow) {
                      const mapped = this.mapRowToResult(fullRow as Record<string, unknown>);
                      return {
                          result: {
                              ...mapped,
                              student: {
                                  ...mapped.student,
                                  schoolName: mapped.student.schoolName || undefined,
                              },
                          },
                          isNetworkError: false,
                      };
                  }
              }
          }

          return { result: null, isNetworkError: false };
      } catch {
          return { result: null, isNetworkError: true };
      }
  }

  private assertTeacherManageSessionSuccess(
      data: unknown,
      action: 'unlock' | 'finish',
  ): void {
      if (data && typeof data === 'object' && (data as { success?: unknown }).success === false) {
          const errorCode = String((data as { error?: unknown }).error || '').trim().toUpperCase();
          if (errorCode === 'EXAM_NOT_FOUND') {
              throw new Error('Data ujian tidak ditemukan di server.');
          }
          if (errorCode === 'RESULT_NOT_FOUND') {
              throw new Error('Data sesi siswa tidak ditemukan di server.');
          }
          if (errorCode === 'ALREADY_COMPLETED') {
              throw new Error('Ujian siswa sudah selesai dan tidak dapat dibuka kuncinya kembali.');
          }
          throw new Error(
              action === 'unlock'
                  ? 'Gagal membuka kunci sesi siswa di server.'
                  : 'Gagal menghentikan ujian siswa di server.',
          );
      }
  }

  async unlockStudentExam(examCode: string, studentId: string, proctorToken?: string): Promise<void> {
      const cleanCode = (examCode || '').trim().toUpperCase();
      const { data, error } = await supabase.rpc('teacher_manage_student_session', {
          p_exam_code: cleanCode,
          p_student_id: studentId,
          p_action: 'unlock',
          p_proctor_token: proctorToken || null
      });
      if (error) throw new Error(error.message || 'Gagal membuka kunci sesi siswa.');
      this.assertTeacherManageSessionSuccess(data, 'unlock');
  }

  async finishStudentExam(examCode: string, studentId: string, proctorToken?: string): Promise<void> {
      const cleanCode = (examCode || '').trim().toUpperCase();
      const { data, error } = await supabase.rpc('teacher_manage_student_session', {
          p_exam_code: cleanCode,
          p_student_id: studentId,
          p_action: 'finish',
          p_proctor_token: proctorToken || null
      });
      if (error) throw new Error(error.message || 'Gagal menghentikan ujian siswa.');
      this.assertTeacherManageSessionSuccess(data, 'finish');

      try {
          let disableRealtime: boolean | undefined;
          const { data: pubMeta, error: pubErr } = await supabase.rpc('get_exam_public_metadata', {
              p_exam_code: cleanCode,
          });
          if (!pubErr && pubMeta && typeof pubMeta === 'object') {
              disableRealtime = (pubMeta as { config?: { disableRealtime?: boolean } }).config?.disableRealtime;
          } else if (pubErr) {
              const { data: examData } = await supabase.from('exams').select('config').eq('code', cleanCode).maybeSingle();
              disableRealtime = examData?.config?.disableRealtime;
          }
          if (disableRealtime !== false) return;

          // Broadcast to specific student to force submit immediately with guaranteed cleanup
          await broadcastForceSubmitOverChannel(cleanCode, {
              examCode: cleanCode,
              studentId,
              timestamp: Date.now()
          });
      } catch (broadcastErr) {
          console.warn('Broadcast warning during finishStudentExam:', broadcastErr);
      }
  }

  async finishAllExams(examCode: string, proctorToken?: string): Promise<void> {
      const cleanCode = (examCode || '').trim().toUpperCase();
      if (!cleanCode) return;

      const { error: rpcError } = await supabase.rpc('teacher_finish_all_exams', {
          p_exam_code: cleanCode,
          p_proctor_token: proctorToken || null,
      });

      if (!rpcError) {
          return;
      }

      const errCode = String((rpcError as { code?: string })?.code || '');
      const errMsg = String(rpcError.message || '').toLowerCase();
      const isMissingRpc =
          errCode === '42883' ||
          errCode === 'PGRST202' ||
          errMsg.includes('could not find the function') ||
          errMsg.includes('does not exist');

      if (!isMissingRpc) {
          throw new Error(`Gagal menyelesaikan seluruh ujian siswa: ${rpcError.message || String(rpcError)}`);
      }

      const { error } = await supabase
          .from('results')
          .update({ status: 'completed' })
          .eq('exam_code', cleanCode)
          .in('status', ['in_progress', 'force_closed']);
      if (error) {
          throw new Error(`Gagal memperbarui status selesai siswa: ${error.message || String(error)}`);
      }
  }

  async stopExamOverall(examCode: string, providedExam?: Exam): Promise<Exam | null> {
      const cleanCode = (examCode || '').trim().toUpperCase();
      const now = new Date();
      const nowIso = now.toISOString();
      let resolvedTz = providedExam?.config?.timezone || "WIB";
      let nowTime = formatTimeInIndonesianTimezone(now, resolvedTz);

      // 1. Finish all student exams in Supabase DB (propagates error if failed)
      await this.finishAllExams(cleanCode);

      // 2. Prepare local target snapshot (do NOT persist to local cache until DB update succeeds)
      let localTarget: Exam | undefined;
      let target: Exam | undefined = providedExam;
      try {
          const localTeacherExams = await examService.getLocalTeacherExamsAsync();
          localTarget = localTeacherExams[cleanCode];
          if (!target) {
              target = localTarget;
          }
      } catch (cacheErr) {
          console.warn("Local teacher exam cache read error:", cacheErr);
      }

      const hasValidQ = (questions?: Exam['questions']) =>
          Array.isArray(questions) &&
          questions.some((q) => Boolean(q && (q.questionText?.trim() || (q.options && q.options.length > 0) || q.imageUrl || q.matchingPairs?.length || q.trueFalseRows?.length)));

      let candidateExam: Exam | null = null;
      if (target) {
          resolvedTz = target.config?.timezone || resolvedTz;
          nowTime = formatTimeInIndonesianTimezone(now, resolvedTz);
          const targetHasValidQuestions = !target.questionsDeferred && hasValidQ(target.questions);
          const localHasValidQuestions = !localTarget?.questionsDeferred && hasValidQ(localTarget?.questions);
          const resolvedQuestions = targetHasValidQuestions
              ? target.questions
              : localHasValidQuestions && localTarget
                ? localTarget.questions
                : [];
          candidateExam = {
              ...target,
              questions: resolvedQuestions,
              questionsDeferred: resolvedQuestions.length === 0 ? true : false,
              config: {
                  ...target.config,
                  isFinished: true,
                  endDate: nowIso,
                  endTime: nowTime,
              },
          };
      }

      // 3. Update exam config to isFinished: true and adjusted end date in Supabase DB
      let isRealtimeDisabled = candidateExam?.config?.disableRealtime !== false;
      let updatedExam: Exam | null = candidateExam;

      const hasHydratedQuestions = Boolean(
          candidateExam &&
          !candidateExam.questionsDeferred &&
          Array.isArray(candidateExam.questions) &&
          candidateExam.questions.length > 0
      );
      const selectCols = hasHydratedQuestions
          ? 'code, author_id, school, config, status'
          : 'code, author_id, school, config, questions, status';
      const { data, error: fetchError } = await supabase.from('exams').select(selectCols).eq('code', cleanCode).maybeSingle();
      if (fetchError) {
          throw new Error(`Gagal memuat data ujian untuk dihentikan: ${fetchError.message || String(fetchError)}`);
      }
      const rawExamData = data as any;
      if (rawExamData) {
          const existingConfig = (rawExamData.config || {}) as ExamConfig;
          resolvedTz = existingConfig.timezone || resolvedTz;
          nowTime = formatTimeInIndonesianTimezone(now, resolvedTz);
          const newConfig: ExamConfig = {
              ...existingConfig,
              isFinished: true,
              endDate: nowIso,
              endTime: nowTime,
          };
          const existingVersion = typeof (existingConfig as any)?.version === 'number'
              ? (existingConfig as any).version
              : 1;
          const newVer = existingVersion + 1;
          (newConfig as any).version = newVer;
          isRealtimeDisabled = newConfig.disableRealtime !== false;

          const { error: updateError } = await supabase
              .from('exams')
              .update({ config: newConfig })
              .eq('code', cleanCode);

          if (updateError) {
              throw new Error(`Gagal menghentikan ujian di database: ${updateError.message || String(updateError)}`);
          }

          const dbQuestions = Array.isArray(rawExamData.questions) ? rawExamData.questions : [];
          if (!candidateExam) {
              updatedExam = {
                  code: rawExamData.code,
                  authorId: rawExamData.author_id,
                  authorSchool: rawExamData.school,
                  config: newConfig,
                  questions: dbQuestions,
                  questionsDeferred: dbQuestions.length === 0,
                  status: rawExamData.status,
                  version: newVer
              };
          } else {
              const finalQuestions = hasHydratedQuestions
                  ? candidateExam.questions
                  : dbQuestions;
              updatedExam = {
                  ...candidateExam,
                  config: newConfig,
                  questions: finalQuestions,
                  questionsDeferred: finalQuestions.length === 0,
                  version: newVer
              };
          }
      }

      if (updatedExam) {
          try {
              examService.saveLocalTeacherExam(updatedExam);
          } catch (cacheErr) {
              console.warn("Local teacher exam cache update error:", cacheErr);
          }
      }

      // Sync closed status to Turso & wipe encrypted questions payload immediately
      try {
          await examService.syncExamToTurso(cleanCode);
      } catch (tursoErr) {
          console.warn("Turso sync warning during stopExamOverall:", tursoErr);
      }

      // 4. Safe Realtime Broadcast (only when Realtime is enabled) with guaranteed cleanup
      if (!isRealtimeDisabled) {
          void broadcastForceSubmitOverChannel(cleanCode, {
              examCode: cleanCode,
              timestamp: Date.now()
          }).catch((broadcastErr) => {
              console.warn("Broadcast warning:", broadcastErr);
          });
      }

      return updatedExam;
  }

  async extendExamTime(examCode: string, additionalMinutes: number): Promise<void> {
      const cleanCode = (examCode || '').trim().toUpperCase();
      if (!cleanCode) {
          throw new Error("Kode ujian tidak valid.");
      }
      const minsToAdd = Math.floor(Number(additionalMinutes));
      if (!Number.isFinite(minsToAdd) || minsToAdd <= 0) {
          throw new Error("Tambahan waktu harus berupa angka menit positif (lebih dari 0).");
      }

      const { data, error: fetchError } = await supabase
          .from('exams')
          .select('config')
          .eq('code', cleanCode)
          .maybeSingle();

      if (fetchError) {
          throw new Error(`Gagal memuat jadwal ujian: ${fetchError.message || String(fetchError)}`);
      }
      if (data && data.config) {
          const oldConfig = data.config as ExamConfig;
          const newTimeLimit = (oldConfig.timeLimit || 0) + minsToAdd;
          const existingVersion = typeof (oldConfig as any).version === 'number' ? (oldConfig as any).version : 1;
          const nextVersion = existingVersion + 1;
          
          let newEndDate = oldConfig.endDate;
          let newEndTime = oldConfig.endTime;

          // If endDate is an ISO string, update it
          if (oldConfig.endDate && oldConfig.endDate.includes('T')) {
              const dateObj = new Date(oldConfig.endDate);
              if (!isNaN(dateObj.getTime())) {
                  dateObj.setMinutes(dateObj.getMinutes() + minsToAdd);
                  newEndDate = dateObj.toISOString();
                  
                  // Also update endTime string in the exam's Indonesian timezone (HH:mm)
                  newEndTime = formatTimeInIndonesianTimezone(
                      dateObj,
                      oldConfig.timezone || "WIB",
                  );
              }
          } else if (oldConfig.endTime) {
              const [h, m] = oldConfig.endTime.split(':').map(Number);
              if (!isNaN(h) && !isNaN(m)) {
                  const totalMins = h * 60 + m + minsToAdd;
                  const daysAdded = Math.floor(totalMins / 1440);
                  const wrappedMins = ((totalMins % 1440) + 1440) % 1440;
                  const newH = Math.floor(wrappedMins / 60);
                  const newM = wrappedMins % 60;
                  newEndTime = `${newH.toString().padStart(2, '0')}:${newM.toString().padStart(2, '0')}`;

                  if (daysAdded > 0) {
                      const baseDateStr =
                          oldConfig.endDate && /^\d{4}-\d{2}-\d{2}$/.test(oldConfig.endDate.trim())
                              ? oldConfig.endDate.trim()
                              : oldConfig.date && /^\d{4}-\d{2}-\d{2}$/.test(oldConfig.date.trim())
                                  ? oldConfig.date.trim()
                                  : "";
                      if (baseDateStr) {
                          const [y, mo, d] = baseDateStr.split('-').map(Number);
                          const shifted = new Date(Date.UTC(y, mo - 1, d + daysAdded));
                          newEndDate = shifted.toISOString().slice(0, 10);
                      }
                  }
              }
          }

          const newConfig: ExamConfig = { 
              ...oldConfig, 
              timeLimit: newTimeLimit,
              endDate: newEndDate,
              endTime: newEndTime,
              version: nextVersion
          };
          const { error: updateError } = await supabase
              .from('exams')
              .update({ config: newConfig })
              .eq('code', cleanCode);
          if (updateError) {
              throw new Error(`Gagal memperpanjang waktu ujian: ${updateError.message || String(updateError)}`);
          }
          await examService.syncExamToTurso(cleanCode);
      }
  }

  async sendProgressUpdate(examCode: string, studentId: string, answeredCount: number, totalQuestions: number, existingChannel?: RealtimeChannel | null) {
      if (!existingChannel) return;
      try {
          await existingChannel.send({ 
              type: 'broadcast', 
              event: 'student_progress', 
              payload: { studentId, answeredCount, totalQuestions, timestamp: Date.now() } 
          });
      } catch (e) {
          console.warn("Failed to send progress update over realtime", e);
      }
  }

  async generateUnlockToken(examCode: string, studentId: string, proctorToken?: string): Promise<string> {
      const { data, error } = await supabase.rpc('generate_unlock_token', {
          p_exam_code: examCode,
          p_student_id: studentId,
          p_proctor_token: proctorToken || null
      });
      if (error || !data) {
          throw new Error(error?.message || 'Gagal membuat token akses.');
      }
      return String(data);
  }

  async verifyUnlockToken(examCode: string, studentId: string, token: string, newDeviceId?: string): Promise<boolean> {
      try {
          const cleanToken = String(token || '').trim();
          if (!/^\d{4}$/.test(cleanToken)) return false;

          const { data, error } = await supabase.rpc('verify_unlock_token', {
              p_exam_code: examCode,
              p_student_id: studentId,
              p_token: cleanToken,
              p_new_device_id: newDeviceId || null
          });

          if (error || !data) return false;
          return Boolean((data as { success?: boolean }).success);
      } catch (e) {
          console.error("Unlock verification failed:", e);
          return false;
      }
  }

  async gradeManualQuestion(params: {
      examCode: string;
      studentId: string;
      resultId?: number;
      questionId: string;
      isCorrect: boolean;
      nextAnswers: Record<string, string>;
      nextScore: number;
      nextCorrectAnswers: number;
      totalQuestions?: number;
  }): Promise<{
      id?: number;
      answers: Record<string, string>;
      score: number;
      correctAnswers: number;
      totalQuestions?: number;
  }> {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new Error('Koneksi internet terputus. Penilaian manual memerlukan koneksi ke server.');
      }

      const expectedGrade = params.isCorrect ? 'CORRECT' : 'WRONG';
      const validResultId =
          typeof params.resultId === 'number' && !isNaN(params.resultId) && params.resultId < 1e12
              ? params.resultId
              : null;

      const { data: rpcData, error: rpcError } = await supabase.rpc('teacher_grade_manual_question', {
          p_exam_code: params.examCode,
          p_student_id: params.studentId,
          p_question_id: params.questionId,
          p_grade: expectedGrade,
          p_result_id: validResultId,
      });

      if (!rpcError && rpcData && (rpcData as { success?: boolean }).success) {
          const payload = rpcData as {
              id?: number;
              answers?: Record<string, string>;
              score?: number;
              correct_answers?: number;
              total_questions?: number;
          };
          return {
              id: payload.id !== undefined ? Number(payload.id) : (validResultId ?? undefined),
              answers: payload.answers || params.nextAnswers,
              score: Math.round(Number(payload.score ?? params.nextScore)) || 0,
              correctAnswers: Math.round(Number(payload.correct_answers ?? params.nextCorrectAnswers)) || 0,
              totalQuestions:
                  payload.total_questions !== undefined
                      ? Number(payload.total_questions)
                      : params.totalQuestions,
          };
      }

      if (rpcError) {
          const errCode = String((rpcError as { code?: string }).code || '');
          const errMsg = String(rpcError.message || '');
          const isMissingRpc =
              errCode === 'PGRST202' ||
              errCode === '42883' ||
              /could not find the function|function .*teacher_grade_manual_question.* does not exist/i.test(errMsg);

          if (!isMissingRpc) {
              throw new Error(errMsg || 'Gagal menyimpan nilai koreksi manual siswa.');
          }
      }

      // Fallback update langsung jika fungsi RPC baru belum terpasang di Supabase
      let baseAnswers = params.nextAnswers;
      let targetQuery = supabase
          .from('results')
          .select('id, answers');
      targetQuery = validResultId
          ? targetQuery.eq('id', validResultId).eq('exam_code', params.examCode)
          : targetQuery.eq('exam_code', params.examCode).eq('student_id', params.studentId);
      const { data: latestRow } = await targetQuery.maybeSingle();

      if (latestRow?.answers && typeof latestRow.answers === 'object') {
          baseAnswers = {
              ...(latestRow.answers as Record<string, string>),
              ...params.nextAnswers,
              [`_grade_${params.questionId}`]: expectedGrade,
          };
      }

      const roundedScore = Math.round(Number(params.nextScore));
      const roundedCorrect = Math.round(Number(params.nextCorrectAnswers));
      const targetRowId = latestRow?.id ? Number(latestRow.id) : validResultId;

      let updateQuery = supabase
          .from('results')
          .update({
              answers: baseAnswers,
              score: roundedScore,
              correct_answers: roundedCorrect,
              updated_at: new Date().toISOString(),
          });

      updateQuery = targetRowId
          ? updateQuery.eq('id', targetRowId).eq('exam_code', params.examCode)
          : updateQuery.eq('exam_code', params.examCode).eq('student_id', params.studentId);

      const { data: updatedRow, error: updateError } = await updateQuery
          .select('id, answers, score, correct_answers, total_questions')
          .maybeSingle();

      if (updateError) {
          throw new Error(updateError.message || 'Gagal menyimpan penilaian esai ke database.');
      }

      if (!updatedRow) {
          throw new Error(
              'Perubahan nilai ditolak oleh kebijakan akses database atau data siswa tidak ditemukan.'
          );
      }

      const savedAnswers = (updatedRow.answers as Record<string, string>) || {};
      const savedGrade = savedAnswers[`_grade_${params.questionId}`];
      if (
          savedGrade !== expectedGrade ||
          Number(updatedRow.score) !== roundedScore ||
          Number(updatedRow.correct_answers) !== roundedCorrect
      ) {
          throw new Error(
              'Database menolak penyimpanan nilai esai. Pastikan skrip fungsi RPC SQL terbaru telah dijalankan di Supabase dan akun Anda memiliki hak akses.'
          );
      }

      return {
          id: Number(updatedRow.id),
          answers: savedAnswers,
          score: Math.round(Number(updatedRow.score)) || 0,
          correctAnswers: Math.round(Number(updatedRow.correct_answers)) || 0,
          totalQuestions:
              updatedRow.total_questions !== undefined
                  ? Number(updatedRow.total_questions)
                  : params.totalQuestions,
      };
  }

  async deleteStudentResult(examCode: string, studentId: string): Promise<void> {
      const { error } = await supabase
          .from('results')
          .delete()
          .eq('exam_code', examCode)
          .eq('student_id', studentId);
      
      if (error) throw error;
  }

  async updateStudentData(resultId: number, oldStudentId: string, newData: { fullName: string, schoolName?: string, class: string, absentNumber: string }): Promise<void> {
      // Find by Primary Key ID
      // Note: 'student' column does not exist, we use flat columns
      const { data: currentResult, error: fetchError } = await supabase
          .from('results')
          .select('student_name, class_name, student_id, exam_code')
          .eq('id', resultId)
          .maybeSingle();
      
      if (fetchError || !currentResult) throw new Error(`Data siswa tidak ditemukan. (ID: ${resultId})`);

      // Construct new Student ID (Format 2: @school#name$class%absent)
      const parsedClass = stripClassCapacity(newData.class);
      const cleanSchool = (newData.schoolName || parsedClass.schoolName || '').trim();
      const cleanName = newData.fullName.trim();
      const cleanClass = (parsedClass.className || newData.class).trim();
      const cleanAbsent = newData.absentNumber.trim();

      const newStudentId = `@${cleanSchool}#${cleanName}$${cleanClass}%${cleanAbsent}`;

      const classNameWithSchool = cleanSchool 
          ? `${cleanSchool}::${cleanClass}`
          : cleanClass;

      const { error: updateError } = await supabase
          .from('results')
          .update({ 
              student_name: newData.fullName,
              class_name: classNameWithSchool,
              student_id: newStudentId 
          })
          .eq('id', resultId);

      if (updateError) throw updateError;
  }
}

export const resultService = new ResultService();
