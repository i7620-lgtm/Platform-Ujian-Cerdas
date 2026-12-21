import { supabase } from '../lib/supabase';
import { authService } from './auth';
import { examService } from './exam';
import { resultService } from './result';
import type { Exam, Result, Question, ExamSummary, TeacherProfile, AccountType, ExamConfig } from '../types';
import {
  evaluateQuestionAnswerStatus,
  formatStudentAnswerSummary,
  getOlympiadMedalTier,
} from '../components/teacher/examUtils';
import { hasValidExamQuestions } from '../utils/questionValidation';
import { formatDateInIndonesianTimezone } from '../utils/timezoneUtils';

export function extractExamCodeFromArchiveFilename(fileName: string): string {
  const safeName = typeof fileName === 'string' ? fileName.trim() : '';
  if (!safeName) return '';
  return safeName.includes('_meta_')
    ? safeName.split('_meta_')[0].toUpperCase().trim()
    : safeName.split('_')[0].replace(/\.json$/i, '').toUpperCase().trim();
}

export class ArchiveService {
  private archivedExamCodesCache: { codes: Set<string>; ts: number } | null = null;
  private static readonly ARCHIVE_CODES_CACHE_TTL_MS = 15_000;

  // New method to handle the complete archive process with safety checks
  async performFullArchive(exam: Exam): Promise<{ backupUrl?: string; sqlDeleted: boolean }> {
      // 1. Get Fat Exam Object (Base64 Images)
      const fatExam = await examService.getExamForArchive(exam.code);
      if (!fatExam) {
          throw new Error("Gagal mengambil data ujian. Arsip dibatalkan dan data asli dipertahankan.");
      }

      if (!hasValidExamQuestions(fatExam.questions)) {
          if (hasValidExamQuestions(exam.questions)) {
              fatExam.questions = exam.questions;
          } else {
              throw new Error(
                  "Data butir soal kosong atau gagal dimuat. Proses arsip dibatalkan dan data asli di database SQL tetap dipertahankan."
              );
          }
      }

      // 2. Get All Results for this exam
      const examResults = await resultService.getResults(exam.code, undefined);

      // 3. Create comprehensive archive object (JSON)
      const archivePayload = {
          exam: fatExam,
          results: examResults
      };
      const jsonString = JSON.stringify(archivePayload);

      // 4. Calculate Statistics for SQL Analytics (Transaction Step 1)
      const summaries = this.calculateExamStatistics(fatExam, examResults);
      
      // FETCH AUTHOR REGION (Default if not manually edited)
      let authorRegion = '';
      if (exam.authorId) {
          const { data: profile } = await supabase
              .from('profiles')
              .select('regency')
              .eq('id', exam.authorId)
              .maybeSingle();
          if (profile?.regency) {
              authorRegion = profile.regency;
          }
      }

      await this.replaceExamSummariesSafely(exam.code, summaries, authorRegion, 'archive');

      let backupUrl: string | undefined;
      let uploadSucceeded = false;

      // 6. ATTEMPT CLOUD UPLOAD (Transaction Step 3)
      try {
          await this.uploadArchive(exam.code, jsonString, {
              school: exam.authorSchool,
              subject: exam.config.subject,
              classLevel: exam.config.classLevel,
              examType: exam.config.examType,
              targetClasses: exam.config.targetClasses,
              date: exam.config.date,
              participantCount: examResults.length,
              authorId: exam.authorId
          });
          uploadSucceeded = true;
      } catch (cloudError) {
          console.error("Cloud upload failed:", cloudError);
          // FALLBACK: Generate Blob URL for local download
          const blob = new Blob([jsonString], { type: "application/json" });
          backupUrl = URL.createObjectURL(blob);
      }

      // 7. CLEANUP ACTIVE SQL & ASSETS (Transaction Step 4 - Only if cloud upload succeeded)
      if (uploadSucceeded) {
          try {
              await examService.deleteExam(exam.code);
          } catch (deleteError) {
              const reason = deleteError instanceof Error ? deleteError.message : String(deleteError);
              throw new Error(
                  `Arsip sudah tersimpan ke Cloud Storage dan statistik telah dicatat, tetapi penghapusan data ujian aktif dari database SQL gagal: ${reason}`
              );
          }
      }

      return { backupUrl, sqlDeleted: uploadSucceeded };
  }

  async registerLegacyArchive(exam: Exam, results: Result[]): Promise<void> {
      const summaries = this.calculateExamStatistics(exam, results);

      // FETCH AUTHOR REGION (Default if not manually edited)
      let authorRegion = '';
      if (exam.authorId) {
          const { data: profile } = await supabase
              .from('profiles')
              .select('regency')
              .eq('id', exam.authorId)
              .maybeSingle();
          if (profile?.regency) {
              authorRegion = profile.regency;
          }
      }

      await this.replaceExamSummariesSafely(exam.code, summaries, authorRegion, 'legacy');
  }

