import React, { useEffect, useMemo } from "react";
import type { ArchiveTab, Exam, IndonesianTimezone, Result } from "../../../types";
import { formatIndonesianDisplayDate } from "../../../utils/timezoneUtils";
import { PrintGeneralReport } from "./print/PrintGeneralReport";
import { PrintItemDifficulty } from "./print/PrintItemDifficulty";
import { PrintQuestionBank } from "./print/PrintQuestionBank";
import { PrintAIAnalysis } from "./print/PrintAIAnalysis";
import { PrintStudentsRecap } from "./print/PrintStudentsRecap";
import {
  PrintClassAnalysisTable,
  type ClassAnalysisPrintItem,
} from "./print/PrintClassAnalysisTable";
import {
  isStudentSubmissionBlank,
  resolveArchivePrintBundles,
  resolveArchivePrintTabMeta,
  resolveParticipantSchoolLabel,
  type ArchivePrintConfig,
  type ArchiveStatsSnapshot,
  type StudentStatsMap,
} from "./archivePrintUtils";

export interface ArchivePrintLayoutProps {
  activeTab: ArchiveTab;
  exam: Exam;
  allResults: Result[];
  filteredResults: Result[];
  selectedSchool: string;
  selectedClass: string;
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  totalStudents: number;
  averageCompletionTime: number;
  categoryStats: { name: string; percentage: number }[];
  levelStats: { name: string; percentage: number }[];
  questionTypeStats: { type: string; typeName: string; percentage: number }[];
  uniqueSchools: string[];
  questionAnalysisData: {
    id: string;
    correctRate: number;
    options?: string[];
    distribution: Record<string, number>;
  }[];
  classAnalysisData: ClassAnalysisPrintItem[];
  ai_analyses?: Record<string, string>;
  aiAnalysisResult?: string | null;
  activeAiSubTab?: string;
  studentStatsMap?: StudentStatsMap;
  printConfig?: ArchivePrintConfig;
  onReady?: () => void;
}

const FormalArchiveHeader: React.FC<{
  kickerTitle: string;
  subject: string;
  subtitle: string;
  filterLabel: string;
  examCode: string;
  examDate?: string | number;
  examTimezone?: IndonesianTimezone;
  organizerSchool?: string;
  participantSchool?: string;
  schoolLabel?: string;
  scopeTag?: string;
}> = ({
  kickerTitle,
  subject,
  subtitle,
  filterLabel,
  examCode,
  examDate,
  examTimezone = "WIB",
  organizerSchool,
  participantSchool,
  schoolLabel,
  scopeTag,
}) => {
  const displayOrganizer = organizerSchool || schoolLabel || "-";
  const displayParticipant = participantSchool || schoolLabel || "-";

  return (
    <div className="border-b-2 border-slate-900 pb-3 mb-5">
      <div className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <p className="text-[9pt] font-bold uppercase tracking-widest text-indigo-700 mb-0.5">
            {kickerTitle}
          </p>
          <h1 className="text-xl font-black uppercase tracking-tight text-slate-900 m-0">
            {subject}
          </h1>
          <p className="text-[8.5pt] text-slate-600 mt-0.5">{subtitle}</p>
        </div>
        <div className="text-right text-[8.5pt] text-slate-600 space-y-0.5">
          <p className="font-bold text-slate-800 uppercase">
            {scopeTag || "Arsip Ujian"}
          </p>
          <p>
            Filter: <span className="font-semibold text-slate-800">{filterLabel}</span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 pt-2 border-t border-slate-200 text-[8.5pt] font-semibold text-slate-700">
        <span>
          KODE UJIAN:{" "}
          <span className="font-code slashed-zero text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
            {examCode}
          </span>
        </span>
        <span>
          TANGGAL:{" "}
          {examDate
            ? formatIndonesianDisplayDate(examDate, examTimezone, {
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
              }) || "-"
            : "-"}
        </span>
        <span>SEKOLAH PENYELENGGARA: {displayOrganizer}</span>
        <span>SEKOLAH PESERTA: {displayParticipant}</span>
      </div>
    </div>
  );
};

