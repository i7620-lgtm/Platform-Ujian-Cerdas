import React from "react";
import { createPortal } from "react-dom";
import type { Exam, TeacherProfile } from "../../../../types";
import {
  ChartBarIcon,
  ListBulletIcon,
  XMarkIcon,
  ExclamationTriangleIcon,
  ArrowPathIcon,
  ClockIcon,
} from "../../../Icons";

// Subcomponents
import { FinishedAnalysisTab } from "./FinishedAnalysisTab";
import { FinishedStudentsTab } from "./FinishedStudentsTab";
import { useFinishedExamModal } from "./useFinishedExamModal";

interface FinishedExamModalProps {
  exam: Exam;
  teacherProfile: TeacherProfile;
  onClose: () => void;
  onResultsUpdated?: () => void;
}

export const FinishedExamModal: React.FC<FinishedExamModalProps> = ({
  exam,
  teacherProfile,
  onClose,
  onResultsUpdated,
}) => {
  const {
    displayExam,
    results,
    isLoading,
    isSilentRefreshing,
    drainState,
    activeTab,
    selectedClass,
    expandedStudent,
    ungradedCount,
    totalStudents,
    averageScore,
    highestScore,
    lowestScore,
    averageCompletionTime,
    uniqueClasses,
    filteredResults,
    categoryStats,
    levelStats,
    questionTypeStats,
    questionStats,
    olympiadMedalDistribution,
    setActiveTab,
    setSelectedClass,
    fetchData,
    handleUpdateKey,
    handleDeleteResult,
    getCalculatedStats,
    formatDuration,
    checkAnswerStatus,
    toggleStudent,
    rateQuestion,
    gradingStates,
    consumeGradedChanges,
  } = useFinishedExamModal({ exam, teacherProfile, isOpen: true });

  const handleCloseModal = () => {
    if (consumeGradedChanges()) {
      onResultsUpdated?.();
    }
    onClose();
  };

  const remainingMin = Math.floor(drainState.coolingDownRemainingSec / 60);
  const remainingSec = drainState.coolingDownRemainingSec % 60;
  const coolingCountdownText =
    drainState.coolingDownRemainingSec > 0
      ? remainingMin > 0
        ? `${remainingMin} menit ${remainingSec} detik`
        : `${remainingSec} detik`
      : null;

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
      <div className="bg-white dark:bg-slate-800 rounded-[2rem] shadow-2xl w-full max-w-full h-[85vh] flex flex-col overflow-hidden border border-white dark:border-slate-700 relative">
        <div className="p-6 border-b border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row justify-between items-start sm:items-center bg-white dark:bg-slate-800 sticky top-0 z-10 gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-black text-slate-800 dark:text-white tracking-tight font-sans">
              Analisis Hasil Ujian
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {displayExam.config.subject} ·{" "}
              <span className="font-code slashed-zero">{displayExam.code}</span>
              {displayExam.authorSchool ? ` · ${displayExam.authorSchool}` : ""}
              {!isLoading && (
                <>
                  {" · "}
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {drainState.completedCount} Selesai Dinilai
                  </span>
                  {drainState.pendingCount > 0 && (
                    <>
                      {" · "}
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        {drainState.pendingCount} Menunggu Sinkronisasi
                      </span>
                    </>
                  )}
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fetchData(displayExam.code, { silent: true })}
              disabled={isLoading || isSilentRefreshing}
              className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-600 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
              title="Segarkan data nilai terbaru dari server"
            >
              <ArrowPathIcon className={`w-4 h-4 shrink-0 ${isSilentRefreshing ? "animate-spin text-indigo-600 dark:text-indigo-400" : ""}`} />
              <span>{isSilentRefreshing ? "Menyegarkan..." : "Segarkan"}</span>
            </button>
            <div className="bg-slate-100 dark:bg-slate-700 p-1 rounded-xl flex">
              <button
                onClick={() => setActiveTab("ANALYSIS")}
                className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${activeTab === "ANALYSIS" ? "bg-white dark:bg-slate-600 shadow text-slate-800 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}
              >
                <ChartBarIcon className="w-4 h-4" />
                <span className="hidden sm:inline">Analisis Soal</span>
              </button>
              <button
                onClick={() => setActiveTab("STUDENTS")}
                className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${activeTab === "STUDENTS" ? "bg-white dark:bg-slate-600 shadow text-slate-800 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"}`}
              >
                <ListBulletIcon className="w-4 h-4" />
                <span className="hidden sm:inline">Rekap Siswa</span>
              </button>
            </div>
            <button
              onClick={handleCloseModal}
              aria-label="Tutup modal hasil ujian"
              className="p-2.5 bg-slate-50 dark:bg-slate-700 text-slate-400 dark:text-slate-300 rounded-xl hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/30 dark:hover:text-rose-400 transition-all cursor-pointer"
            >
              <XMarkIcon className="w-6 h-6" />
            </button>
          </div>
        </div>

        {drainState.shouldShowPostExamWaitingBanner && !isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="bg-indigo-50/90 dark:bg-indigo-950/40 px-6 py-3.5 border-b border-indigo-200/80 dark:border-indigo-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start sm:items-center gap-3">
              <ClockIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
                  {drainState.isWithinCoolingDownWindow
                    ? "Masa Pengumpulan & Penilaian Akhir (Tunggu 1–3 Menit)"
                    : "Sebagian Perangkat Siswa Masih Dalam Antrean Sinkronisasi"}
                </p>
                <p className="text-xs text-indigo-900/85 dark:text-indigo-200/85 tabular-nums leading-relaxed">
                  {drainState.pendingCount > 0
                    ? `Saat ini ${drainState.completedCount} siswa sudah selesai dinilai dan ${drainState.pendingCount} siswa masih berstatus belum final (perangkat sedang mengantre mengirim jawaban akhir). `
                    : `Ujian baru saja berakhir. Perangkat siswa yang mengalami antrean jaringan mungkin masih mengirim jawaban akhir. `}
                  Mohon tunggu sebentar sebelum mengunduh Excel atau mengarsipkan ujian.
                  {coolingCountdownText ? ` Pembaruan otomatis aktif (~${coolingCountdownText} lagi).` : ""}
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap shrink-0 tabular-nums">
              {drainState.shouldAutoRefreshResults ? "Auto-cek tiap 15 dtk" : "Klik Segarkan untuk cek"}
            </span>
          </div>
        )}

        {ungradedCount > 0 && (
          <div className="bg-yellow-50 dark:bg-yellow-900/30 px-6 py-3 border-b border-yellow-100 dark:border-yellow-800 flex items-center gap-4 animate-slide-in-up">
            <ExclamationTriangleIcon className="w-5 h-5 text-yellow-600 dark:text-yellow-400 shrink-0" />
            <p className="text-xs font-bold text-yellow-800 dark:text-yellow-200">
              Peringatan: Terdapat {ungradedCount} siswa dengan jawaban Esai /
              Isian Singkat yang belum dinilai manual. Mohon periksa dan beri
              nilai sebelum finalisasi.
            </p>
          </div>
        )}

        <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-50/50 dark:bg-slate-900/50">
          {isLoading ? (
            <div className="flex items-center justify-center h-full text-slate-400 dark:text-slate-500 font-bold">
              Memuat data...
            </div>
          ) : activeTab === "ANALYSIS" ? (
            <FinishedAnalysisTab
              displayExam={displayExam}
              results={results}
              averageScore={averageScore}
              highestScore={highestScore}
              lowestScore={lowestScore}
              totalStudents={totalStudents}
              averageCompletionTime={averageCompletionTime}
              formatDuration={formatDuration}
              categoryStats={categoryStats}
              levelStats={levelStats}
              questionTypeStats={questionTypeStats}
              questionStats={questionStats}
              handleUpdateKey={handleUpdateKey}
              olympiadMedalDistribution={olympiadMedalDistribution}
              onRetryLoadQuestions={() => fetchData(displayExam.code)}
              isRefreshingQuestions={isLoading || isSilentRefreshing}
            />
          ) : (
            <FinishedStudentsTab
              displayExam={displayExam}
              results={results}
              filteredResults={filteredResults}
              uniqueClasses={uniqueClasses}
              selectedClass={selectedClass}
              setSelectedClass={setSelectedClass}
              expandedStudent={expandedStudent}
              toggleStudent={toggleStudent}
              rateQuestion={rateQuestion}
              gradingStates={gradingStates}
              handleDeleteResult={handleDeleteResult}
              getCalculatedStats={getCalculatedStats}
              formatDuration={formatDuration}
              checkAnswerStatus={checkAnswerStatus}
              drainState={drainState}
              onRetryLoadQuestions={() => fetchData(displayExam.code)}
              isRefreshingQuestions={isLoading || isSilentRefreshing}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};