  private async replaceExamSummariesSafely(
      examCode: string,
      summaries: Partial<ExamSummary>[],
      authorRegion: string,
      mode: 'archive' | 'legacy'
  ): Promise<void> {
      // PRESERVE MANUAL EDITS: Fetch existing summaries (with IDs for safe post-insert cleanup)
      let existingList: Array<{
          id?: string | number;
          region?: string;
          exam_type?: string;
          class_level?: string;
          school_name?: string;
      }> = [];
      try {
          const result = await supabase
              .from('exam_summaries')
              .select('id, region, exam_type, class_level, school_name')
              .eq('exam_code', examCode);
          existingList = (result.data || []) as typeof existingList;
      } catch (e) {
          console.warn(
              mode === 'legacy'
                  ? "Failed to fetch existing summary in legacy archive:"
                  : "Failed to fetch existing summary:",
              e
          );
      }

      const normSchool = (val?: string) => String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
      summaries.forEach(summary => {
          if (authorRegion) summary.region = authorRegion;
          const targetSchoolKey = normSchool(summary.school_name);
          const existing = targetSchoolKey
              ? existingList.find(e => normSchool(e.school_name) === targetSchoolKey)
              : undefined;
          if (existing) {
              if (existing.region) summary.region = existing.region;
              if (existing.exam_type) summary.exam_type = existing.exam_type;
          }
      });

      const oldIds = existingList
          .map(row => row.id)
          .filter((id): id is string | number => id !== undefined && id !== null);

      // Insert NEW summaries FIRST so existing statistics are never lost if insert fails
      let summaryError = null;
      const cleanSummaries = this.prepareSummariesForDatabase(summaries);
      const { error: initialError } = await supabase
          .from('exam_summaries')
          .insert(cleanSummaries);

      if (initialError) {
          const status = (initialError as { status?: number }).status;
          if (initialError.code === 'PGRST204' || initialError.message?.includes('Could not find') || initialError.message?.includes('column') || status === 400) {
              console.warn(
                  mode === 'legacy'
                      ? "Schema cache error in legacy archive, retrying without new columns..."
                      : "Schema cache error or missing columns, retrying without new columns..."
              );
              const fallbackSummaries = cleanSummaries.map(s => {
                  const fallback = { ...s };
                  delete fallback.region;
                  delete fallback.exam_type;
                  delete fallback.class_level;
                  return fallback;
              });
              const { error: fallbackError } = await supabase.from('exam_summaries').insert(fallbackSummaries);
              summaryError = fallbackError;
          } else {
              summaryError = initialError;
          }
      }

      if (summaryError) {
          console.error(mode === 'legacy' ? "Legacy Stats Insert Failed:" : "Summary Insert Failed:", summaryError);
          throw new Error(
              mode === 'legacy'
                  ? "Gagal menyimpan statistik ke database: " + JSON.stringify(summaryError)
                  : "Gagal menyimpan ringkasan statistik. Arsip dibatalkan. Detail: " + JSON.stringify(summaryError)
          );
      }

      // Delete old summary rows ONLY after the new insert has succeeded
      if (oldIds.length > 0) {
          const { error: deleteOldErr } = await supabase
              .from('exam_summaries')
              .delete()
              .in('id', oldIds);
          if (deleteOldErr) {
              console.warn("Failed to remove superseded exam_summaries rows:", deleteOldErr);
          }
      }
  }

  private prepareSummariesForDatabase(summaries: Partial<ExamSummary>[]): Record<string, unknown>[] {
      return summaries.map(s => {
          const clean: Record<string, unknown> = {
              school_name: s.school_name,
              exam_subject: s.exam_subject,
              exam_code: s.exam_code,
              exam_type: s.exam_type,
              class_level: s.class_level,
              exam_date: s.exam_date,
              total_participants: s.total_participants,
              average_score: s.average_score,
              highest_score: s.highest_score,
              lowest_score: s.lowest_score,
              passing_rate: s.passing_rate,
              question_stats: s.question_stats,
              region: s.region || ''
          };
          return clean;
      });
  }