export const ArchivePrintLayout: React.FC<ArchivePrintLayoutProps> = ({
  activeTab,
  exam,
  allResults,
  filteredResults,
  selectedSchool,
  selectedClass,
  averageScore,
  highestScore,
  lowestScore,
  totalStudents,
  averageCompletionTime,
  categoryStats,
  levelStats,
  questionTypeStats,
  uniqueSchools,
  questionAnalysisData,
  classAnalysisData,
  ai_analyses,
  aiAnalysisResult,
  activeAiSubTab,
  studentStatsMap,
  printConfig,
  onReady,
}) => {
  const currentSnapshot = useMemo<ArchiveStatsSnapshot>(() => {
    const presentSchools = new Set(
      filteredResults.map((r) => r.student.schoolName || "Tanpa Sekolah"),
    );
    const orderedSchools = uniqueSchools.filter((s) => presentSchools.has(s));
    presentSchools.forEach((s) => {
      if (!orderedSchools.includes(s)) orderedSchools.push(s);
    });

    const unattemptedStudents = filteredResults.filter((r) =>
      isStudentSubmissionBlank(r, exam.questions),
    ).length;
    const activeStudents = Math.max(0, filteredResults.length - unattemptedStudents);

    return {
      averageScore,
      highestScore,
      lowestScore,
      totalStudents,
      activeStudents,
      unattemptedStudents,
      averageCompletionTime,
      categoryStats,
      levelStats,
      questionTypeStats,
      uniqueSchools: orderedSchools,
      questionAnalysisData,
      classAnalysisData,
    };
  }, [
    exam.questions,
    filteredResults,
    uniqueSchools,
    averageScore,
    highestScore,
    lowestScore,
    totalStudents,
    averageCompletionTime,
    categoryStats,
    levelStats,
    questionTypeStats,
    questionAnalysisData,
    classAnalysisData,
  ]);

  const plan = useMemo(
    () =>
      resolveArchivePrintBundles({
        exam,
        allResults,
        filteredResults,
        selectedSchool,
        selectedClass,
        uniqueSchools,
        activeTab,
        activeAiSubTab,
        aiAnalyses: ai_analyses,
        aiAnalysisResult,
        studentStatsMap,
        config: printConfig,
        currentSnapshot,
      }),
    [
      exam,
      allResults,
      filteredResults,
      selectedSchool,
      selectedClass,
      uniqueSchools,
      activeTab,
      activeAiSubTab,
      ai_analyses,
      aiAnalysisResult,
      studentStatsMap,
      printConfig,
      currentSnapshot,
    ],
  );

  const bundleSignature = plan.bundles.map((b) => b.key).join("|");

  useEffect(() => {
    onReady?.();
  }, [
    onReady,
    activeTab,
    selectedSchool,
    selectedClass,
    activeAiSubTab,
    bundleSignature,
    plan.activeSectionCount,
  ]);

  const detailMeta = resolveArchivePrintTabMeta("DETAIL");

  const showSectionBanner = plan.activeSectionCount > 1;
  const { effectiveSections } = plan;

  const sectionOrder = useMemo(() => {
    let seq = 0;
    return {
      analysis: effectiveSections.analysis ? ++seq : 0,
      classAnalysis: effectiveSections.classAnalysis ? ++seq : 0,
      aiAnalysis: effectiveSections.aiAnalysis ? ++seq : 0,
      students: effectiveSections.students ? ++seq : 0,
    };
  }, [effectiveSections]);

  // Kasus khusus: hanya mencetak Detail Ujian & Bank Soal saja
  if (plan.isDetailOnly) {
    const firstBundle = plan.bundles[0];
    const scopedResults =
      firstBundle?.results && firstBundle.results.length > 0
        ? firstBundle.results
        : allResults;
    const participantLabel = resolveParticipantSchoolLabel(exam, scopedResults);
    return (
      <div className="text-slate-900 bg-white font-sans p-2 sm:p-4">
        <FormalArchiveHeader
          kickerTitle={detailMeta.title}
          subject={exam.config.subject}
          subtitle={detailMeta.subtitle}
          filterLabel={firstBundle?.filterLabel || "Naskah Ujian"}
          examCode={exam.code}
          examDate={exam.config.date}
          examTimezone={exam.config.timezone || "WIB"}
          organizerSchool={exam.authorSchool || "-"}
          participantSchool={participantLabel}
        />
        <PrintQuestionBank exam={exam} results={scopedResults} showConfigSummary={true} />
      </div>
    );
  }

  const renderSectionBanner = (seqNo: number, label: string, filterLabel: string) =>
    showSectionBanner ? (
      <div className="mb-3 pb-1 border-b border-slate-300 flex items-center justify-between break-after-avoid">
        <span className="text-[8.5pt] font-black uppercase tracking-wider text-indigo-700">
          Bagian {seqNo} · {label}
        </span>
        <span className="text-[8pt] text-slate-500">{filterLabel}</span>
      </div>
    ) : null;

  return (
    <div className="text-slate-900 bg-white font-sans p-2 sm:p-4">
      {plan.bundles.map((bundle, bundleIndex) => {
        const participantLabel = resolveParticipantSchoolLabel(
          exam,
          bundle.results.length > 0 ? bundle.results : allResults,
        );
        return (
          <div
            key={bundle.key}
            className={bundleIndex > 0 ? "break-before-page pt-2" : ""}
          >
            <FormalArchiveHeader
              kickerTitle={bundle.title}
              subject={exam.config.subject}
              subtitle={bundle.subtitle}
              filterLabel={bundle.filterLabel}
              examCode={exam.code}
              examDate={exam.config.date}
          examTimezone={exam.config.timezone || "WIB"}
              organizerSchool={exam.authorSchool || "-"}
              participantSchool={participantLabel}
              scopeTag={
                plan.isMultiBundle
                  ? `Paket ${bundleIndex + 1} / ${plan.bundles.length}`
                  : "Arsip Ujian"
              }
            />

            <div className="space-y-8">
              {/* 1. Ringkasan Statistik & Analisis Soal */}
              {effectiveSections.analysis && (
                <section data-print-section="analysis">
                  {renderSectionBanner(
                    sectionOrder.analysis,
                    "Analisis Soal & Statistik Ujian",
                    bundle.filterLabel,
                  )}
                  <div className="space-y-6">
                    <PrintGeneralReport
                      averageScore={bundle.stats.averageScore}
                      highestScore={bundle.stats.highestScore}
                      lowestScore={bundle.stats.lowestScore}
                      totalStudents={bundle.stats.totalStudents}
                      activeStudents={bundle.stats.activeStudents}
                      unattemptedStudents={bundle.stats.unattemptedStudents}
                      averageCompletionTime={bundle.stats.averageCompletionTime}
                      categoryStats={bundle.stats.categoryStats}
                      levelStats={bundle.stats.levelStats}
                      questionTypeStats={bundle.stats.questionTypeStats}
                      uniqueSchools={bundle.stats.uniqueSchools}
                      results={bundle.results}
                      exam={exam}
                    />
                    <PrintItemDifficulty
                      exam={exam}
                      results={bundle.results}
                      questionAnalysisData={bundle.stats.questionAnalysisData}
                    />
                  </div>
                </section>
              )}

              {/* 2. Analisis Perbandingan Kelas */}
              {effectiveSections.classAnalysis && (
                <section data-print-section="classAnalysis">
                  {renderSectionBanner(
                    sectionOrder.classAnalysis,
                    "Analisis Perbandingan Kelas",
                    bundle.filterLabel,
                  )}
                  <PrintClassAnalysisTable
                    exam={exam}
                    classAnalysisData={bundle.stats.classAnalysisData}
                    selectedSchool={bundle.selectedSchoolFilter}
                  />
                </section>
              )}

              {/* 3. Analisis Lanjutan AI */}
              {effectiveSections.aiAnalysis && (
                <section data-print-section="aiAnalysis">
                  {renderSectionBanner(
                    sectionOrder.aiAnalysis,
                    "Analisis Lanjutan AI",
                    bundle.filterLabel,
                  )}
                  {bundle.aiReports.length > 0 ? (
                    <div className="space-y-6">
                      {bundle.aiReports.map((aiItem, aiIdx) => (
                        <div
                          key={aiItem.subTabKey}
                          className={aiIdx > 0 ? "break-before-page pt-2" : ""}
                        >
                          <PrintAIAnalysis
                            title={aiItem.title}
                            badge={aiItem.badge}
                            isOverall={aiItem.isOverall}
                            content={aiItem.content}
                            results={aiItem.scopedResults}
                            exam={exam}
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-5 border border-slate-300 rounded-lg text-center text-xs text-slate-500">
                      Belum ada laporan Analisis AI yang tersimpan untuk cakupan{" "}
                      <span className="font-semibold text-slate-700">
                        {bundle.filterLabel}
                      </span>
                      .
                    </div>
                  )}
                </section>
              )}

              {/* 4. Rekap Nilai & Hasil Siswa */}
              {effectiveSections.students && (
                <section
                  data-print-section="students"
                  className={showSectionBanner ? "break-before-page pt-2" : ""}
                >
                  {renderSectionBanner(
                    sectionOrder.students,
                    "Rekap Nilai & Hasil Siswa",
                    bundle.filterLabel,
                  )}
                  <PrintStudentsRecap
                    exam={exam}
                    results={bundle.results}
                    uniqueSchools={
                      bundle.stats.uniqueSchools.length > 0
                        ? bundle.stats.uniqueSchools
                        : uniqueSchools
                    }
                    selectedSchool={bundle.selectedSchoolFilter}
                    studentStatsMap={studentStatsMap}
                  />
                </section>
              )}
            </div>
          </div>
        );
      })}

      {/* 5. Lampiran Detail Ujian & Bank Soal (dicetak sekali di bagian akhir saat mode multi-bagian) */}
      {plan.includeDetailAppendix && (
        <section data-print-section="detail" className="break-before-page pt-2">
          <FormalArchiveHeader
            kickerTitle={`Lampiran · ${detailMeta.title}`}
            subject={exam.config.subject}
            subtitle={detailMeta.subtitle}
            filterLabel="Berlaku untuk Seluruh Peserta Ujian"
            examCode={exam.code}
            examDate={exam.config.date}
          examTimezone={exam.config.timezone || "WIB"}
            organizerSchool={exam.authorSchool || "-"}
            participantSchool={resolveParticipantSchoolLabel(exam, allResults)}
            scopeTag="Lampiran Ujian"
          />
          <PrintQuestionBank exam={exam} results={allResults} showConfigSummary={true} />
        </section>
      )}
    </div>
  );
};
