import React, { useEffect, useMemo } from "react";
import type { ArchiveTab, Exam, Result } from "../../../types";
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
  resolveActiveAiSubTabContext,
  resolveArchivePrintTabMeta,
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
  studentStatsMap?: Map<
    string,
    { correct: number; wrong: number; empty: number; score: number; duration: number }
  >;
  onReady?: () => void;
}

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
  onReady,
}) => {
  const tabMeta = useMemo(() => resolveArchivePrintTabMeta(activeTab), [activeTab]);

  const filteredUniqueSchools = useMemo(() => {
    const present = new Set(
      filteredResults.map((r) => r.student.schoolName || "Tanpa Sekolah"),
    );
    const ordered = uniqueSchools.filter((s) => present.has(s));
    present.forEach((s) => {
      if (!ordered.includes(s)) ordered.push(s);
    });
    return ordered;
  }, [filteredResults, uniqueSchools]);

  const aiContext = useMemo(
    () =>
      resolveActiveAiSubTabContext({
        aiAnalyses: ai_analyses,
        aiAnalysisResult,
        activeAiSubTab,
        selectedSchool,
        selectedClass,
        allResults,
        filteredResults,
        authorSchool: exam.authorSchool,
        uniqueSchoolsCount: uniqueSchools.length,
      }),
    [
      ai_analyses,
      aiAnalysisResult,
      activeAiSubTab,
      selectedSchool,
      selectedClass,
      allResults,
      filteredResults,
      exam.authorSchool,
      uniqueSchools.length,
    ],
  );

  useEffect(() => {
    onReady?.();
  }, [onReady, activeTab, selectedSchool, selectedClass, aiContext.subTabKey]);

  const filterSummaryParts: string[] = [];
  if (selectedSchool !== "ALL") {
    filterSummaryParts.push(`Sekolah: ${selectedSchool}`);
  }
  if (selectedClass !== "ALL") {
    filterSummaryParts.push(`Kelas: ${selectedClass}`);
  }
  const filterLabel =
    filterSummaryParts.length > 0
      ? filterSummaryParts.join(" • ")
      : "Semua Sekolah & Kelas";

  return (
    <div className="text-slate-900 bg-white font-sans p-2 sm:p-4">
      {/* Formal Archive Header */}
      <div className="border-b-2 border-slate-900 pb-3 mb-5">
        <div className="flex flex-wrap justify-between items-start gap-3">
          <div>
            <p className="text-[9pt] font-bold uppercase tracking-widest text-indigo-700 mb-0.5">
              {tabMeta.title}
            </p>
            <h1 className="text-xl font-black uppercase tracking-tight text-slate-900 m-0">
              {exam.config.subject}
            </h1>
            <p className="text-[8.5pt] text-slate-600 mt-0.5">{tabMeta.subtitle}</p>
          </div>
          <div className="text-right text-[8.5pt] text-slate-600 space-y-0.5">
            <p className="font-bold text-slate-800 uppercase">Arsip Ujian</p>
            <p>
              Filter: <span className="font-semibold text-slate-800">{filterLabel}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 pt-2 border-t border-slate-200 text-[8.5pt] font-semibold text-slate-700">
          <span>
            KODE UJIAN:{" "}
            <span className="font-code slashed-zero text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
              {exam.code}
            </span>
          </span>
          <span>
            TANGGAL:{" "}
            {exam.config.date
              ? new Date(exam.config.date).toLocaleDateString("id-ID", {
                  weekday: "long",
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })
              : "-"}
          </span>
          <span>SEKOLAH: {exam.authorSchool || "-"}</span>
        </div>
      </div>

      {/* Tab-scoped Printable Content */}
      {activeTab === "DETAIL" && <PrintQuestionBank exam={exam} />}

      {activeTab === "STUDENTS" && (
        <PrintStudentsRecap
          exam={exam}
          results={filteredResults}
          uniqueSchools={uniqueSchools}
          selectedSchool={selectedSchool}
          studentStatsMap={studentStatsMap}
        />
      )}

      {activeTab === "ANALYSIS" && (
        <div className="space-y-6">
          <PrintGeneralReport
            averageScore={averageScore}
            highestScore={highestScore}
            lowestScore={lowestScore}
            totalStudents={totalStudents}
            averageCompletionTime={averageCompletionTime}
            categoryStats={categoryStats}
            levelStats={levelStats}
            questionTypeStats={questionTypeStats}
            uniqueSchools={filteredUniqueSchools}
            results={filteredResults}
            exam={exam}
          />
          <PrintItemDifficulty
            exam={exam}
            results={filteredResults}
            questionAnalysisData={questionAnalysisData}
          />
        </div>
      )}

      {activeTab === "CLASS_ANALYSIS" && (
        <PrintClassAnalysisTable
          exam={exam}
          classAnalysisData={classAnalysisData}
          selectedSchool={selectedSchool}
        />
      )}

      {activeTab === "AI_ANALYSIS" && (
        <>
          {aiContext.hasAnalysis ? (
            <PrintAIAnalysis
              title={aiContext.title}
              badge={aiContext.badge}
              isOverall={aiContext.subTabKey === "OVERALL"}
              content={aiContext.content}
              results={aiContext.scopedResults}
              exam={exam}
            />
          ) : (
            <div className="p-6 border border-slate-300 rounded-lg text-center text-xs text-slate-500">
              Belum ada laporan Analisis AI untuk filter atau sub-tab yang sedang dibuka.
            </div>
          )}
        </>
      )}
    </div>
  );
};