  calculateExamStatistics(exam: Exam, results: Result[]): Partial<ExamSummary>[] {
      // Group results by school
      const schoolGroups: Record<string, Result[]> = {};
      
      results.forEach(r => {
          const school = r.student.schoolName || exam.authorSchool || 'Unknown School';
          if (!schoolGroups[school]) {
              schoolGroups[school] = [];
          }
          schoolGroups[school].push(r);
      });

      if (results.length === 0) {
          const defaultSchool = exam.authorSchool || 'Unknown School';
          schoolGroups[defaultSchool] = [];
      }

      const summaries: Partial<ExamSummary>[] = [];

      for (const [schoolName, schoolResults] of Object.entries(schoolGroups)) {
          const scores = schoolResults.map(r => Number(r.score));
          const total = scores.length;
          const rawKkm = exam.config.kkm;
          const kkmThreshold =
              rawKkm !== undefined &&
              rawKkm !== null &&
              String(rawKkm).trim() !== '' &&
              Number.isFinite(Number(rawKkm))
                  ? Number(rawKkm)
                  : 75;
          
          const avg = total > 0 ? scores.reduce((a, b) => a + b, 0) / total : 0;
          const max = total > 0 ? Math.max(...scores) : 0;
          const min = total > 0 ? Math.min(...scores) : 0;
          const passing = scores.filter(s => s >= kkmThreshold).length;
          const passingRate = total > 0 ? (passing / total) * 100 : 0;

          const isOlympiad = Boolean(exam.config?.isOlympiadMode);
          const getStudentDisplayName = (r: Result) =>
              r.student.fullName || (r.student as any).name || 'Siswa';

          let tierStats;
          if (isOlympiad) {
              const correctMult = Number(exam.config?.olympiadScoring?.correctMultiplier ?? 4);
              const maxScore = exam.questions
                  .filter(q => q.questionType !== 'INFO' && q.questionType !== 'QUESTIONNAIRE')
                  .reduce((sum, q) => sum + (q.scoreWeight || 1) * correctMult, 0) || 100;

              const participantStudents: string[] = [];
              const bronzeStudents: string[] = [];
              const silverStudents: string[] = [];
              const goldStudents: string[] = [];

              schoolResults.forEach(r => {
                  const tier = getOlympiadMedalTier(Number(r.score), maxScore).tier;
                  const name = getStudentDisplayName(r);
                  if (tier === 'GOLD') goldStudents.push(name);
                  else if (tier === 'SILVER') silverStudents.push(name);
                  else if (tier === 'BRONZE') bronzeStudents.push(name);
                  else participantStudents.push(name);
              });

              tierStats = {
                  kkm: kkmThreshold,
                  is_olympiad: true,
                  perlu_bimbingan: {
                      tier: "Peserta",
                      range: "< 50% Skor Maks",
                      count: participantStudents.length,
                      percentage: total > 0 ? Math.round((participantStudents.length / total) * 100) : 0,
                      students: participantStudents
                  },
                  dasar: {
                      tier: "Medali Perunggu",
                      range: "50% - 69%",
                      count: bronzeStudents.length,
                      percentage: total > 0 ? Math.round((bronzeStudents.length / total) * 100) : 0,
                      students: bronzeStudents
                  },
                  cakap: {
                      tier: "Medali Perak",
                      range: "70% - 84%",
                      count: silverStudents.length,
                      percentage: total > 0 ? Math.round((silverStudents.length / total) * 100) : 0,
                      students: silverStudents
                  },
                  mahir: {
                      tier: "Medali Emas",
                      range: "85% - 100%",
                      count: goldStudents.length,
                      percentage: total > 0 ? Math.round((goldStudents.length / total) * 100) : 0,
                      students: goldStudents
                  }
              };
          } else {
              // Segmentasi 4 Jenjang Kompetensi Standar Asesmen Nasional / Kurikulum Merdeka
              const perluBimbinganStudents = schoolResults.filter(r => Number(r.score) < 55).map(getStudentDisplayName);
              const dasarStudents = schoolResults.filter(r => Number(r.score) >= 55 && Number(r.score) < 70).map(getStudentDisplayName);
              const cakapStudents = schoolResults.filter(r => Number(r.score) >= 70 && Number(r.score) < 85).map(getStudentDisplayName);
              const mahirStudents = schoolResults.filter(r => Number(r.score) >= 85).map(getStudentDisplayName);

              tierStats = {
                  kkm: kkmThreshold,
                  perlu_bimbingan: {
                      tier: "Perlu Bimbingan",
                      range: "0 - 54",
                      count: perluBimbinganStudents.length,
                      percentage: total > 0 ? Math.round((perluBimbinganStudents.length / total) * 100) : 0,
                      students: perluBimbinganStudents
                  },
                  dasar: {
                      tier: "Dasar",
                      range: "55 - 69",
                      count: dasarStudents.length,
                      percentage: total > 0 ? Math.round((dasarStudents.length / total) * 100) : 0,
                      students: dasarStudents
                  },
                  cakap: {
                      tier: "Cakap",
                      range: "70 - 84",
                      count: cakapStudents.length,
                      percentage: total > 0 ? Math.round((cakapStudents.length / total) * 100) : 0,
                      students: cakapStudents
                  },
                  mahir: {
                      tier: "Mahir",
                      range: "85 - 100",
                      count: mahirStudents.length,
                      percentage: total > 0 ? Math.round((mahirStudents.length / total) * 100) : 0,
                      students: mahirStudents
                  }
              };
          }

          const questionStats: Record<string, unknown>[] = exam.questions
              .filter(q => q.questionType !== 'INFO')
              .map((q, idx) => {
                  if (q.questionType === 'QUESTIONNAIRE') return null;
                  let correctCount = 0;
                  const answerDist: Record<string, number> = {};
                  
                  schoolResults.forEach(r => {
                      const ans = r.answers?.[q.id];
                      const status = evaluateQuestionAnswerStatus(q, r.answers || {});
                      if (status === 'CORRECT') {
                          correctCount++;
                      }
                      
                      if (ans !== undefined && ans !== null && String(ans).trim() !== '') {
                          const strAns = typeof ans === 'string' ? ans : JSON.stringify(ans);
                          answerDist[strAns] = (answerDist[strAns] || 0) + 1;
                      }
                  });

                  const rawTopWrongAns = this.getTopWrongAnswer(answerDist, q);
                  let topWrongCount = 0;
                  if (rawTopWrongAns && answerDist[rawTopWrongAns]) {
                      topWrongCount = answerDist[rawTopWrongAns];
                  }
                  const topWrongAns = rawTopWrongAns
                      ? formatStudentAnswerSummary(q, rawTopWrongAns) || rawTopWrongAns
                      : null;
                  const topWrongRate = total > 0 ? Math.round((topWrongCount / total) * 100) : 0;
                  const correctRate = total > 0 ? Math.round((correctCount / total) * 100) : 0;

                  return {
                      id: q.id,
                      number: idx + 1,
                      type: q.questionType,
                      kisiKisi: q.kisiKisi || "",
                      level: q.level || "",
                      category: q.category || "",
                      scoreWeight: q.scoreWeight || 1,
                      correct_rate: correctRate,
                      top_wrong_answer: topWrongAns,
                      top_wrong_rate: topWrongRate,
                      answer_distribution: answerDist
                  };
              })
              .filter((item): item is NonNullable<typeof item> => item !== null);

          const uniqueClasses = Array.from(new Set(schoolResults.map(r => r.student.class).filter(Boolean)));
          const classLevelStr = uniqueClasses.length > 0 
              ? uniqueClasses.join(', ') 
              : [exam.config.classLevel, ...(exam.config.targetClasses || [])].filter(Boolean).join(', ');

          summaries.push({
              school_name: String(schoolName || '').substring(0, 255),
              exam_subject: String(exam.config.subject || '').substring(0, 255),
              exam_code: String(exam.code || '').substring(0, 50),
              exam_type: String(exam.config.examType || '').substring(0, 50), 
              class_level: String(classLevelStr || '').substring(0, 255), 
              exam_date: exam.config.date || exam.config.startDate || formatDateInIndonesianTimezone(Date.now(), exam.config.timezone || 'WIB'),
              total_participants: total,
              average_score: Math.round(avg) || 0,
              highest_score: Math.round(max) || 0,
              lowest_score: Math.round(min) || 0,
              passing_rate: Math.round(passingRate) || 0,
              question_stats: questionStats,
              tier_stats: tierStats,
              region: '',
              author_id: exam.authorId 
          });
      }

      return summaries;
  }

  private isAnswerCorrect(q: Question, ans: unknown): boolean {
      if (ans === undefined || ans === null || String(ans).trim() === '') return false;
      const ansStr = typeof ans === 'string' ? ans : JSON.stringify(ans);
      return evaluateQuestionAnswerStatus(q, { [q.id]: ansStr }) === 'CORRECT';
  }

  private getTopWrongAnswer(dist: Record<string, number>, q: Question): string | null {
      let max = 0;
      let topAns = null;
      for (const [ans, count] of Object.entries(dist)) {
          if (!this.isAnswerCorrect(q, ans) && count > max) {
              max = count;
              topAns = ans;
          }
      }
      return topAns;
  }

  async getAnalyticsData(filters?: { region?: string, subject?: string, school?: string, classLevel?: string, examType?: string, date?: string }): Promise<ExamSummary[]> {
      const currentProfile = await authService._verifyRole(['super_admin', 'admin_sekolah']);
      if (currentProfile?.accountType === 'admin_sekolah') {
          const ownSchool = String(currentProfile.school || '').trim();
          if (!ownSchool || ownSchool === '-') {
              return [];
          }
      }

      const sanitizedSchoolFilter = (() => {
          const requestedSchool = filters?.school ? String(filters.school) : '';
          const effectiveSchool =
              currentProfile?.accountType === 'admin_sekolah'
                  ? String(currentProfile.school)
                  : requestedSchool;
          return effectiveSchool
              .replace(/\\/g, '\\\\')
              .replace(/[%_,()"]/g, ' ')
              .trim();
      })();

      let query = supabase.from('exam_summaries').select('*');
      if (filters?.region) query = query.ilike('region', `%${filters.region}%`);
      if (sanitizedSchoolFilter) {
          query = query.or(`school_name.ilike.%${sanitizedSchoolFilter}%,class_level.ilike.%${sanitizedSchoolFilter}%`);
      }
      if (filters?.subject) query = query.ilike('exam_subject', `%${filters.subject}%`);
      if (filters?.classLevel) query = query.ilike('class_level', `%${filters.classLevel}%`);
      if (filters?.examType) query = query.ilike('exam_type', `%${filters.examType}%`);
      if (filters?.date) query = query.ilike('exam_date', `%${filters.date}%`);

      const PAGE_SIZE = 1000;
      const MAX_PAGES = 50;
      const allRows: ExamSummary[] = [];
      let from = 0;

      for (let page = 0; page < MAX_PAGES; page++) {
          const { data, error } = await query
              .order('created_at', { ascending: false })
              .order('id', { ascending: true })
              .range(from, from + PAGE_SIZE - 1);
          if (error) {
              return allRows.length > 0 ? allRows : [];
          }
          if (!Array.isArray(data) || data.length === 0) break;
          allRows.push(...(data as ExamSummary[]));
          if (data.length < PAGE_SIZE) break;
          from += PAGE_SIZE;
      }
      return allRows;
  }

  async deleteAnalyticsData(id: string): Promise<void> {
      await authService._verifyRole(['super_admin']);

      const { error } = await supabase.from('exam_summaries').delete().eq('id', id);
      if (error) throw error;
  }

  // --- PROMPT GENERATOR (NO AI CALL) ---
  generateAnalysisPrompt(
    summaries: ExamSummary[],
    customPrompt?: string,
    examQuestions?: Question[],
    existingAnalyses?: Record<string, string>,
    targetClassTitle?: string,
  ): string {
      const stripBase64 = (str: string): string => {
          if (typeof str !== 'string') return str;
          return str.replace(/data:image\/[a-zA-Z+-]+;base64,[^\s"']+/g, '[Gambar]');
      };

      const simpleData = summaries.map(s => ({
          school: s.school_name,
          region: s.region,
          class: s.class_level,
          subject: s.exam_subject,
          exam_type: s.exam_type,
          avg: s.average_score,
          highest_score: s.highest_score,
          lowest_score: s.lowest_score,
          participants: s.total_participants,
          passing_rate: s.passing_rate,
          tier_distribution: s.tier_stats || null,
          weakness_count: s.question_stats.filter((qs: Record<string, unknown>) => (qs.correct_rate as number) < 60).length,
          critical_questions_summary: s.question_stats
              .filter((qs: Record<string, unknown>) => (qs.correct_rate as number) < 60)
              .map((qs: Record<string, unknown>) => ({
                  soal: `soal nomor ${qs.number || 1}`,
                  kebenaran: `${qs.correct_rate}%`,
                  pengecoh_terpopuler: qs.top_wrong_answer ? `${qs.top_wrong_answer} (${qs.top_wrong_rate}%)` : 'Tersebar merata',
                  kisi_kisi: qs.kisiKisi || qs.category || 'Materi Inti'
              }))
      }));

      // Map examQuestions to an optimized, compact list focused on critical items (< 60% correct)
      // and up to 5 representative items to keep prompt token density optimal for 15-25s generation
      const questionDetails = examQuestions
          ? examQuestions
              .filter(q => q.questionType !== 'INFO')
              .map((q, idx) => {
                  if (q.questionType === 'QUESTIONNAIRE') return null;
                  let correctRate: number | undefined;
                  let topWrongAnswer: string | null = null;
                  let topWrongRate: number | undefined;

                  for (const s of summaries) {
                      const qs = s.question_stats?.find((item: any) => item.id === q.id || item.number === idx + 1);
                      if (qs) {
                          correctRate = qs.correct_rate as number;
                          topWrongAnswer = qs.top_wrong_answer as string | null;
                          topWrongRate = qs.top_wrong_rate as number;
                          break;
                      }
                  }

                  const isCritical = typeof correctRate === 'number' && correctRate < 60;
                  const cleanText = stripBase64(q.questionText || "");
                  const truncatedText = cleanText.length > 220 ? `${cleanText.substring(0, 220)}...` : cleanText;

                  return {
                      nomor: idx + 1,
                      teks_soal: truncatedText,
                      tipe: q.questionType,
                      kisi_kisi: q.kisiKisi || q.category || 'Materi Inti',
                      tingkat_kebenaran: correctRate !== undefined ? `${correctRate}%` : undefined,
                      pengecoh_dominan: topWrongAnswer ? `${topWrongAnswer} (${topWrongRate}%)` : undefined,
                      kritis: isCritical
                  };
              })
              .filter((item): item is NonNullable<typeof item> => item !== null)
              // Prioritaskan soal kritis, batasi total maksimal 12 butir soal dalam payload untuk kecepatan 15-25 detik
              .sort((a, b) => (b.kritis ? 1 : 0) - (a.kritis ? 1 : 0))
              .slice(0, 12)
          : [];

      const scopeDescription = targetClassTitle && targetClassTitle !== "Semua Kelas"
          ? `KHUSUS untuk ${targetClassTitle}. Seluruh data makro, diagnosis butir soal kritis, matriks 4 jenjang (daftar nama siswa), rekomendasi diferensiasi, dan bank soal remedial/pengayaan HARUS murni bersumber dari data ${targetClassTitle} saja tanpa dicampur dengan kelas lain`
          : `untuk SELURUH KELAS peserta ujian secara terpadu (Analisis Umum)`;

      const defaultTask = `Buatlah laporan "Analisis Karakteristik, Diagnostik Butir Soal, dan Matriks Intervensi Berjenjang Hasil Ujian" ${scopeDescription} yang sangat tajam, padat, esensial, dan siap dieksekusi guru dalam 15-25 detik membaca.`;

      const isTKA = summaries.some(s => {
          const t = (s.exam_type || '').toLowerCase().trim();
          return t === 'tka' || t.includes('tka');
      });

      const rule6 = isTKA
          ? `6. STANDAR EVALUASI NILAI RATA-RATA TKA: Pada RINGKASAN EKSEKUTIF, sertakan sub-bagian "Evaluasi Nilai Rata-Rata Berdasarkan Standar Nasional" membandingkan rerata nilai dengan standar TKA nasional (50-55% ketuntasan) secara padat.`
          : `6. STANDAR EVALUASI RINGKASAN: Berikan analisis ringkasan pencapaian dan rata-rata performa kelas secara deskriptif langsung di Ringkasan Eksekutif.`;

      const ringkasanEksekutifStructure = isTKA
          ? `1. RINGKASAN EKSEKUTIF & DATA MAKRO HASIL BELAJAR:
           - Sintesis data makro: Rerata nilai kelas, nilai tertinggi & terendah, persentase kelulusan KKM, dan total peserta.
           - Sub-bagian "### Evaluasi Nilai Rata-Rata Berdasarkan Standar Nasional": Evaluasi padat sesuai standar TKA.
           - Pemetaan Sebaran 4 Jenjang Kompetensi (Perlu Bimbingan 0-54, Dasar 55-69, Cakap 70-84, Mahir 85-100) secara deskriptif dan padat.`
          : `1. RINGKASAN EKSEKUTIF & DATA MAKRO HASIL BELAJAR:
           - Sintesis data makro: Rerata nilai kelas, nilai tertinggi & terendah, persentase kelulusan KKM, dan total peserta.
           - Pemetaan Sebaran 4 Jenjang Kompetensi (Perlu Bimbingan 0-54, Dasar 55-69, Cakap 70-84, Mahir 85-100) secara deskriptif dan padat.
           - Identifikasi kekuatan materi tuntas vs materi kritis.`;

      let existingAnalysesText = "";
      if (existingAnalyses && Object.keys(existingAnalyses).length > 0) {
          const relevantAnalyses = Object.entries(existingAnalyses).filter(([key]) => key !== "OVERALL");
          if (relevantAnalyses.length > 0) {
              existingAnalysesText = "\n\nREFERENSI ANALISIS PER KELAS SEBELUMNYA (Gunakan sebagai konteks langsung):\n" + 
                  relevantAnalyses.map(([key, content]) => {
                      let title = "Kelas";
                      const match = key.match(/school_(.*)_class_(.*)/);
                      if (match) {
                          title = `Kelas: ${match[2]} (${match[1]})`;
                      }
                      return `--- ${title} ---\n${content}\n`;
                  }).join("\n");
          }
      }

      const reportTitle = targetClassTitle && targetClassTitle !== "Semua Kelas"
          ? `# Laporan Diagnostik & Analisis Hasil Belajar AI: [Mata Pelajaran] - ${targetClassTitle}`
          : `# Laporan Diagnostik & Analisis Hasil Belajar AI: [Mata Pelajaran] (Semua Kelas)`;

      return `
        Anda adalah Konsultan Ahli Data Pendidikan & Diagnostik Pembelajaran Berbasis Kompetensi (Kurikulum Merdeka).
        Tugas Anda adalah membedah hasil ujian ini menjadi laporan diagnostik klinis yang tajam, sangat padat, bernas, dan langsung membimbing intervensi kelas guru secara presisi tanpa basa-basi bertele-tele (Target waktu generasi 15-25 detik).
        
        ${targetClassTitle && targetClassTitle !== "Semua Kelas" ? `PENTING (ISOLASI DATA EKSKLUSIF): Laporan ini hanya untuk ${targetClassTitle}. Dilarang mencampurkan data atau menyebutkan siswa di luar ${targetClassTitle}.` : `PENTING (ANALISIS UMUM): Laporan ini mencakup seluruh kelas gabungan.`}

        INPUT DATA MAKRO & SEBARAN JENJANG (JSON):
        ${JSON.stringify(simpleData)}

        DAFTAR BUTIR SOAL TERPILIH & KRITIS (JSON):
        ${JSON.stringify(questionDetails)}

        ${existingAnalysesText}

        TASK:
        ${customPrompt || defaultTask}
        
        OUTPUT FORMAT & STYLING RULES:
        - Gunakan Bahasa Indonesia akademis, profesional, langsung to-the-point dan solutif.
        - Gunakan format Markdown standar (Heading 1-3, bullet points, dan Tabel Markdown).
        - DILARANG menggunakan tag HTML mentah.
        - Jika terdapat lebih dari 1 sekolah, buat sub-bagian terpisah untuk SETIAP sekolah.
        
        ATURAN KRITIS (CRITICAL RULES):
        1. IDENTIFIKASI SOAL: Selalu sebut dengan format "soal nomor [nomor]" (misalnya: "soal nomor 1", "soal nomor 2"). JANGAN pernah menampilkan ID mentah.
        2. BEBAS PROGRESS BAR ASCII: JANGAN gunakan bar ASCII (seperti [|||||||]). Cukup sebutkan persentase angka langsung.
        3. BEDAH MIKRO BUTIR SOAL KRITIS: Bedah diagnostik mendalam untuk butir soal kritis (< 60% benar). Laporkan teks soal ringkas, kisi-kisi materi, persentase benar, akar miskonsepsi mengapa siswa keliru, dan terapi pedagogis konkret di kelas.
        4. CARA MENGOBATI KESALAHAN SAMPAI TUNTAS (TERAPI PEDAGOGIS): Berikan panduan langkah-demi-langkah konkret bagaimana guru mengajarkan ulang konsep ini di kelas sebelum latihan remedial.
        5. MATRIKS INTERVENSI BERJENJANG (TABEL KOMPREHENSIF): Sajikan Tabel Markdown 5 Kolom memetakan 4 jenjang kompetensi (Perlu Bimbingan 0-54, Dasar 55-69, Cakap 70-84, Mahir 85-100), nama siswa terkait, akar masalah belajar, tindakan guru, dan target ketuntasan.
        6. PERSAMAAN MATEMATIKA TANPA LATEX: JANGAN gunakan sintaks LaTeX ($ atau \\frac). Gunakan teks biasa atau simbol Unicode ('1/2', '240 : 6 = 40', '÷', '×', '²', '√').
        ${rule6}
        7. DETEKSI KESALAHAN KUNCI JAWABAN: Jika kebenaran < 35% dan mayoritas memilih opsi salah tertentu yang ternyata secara nalar benar, beri catatan "Indikasi Kesalahan Kunci Jawaban".

        STRUKTUR LAPORAN ANALISIS AI:

        ${reportTitle}

        ${ringkasanEksekutifStructure}

        2. BEDAH MIKRO BUTIR SOAL KRITIS & TERAPI PENUNTASAN KONSEP:
           Bedah butir soal yang memiliki tingkat kebenaran < 60% (atau 2-3 soal tersulit) dengan format padat:
           - ### Soal Nomor [X] – [Topik / Kisi-Kisi Materi]
             * **Karakteristik Butir**: Tingkat Kebenaran ([correct_rate]%), Tingkat Kesulitan.
             * **Pola Jawaban & Pengecoh**: Kunci benar vs jawaban salah terpopuler.
             * **Akar Miskonsepsi Siswa**: Proses berpikir semu atau konsep prasyarat yang tertukar.
             * **Terapi Pedagogis Guru ("Cara Mengobati Sampai Tuntas")**: Langkah konkret mengajarkan ulang konsep secara tuntas di kelas.

        3. MATRIKS INTERVENSI BERJENJANG (TABEL KOMPREHENSIF 4 JENJANG):
           | Jenjang Kompetensi | Daftar Siswa Terkait | Diagnosis Akar Hambatan Belajar | Aksi Pedagogis Nyata Guru di Kelas | Target Capaian & Verifikasi Ketuntasan |
           | :--- | :--- | :--- | :--- | :--- |
           | **Perlu Bimbingan (0 - 54)** | [Cantumkan nama-nama siswa tier perlu_bimbingan] | Hambatan konsep dasar inti & literasi soal | Bimbingan klinis 1-on-1 / kelompok kecil, pembedahan konsep dari nol | Memahami 100% konsep dasar inti lewat tanya jawab |
           | **Dasar (55 - 69)** | [Cantumkan nama-nama siswa tier dasar] | Memahami konsep terpisah, bingung pada prosedur bertahap | Scaffolding bertahap, model worked-examples | Tuntas KKM mandiri |
           | **Cakap (70 - 84)** | [Cantumkan nama-nama siswa tier cakap] | Konsep matang, kurang cermat variasi kontekstual | Penguatan metakognisi, latihan soal variasi cerita multi-langkah | Akurasi stabil > 85% |
           | **Mahir (85 - 100)** | [Cantumkan nama-nama siswa tier mahir] | Nalar analitis tinggi, perlu stimulasi lanjutan | Proyek analitis mandiri, tutor sebaya | Penguasaan transfer konsep HOTS lanjut |

        4. REKOMENDASI MANAJEMEN KELAS & PEMBELAJARAN TERDIFERENSIASI:
           - 3 strategi konkret manajemen waktu kelas diferensiasi.

        5. BANK SOAL REMEDIAL & PENGAYAAN HOTS SIAP PAKAI (TANPA LATEX):
           - ### Paket Soal Remedial (3-4 Soal Baru & Pembahasan Ringkas)
           - ### Paket Soal Pengayaan HOTS (3-4 Soal Baru Berbobot & Kunci Jawaban)
      `.trim();
  }

  // --- GEMINI AI ANALYTICS (HYBRID SMART ENGINE WITH 60S SAFE PROXY FALLBACK) ---


  // --- COLD DATA (CLOUD ARCHIVE) METHODS ---

  async uploadArchive(examCode: string, jsonString: string, metadata?: Record<string, unknown>): Promise<string> {
      const blob = new Blob([jsonString], { type: "application/json" });
      const cleanExamCode = String(examCode || 'EXAM').substring(0, 10).replace(/[^a-zA-Z0-9_-]/g, '');
      let filename = `${cleanExamCode}_${Date.now()}.json`;
      
      if (metadata) {
          try {
              let safeAuthorId = metadata.authorId;
              if (!safeAuthorId || String(safeAuthorId).trim() === '' || String(safeAuthorId) === 'undefined' || String(safeAuthorId) === 'null') {
                  safeAuthorId = '';
              } else {
                  // Remove hyphens to compress UUID from 36 to 32 chars
                  safeAuthorId = String(safeAuthorId).replace(/-/g, '');
              }
              
              const rawTc = Array.isArray(metadata.targetClasses) 
                  ? metadata.targetClasses.filter(Boolean).join(',') 
                  : String(metadata.targetClasses || '').trim();
              
              // Helper to generate base64 metadata filename with dynamic string lengths
              const createFilenameWithLimits = (maxSchoolLen: number, maxSubjLen: number, maxClassLen: number) => {
                  const minMeta = {
                      s: String(metadata.school || '').substring(0, maxSchoolLen),
                      su: String(metadata.subject || '').substring(0, maxSubjLen),
                      c: String(metadata.classLevel || '').substring(0, maxClassLen),
                      t: String(metadata.examType || '').substring(0, 12),
                      tc: rawTc ? [rawTc.substring(0, 15)] : [],
                      d: String(metadata.date || '').substring(0, 10),
                      p: typeof metadata.participantCount === 'number' ? metadata.participantCount : 0,
                      a: safeAuthorId,
                      ai: metadata.hasAiAnalysis ? 1 : 0
                  };

                  const jsonStr = JSON.stringify(minMeta);
                  const encodedStr = encodeURIComponent(jsonStr).replace(/%([0-9A-F]{2})/g,
                      (match, p1) => String.fromCharCode(Number('0x' + p1))
                  );
                  const b64 = btoa(encodedStr)
                      .replace(/\+/g, '-')
                      .replace(/\//g, '_')
                      .replace(/=+$/, '');
                  
                  return `${cleanExamCode}_meta_${b64}.${Date.now()}.json`;
              };

              // Try full length first (40, 30, 20), then gracefully scale down if filename approaches limits
              let potentialFileName = createFilenameWithLimits(40, 30, 20);
              if (potentialFileName.length > 350) {
                  potentialFileName = createFilenameWithLimits(20, 20, 10);
              }
              if (potentialFileName.length > 350) {
                  potentialFileName = createFilenameWithLimits(10, 10, 6);
              }
              if (potentialFileName.length > 350) {
                  potentialFileName = createFilenameWithLimits(5, 5, 4);
              }
              
              if (potentialFileName.length <= 400) {
                  filename = potentialFileName;
              }
          } catch (e) {
              console.warn("Failed to encode metadata into filename, using simple name", e);
          }
      }
      
      const { data, error } = await supabase.storage
          .from('archives')
          .upload(filename, blob, { upsert: true, cacheControl: '31536000' });
          
      if (error) throw error;
      this.archivedExamCodesCache = null;
      return data?.path || filename;
  }

   async getArchivedExamCodes(force = false): Promise<Set<string> | null> {
      const now = Date.now();
      if (
          !force &&
          this.archivedExamCodesCache &&
          now - this.archivedExamCodesCache.ts < ArchiveService.ARCHIVE_CODES_CACHE_TTL_MS
      ) {
          return new Set(this.archivedExamCodesCache.codes);
      }

      const { data, error } = await this.listAllArchiveFiles();

      if (error || !Array.isArray(data)) {
          console.warn("Failed to list archived exam codes:", error);
          return null;
      }

      const codes = new Set<string>();
      data.forEach((f) => {
          const code = extractExamCodeFromArchiveFilename(f?.name || '');
          if (code) codes.add(code);
      });

      this.archivedExamCodesCache = { codes, ts: Date.now() };
      return new Set(codes);
   }

   private async listAllArchiveFiles(): Promise<{ data: {name: string, created_at: string, size?: number, metadata?: Record<string, unknown>}[] | null; error: unknown }> {
      const PAGE_SIZE = 1000;
      const MAX_PAGES = 50;
      const allFiles: {name: string, created_at: string, size?: number, metadata?: Record<string, unknown>}[] = [];
      let offset = 0;

      for (let page = 0; page < MAX_PAGES; page++) {
          const { data, error } = await supabase.storage.from('archives').list('', {
              limit: PAGE_SIZE,
              offset,
              sortBy: { column: 'created_at', order: 'desc' },
          });

          if (error) {
              return { data: allFiles.length > 0 ? allFiles : null, error };
          }
          if (!Array.isArray(data) || data.length === 0) break;
          allFiles.push(...(data as {name: string, created_at: string, size?: number, metadata?: Record<string, unknown>}[]));
          if (data.length < PAGE_SIZE) break;
          offset += PAGE_SIZE;
      }

      return { data: allFiles, error: null };
   }

   async getArchivedList(): Promise<{name: string, created_at: string, size: number, metadata?: Record<string, unknown>}[]> {
      const { data, error } = await this.listAllArchiveFiles();
      
      if (error && (!data || data.length === 0)) {
          console.warn("Failed to list archives:", error);
          return [];
      }
      
      if (!data || !Array.isArray(data)) {
          return [];
      }

      const fileExamCodes = data.map(f => {
          const fileName = f && typeof f.name === 'string' ? f.name : "";
          return fileName.includes('_meta_')
              ? fileName.split('_meta_')[0].toUpperCase().trim()
              : fileName.split('_')[0].replace(/\.json$/i, '').toUpperCase().trim();
      }).filter(Boolean);

      // Pre-fetch all summaries to enrich legacy or plain archives (e.g. BO3PDS_1788312182598.json)
      const summaryMap = new Map<string, any>();
      if (fileExamCodes.length > 0) {
          const uniqueCodes = Array.from(new Set(fileExamCodes));
          const chunkSize = 100;
          const SUMMARY_PAGE_SIZE = 1000;
          for (let i = 0; i < uniqueCodes.length; i += chunkSize) {
              const chunk = uniqueCodes.slice(i, i + chunkSize);
              try {
                  let from = 0;
                  for (let page = 0; page < 20; page++) {
                      const { data: summaries, error: sumErr } = await supabase
                          .from('exam_summaries')
                          .select('exam_code, school_name, exam_subject, exam_type, class_level, exam_date, total_participants')
                          .in('exam_code', chunk)
                          .range(from, from + SUMMARY_PAGE_SIZE - 1);
                      
                      if (sumErr || !summaries || !Array.isArray(summaries) || summaries.length === 0) break;
                      summaries.forEach((s) => {
                          if (s && s.exam_code) {
                              const code = String(s.exam_code).toUpperCase().trim();
                              if (!summaryMap.has(code)) {
                                  summaryMap.set(code, s);
                              }
                          }
                      });
                      if (summaries.length < SUMMARY_PAGE_SIZE) break;
                      from += SUMMARY_PAGE_SIZE;
                  }
              } catch (err) {
                  console.warn("Could not fetch exam_summaries chunk for archive metadata lookup:", err);
              }
          }
      }
      
      const mapped = data.map((f: {name: string, created_at: string, metadata?: Record<string, unknown>}) => {
          let metadata: Record<string, unknown> | null = null;
          const fileName = f && typeof f.name === 'string' ? f.name : "";

          // Extract exam code from filename (e.g. "BO3PDS" from "BO3PDS_1788312182598.json" or "BO3PDS_meta_....json")
          const examCode = fileName.includes('_meta_')
              ? fileName.split('_meta_')[0].toUpperCase().trim()
              : fileName.split('_')[0].replace(/\.json$/i, '').toUpperCase().trim();

          if (fileName.includes('_meta_')) {
              try {
                  const parts = fileName.split('_meta_');
                  if (parts.length > 1) {
                      const cleanStr = parts[1].replace(/\.json$/i, '');
                      let b64 = "";
                      
                      // Check if it's the new format (where timestamp is separated by a dot, e.g. base64.timestamp)
                      if (cleanStr.includes('.')) {
                          const lastDotIdx = cleanStr.lastIndexOf('.');
                          b64 = cleanStr.substring(0, lastDotIdx);
                      } else {
                          // Old format (separated by underscore, e.g. base64_timestamp)
                          // The timestamp is always the last segment, so we split at the last underscore.
                          const lastUnderscoreIndex = cleanStr.lastIndexOf('_');
                          b64 = lastUnderscoreIndex !== -1 ? cleanStr.substring(0, lastUnderscoreIndex) : cleanStr;
                      }
                      
                      b64 = b64.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
                      b64 = b64.replace(/[^A-Za-z0-9+/=]/g, '').replace(/=+$/, '');
                      const rem = b64.length % 4;
                      if (rem === 2) b64 += '==';
                      else if (rem === 3) b64 += '=';
                      else if (rem === 1) b64 = b64.slice(0, -1);
                      
                      const byteString = atob(b64);
                      const decodedStr = decodeURIComponent(
                          Array.prototype.map.call(byteString, (c: string) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')
                      );
                      const parsed = JSON.parse(decodedStr);
                      let parsedAuthorId = parsed.a;
                      if (!parsedAuthorId || String(parsedAuthorId).trim() === '' || String(parsedAuthorId) === 'undefined' || String(parsedAuthorId) === 'null') {
                          parsedAuthorId = '';
                      } else {
                          // Restore hyphens if author UUID was compressed
                          const raw = String(parsedAuthorId).trim();
                          if (raw.length === 32 && !raw.includes('-')) {
                              parsedAuthorId = `${raw.slice(0, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}-${raw.slice(16, 20)}-${raw.slice(20)}`;
                          } else {
                              parsedAuthorId = raw;
                          }
                      }
                      
                      let parsedTc: string[] = [];
                      if (parsed.tc) {
                          if (Array.isArray(parsed.tc)) {
                              parsedTc = parsed.tc.filter(Boolean);
                          } else {
                              parsedTc = String(parsed.tc).split(',').map((item: string) => item.trim()).filter(Boolean);
                          }
                      }
                      
                      const hasAiAnalysis = !!(
                          parsed.ai === 1 || 
                          parsed.ai === true || 
                          parsed.hasAiAnalysis === true || 
                          String(parsed.ai) === '1' || 
                          parsed.has_ai_analysis === true
                      );
                      
                      metadata = {
                          school: parsed.s,
                          subject: parsed.su,
                          classLevel: parsed.c,
                          examType: parsed.t,
                          targetClasses: parsedTc,
                          date: parsed.d,
                          participantCount: parsed.p,
                          authorId: parsedAuthorId,
                          hasAiAnalysis
                      };
                  }
              } catch {
                  console.warn("Failed to parse metadata from filename:", fileName);
              }
          }

          // Merge & enrich with exam_summaries to always show complete, untruncated metadata
          if (examCode && summaryMap.has(examCode)) {
              const s = summaryMap.get(examCode);
              if (!metadata) {
                  metadata = {
                      school: s.school_name || "-",
                      subject: s.exam_subject || "-",
                      classLevel: s.class_level || "-",
                      examType: s.exam_type || "Umum",
                      targetClasses: [],
                      date: s.exam_date || f.created_at,
                      participantCount: typeof s.total_participants === 'number' ? s.total_participants : 0,
                      authorId: s.author_id || "",
                      hasAiAnalysis: false
                  };
              } else {
                  // Prefer the full, untruncated strings from SQL exam_summaries
                  if (s.school_name && (!metadata.school || s.school_name.length > String(metadata.school).length)) {
                      metadata.school = s.school_name;
                  }
                  if (s.exam_subject && (!metadata.subject || s.exam_subject.length > String(metadata.subject).length)) {
                      metadata.subject = s.exam_subject;
                  }
                  if (s.class_level && (!metadata.classLevel || s.class_level.length > String(metadata.classLevel).length)) {
                      metadata.classLevel = s.class_level;
                  }
                  if (s.exam_type && (!metadata.examType || s.exam_type.length > String(metadata.examType).length)) {
                      metadata.examType = s.exam_type;
                  }
                  if (!metadata.date && s.exam_date) metadata.date = s.exam_date;
                  if ((metadata.participantCount === undefined || metadata.participantCount === 0) && s.total_participants !== undefined) {
                      metadata.participantCount = s.total_participants;
                  }
                  if (!metadata.authorId && s.author_id) metadata.authorId = s.author_id;
              }
          }

          // Clean up targetClasses to remove accidental school name or classLevel duplicates
          if (metadata && Array.isArray(metadata.targetClasses)) {
              metadata.targetClasses = metadata.targetClasses.filter((tc: string) => {
                  if (!tc || typeof tc !== 'string') return false;
                  const cleanTc = tc.trim();
                  if (!cleanTc) return false;
                  if (metadata?.school && (String(metadata.school).toLowerCase().includes(cleanTc.toLowerCase()) || cleanTc.toLowerCase().includes(String(metadata.school).toLowerCase()))) {
                      return false;
                  }
                  if (metadata?.classLevel && cleanTc.toLowerCase() === String(metadata.classLevel).toLowerCase()) {
                      return false;
                  }
                  return true;
              });
          }
          
          return {
              name: fileName,
              created_at: f ? f.created_at as string : "",
              size: f ? ((f.metadata as {size?: number})?.size || 0) : 0,
              metadata
          };
      });

      // Always sort archives from newest date to oldest
      return mapped.sort((a, b) => {
          const parseTime = (val: unknown): number => {
              if (!val) return 0;
              const str = String(val).trim();
              if (!str || str === "-") return 0;
              const ymd = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
              if (ymd) {
                  const d = new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10));
                  return isNaN(d.getTime()) ? 0 : d.getTime();
              }
              const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
              if (dmy) {
                  const d = new Date(parseInt(dmy[3], 10), parseInt(dmy[2], 10) - 1, parseInt(dmy[1], 10));
                  return isNaN(d.getTime()) ? 0 : d.getTime();
              }
              const t = Date.parse(str);
              return isNaN(t) ? 0 : t;
          };

          const getTimestamp = (item: typeof a) => {
              if (item.metadata?.date) {
                  const t = parseTime(item.metadata.date);
                  if (t > 0) return t;
              }
              if (item.created_at) {
                  const t = parseTime(item.created_at);
                  if (t > 0) return t;
              }
              if (item.name) {
                  const match = item.name.match(/[._](\d{10,13})/);
                  if (match) {
                      const num = parseInt(match[1], 10);
                      const ts = num < 10000000000 ? num * 1000 : num;
                      if (!isNaN(ts) && ts > 0) return ts;
                  }
              }
              return 0;
          };
          return getTimestamp(b) - getTimestamp(a);
      });
   }

  async downloadArchive(path: string): Promise<Record<string, unknown>> {
      const { data, error } = await supabase.storage.from('archives').download(path);
      if (error) throw error;
      
      const text = await data.text();
      return JSON.parse(text);
  }

  async deleteArchive(filename: string): Promise<void> {
      const { error } = await supabase.storage.from('archives').remove([filename]);
      if (error) throw error;
      this.archivedExamCodesCache = null;
  }

  async updateAnalyticsData(examCode: string, updates: Partial<ExamSummary>): Promise<void> {
      await authService._verifyRole(['super_admin']);

      let updateError = null;
      let updateData = null;
      
      const { data, error } = await supabase
          .from('exam_summaries')
          .update(updates)
          .eq('exam_code', examCode)
          .select();
          
      if (error) {
          if (error.code === 'PGRST204' || error.message?.includes('Could not find')) {
              console.warn("Schema cache error in updateAnalyticsData, retrying without new columns...");
              const fallbackUpdates = { ...updates };
              delete fallbackUpdates.region;
              delete fallbackUpdates.exam_type;
              delete fallbackUpdates.class_level;
              delete fallbackUpdates.author_id;
              delete (fallbackUpdates as any).tier_stats;
              
              const { data: fallbackData, error: fallbackError } = await supabase
                  .from('exam_summaries')
                  .update(fallbackUpdates)
                  .eq('exam_code', examCode)
                  .select();
                  
              updateData = fallbackData;
              updateError = fallbackError;
          } else {
              updateError = error;
          }
      } else {
          updateData = data;
      }

      if (updateError) throw updateError;
      
      if (!updateData || updateData.length === 0) {
           throw new Error("Gagal memperbarui data. Data tidak ditemukan atau akun Super Admin Anda tidak memiliki izin RLS (Row Level Security) untuk mengedit data milik pengguna lain. Silakan hubungi teknisi untuk menambahkan kebijakan RLS.");
      }
  }
}

export const archiveService = new ArchiveService();
