import React from "react";
import type { Exam, ArchiveTab } from "../../../types";
import {
  PencilIcon,
  CloudArrowUpIcon,
  PrinterIcon,
  TableCellsIcon,
  DocumentDuplicateIcon,
  SparklesIcon,
} from "../../Icons";
import { ArrowLeft, Download, FileText } from "lucide-react";
import { MobileInfoModalButton } from "../../ui/MobileInfoModalButton";

interface ArchiveHeaderActionsProps {
  exam: Exam;
  sourceType: "LOCAL" | "CLOUD" | null;
  currentCloudFilename: string | null;
  isNoAuthor: boolean;
  isLoadingCloud: boolean;
  onReset: () => void;
  onEditMetadata: () => void;
  onPrint: () => void;
  onDownloadPDF: () => void;
  onDownloadExcel: () => void;
  onReuseExam: (exam: Exam) => void;
  onUploadToCloud?: () => Promise<void> | void;
  onDownloadJSON?: () => void;
  onReclaimArchive?: () => Promise<void> | void;
  activeTab: ArchiveTab;
  setActiveTab: (tab: ArchiveTab) => void;
  totalStudents: number;
  isGeneratingAI?: boolean;
  aiProgressMessage?: string;
  onGenerateAI?: () => void;
  hasAiAnalysis?: boolean;
}

export const ArchiveHeaderActions: React.FC<ArchiveHeaderActionsProps> = ({
  exam,
  sourceType,
  currentCloudFilename,
  isNoAuthor,
  isLoadingCloud,
  onReset,
  onEditMetadata,
  onPrint,
  onDownloadPDF,
  onDownloadExcel,
  onReuseExam,
  onUploadToCloud,
  onDownloadJSON,
  onReclaimArchive,
  activeTab,
  setActiveTab,
  totalStudents,
  isGeneratingAI,
  aiProgressMessage,
  onGenerateAI,
  hasAiAnalysis,
}) => {
  const formattedArchiveDate = exam.createdAt
    ? new Date(exam.createdAt).toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Tanggal tidak diketahui";

  return (
    <div className="p-4 sm:p-6 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-2xl shadow-sm print:hidden">
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <div className="w-full xl:w-auto min-w-0">
          <div className="flex items-start sm:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2 min-w-0">
                <span className="truncate">
                  <span className="hidden sm:inline">Pratinjau Arsip: </span>
                  <span className="text-indigo-600 dark:text-indigo-400">
                    {exam.config.subject}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onEditMetadata}
                  aria-label="Edit informasi arsip"
                  className="p-1.5 text-slate-400 hover:text-indigo-600 transition-colors shrink-0"
                  title="Edit Info"
                >
                  <PencilIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </h2>
              {sourceType === "LOCAL" && (
                <span className="px-2 py-0.5 bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-slate-300 rounded text-[10px] font-bold uppercase border border-gray-200 dark:border-slate-600">
                  Local File
                </span>
              )}
              {sourceType === "CLOUD" && (
                <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-300 rounded text-[10px] font-bold uppercase border border-blue-100 dark:border-blue-800">
                  Cloud Storage
                </span>
              )}
            </div>

            <MobileInfoModalButton
              title={`Arsip: ${exam.config.subject}`}
              description="Rincian identitas arsip ujian yang sedang dibuka."
              items={[
                `Kode Ujian: ${exam.code}`,
                `Diarsipkan: ${formattedArchiveDate}`,
                `Sekolah: ${exam.authorSchool || "-"}`,
                `Author ID: ${exam.authorId || "NONE"}`,
                sourceType === "CLOUD" && currentCloudFilename
                  ? `Berkas Cloud: ${currentCloudFilename}`
                  : "Sumber: Berkas Lokal",
              ]}
            />
          </div>

          <p className="hidden sm:block text-sm text-slate-500 dark:text-slate-400 mt-1 font-code slashed-zero">
            {exam.code} • Diarsipkan pada {formattedArchiveDate}
            {exam.authorSchool ? ` • ${exam.authorSchool}` : ""} • ID:{" "}
            {exam.authorId ? `"${exam.authorId}"` : "NONE"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full xl:w-auto xl:justify-end">
          <button
            type="button"
            onClick={onReset}
            aria-label="Kembali dan muat arsip lain"
            title="Muat Arsip Lain"
            className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-slate-200 dark:hover:bg-slate-600 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 sm:hidden" />
            <span className="hidden sm:inline">Muat Lain</span>
          </button>

          {sourceType === "LOCAL" && onUploadToCloud && (
            <button
              type="button"
              onClick={() => onUploadToCloud()}
              disabled={isLoadingCloud}
              aria-label="Simpan arsip ke Cloud"
              title="Simpan ke Cloud"
              className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-emerald-600 text-white text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-emerald-700 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoadingCloud ? (
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              ) : (
                <CloudArrowUpIcon className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">Simpan ke Cloud</span>
            </button>
          )}

          {onDownloadJSON && (
            <button
              type="button"
              onClick={onDownloadJSON}
              aria-label="Unduh Arsip JSON"
              className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-white transition-all border border-slate-200 dark:border-slate-600 flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              title="Unduh file JSON terbaru (dengan hasil AI)"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Unduh Arsip JSON</span>
            </button>
          )}

          <button
            type="button"
            onClick={onPrint}
            aria-label="Cetak Arsip"
            title="Print Arsip"
            className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-white transition-all border border-slate-200 dark:border-slate-600 flex items-center justify-center gap-2 shadow-sm cursor-pointer"
          >
            <PrinterIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Print Arsip</span>
          </button>
          <button
            type="button"
            onClick={onDownloadPDF}
            aria-label="Unduh Soal PDF"
            className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-white transition-all border border-slate-200 dark:border-slate-600 flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            title="Pratinjau & Cetak Naskah Soal (PDF)"
          >
            <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <span className="hidden sm:inline">SOAL PDF</span>
          </button>
          <button
            type="button"
            onClick={onDownloadExcel}
            aria-label="Unduh Data Excel"
            title="Excel Data"
            className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-800 dark:hover:text-white transition-all border border-slate-200 dark:border-slate-600 flex items-center justify-center gap-2 shadow-sm cursor-pointer"
          >
            <TableCellsIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Excel Data</span>
          </button>
          <button
            type="button"
            onClick={() => onReuseExam(exam)}
            aria-label="Duplikasi Soal"
            className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-indigo-600 dark:bg-indigo-600 text-white text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-indigo-700 dark:hover:bg-indigo-700 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            title="Duplikasi Soal"
          >
            <DocumentDuplicateIcon className="w-4 h-4" />
            <span className="hidden sm:inline">Duplikasi Soal</span>
          </button>

          {isNoAuthor && onReclaimArchive && (
            <button
              type="button"
              onClick={onReclaimArchive}
              disabled={isLoadingCloud}
              aria-label="Klaim Arsip"
              title="Klaim Arsip"
              className="min-h-[40px] min-w-[40px] px-3 sm:px-4 py-2 bg-rose-500 text-white text-xs font-bold uppercase rounded-xl sm:rounded-lg hover:bg-rose-600 transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoadingCloud ? (
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              ) : (
                <CloudArrowUpIcon className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">Klaim Arsip</span>
            </button>
          )}
        </div>
      </div>
      <div className="mt-4 sm:mt-6 pt-3 sm:pt-4 border-t border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 sm:gap-4">
        <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar">
          {(
            (hasAiAnalysis ? ["DETAIL", "STUDENTS", "ANALYSIS", "CLASS_ANALYSIS", "AI_ANALYSIS"] : ["DETAIL", "STUDENTS", "ANALYSIS", "CLASS_ANALYSIS"]) as ArchiveTab[]
          ).map((tab) => {
            const label =
              tab === "DETAIL"
                ? "Detail Ujian"
                : tab === "STUDENTS"
                  ? `Rekap Siswa (${totalStudents})`
                  : tab === "ANALYSIS"
                    ? "Analisis Soal"
                    : tab === "CLASS_ANALYSIS"
                      ? "Analisis Kelas"
                      : "Analisis AI";
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${activeTab === tab ? "bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300" : "text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700"}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        {(activeTab === "CLASS_ANALYSIS" || activeTab === "AI_ANALYSIS") && onGenerateAI && (
          <button
            type="button"
            onClick={onGenerateAI}
            className="min-h-[40px] flex-shrink-0 px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-xs sm:text-sm font-bold rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
          >
            <SparklesIcon className="w-4 h-4 text-amber-300" />
            <span>Prompt & Impor</span>
          </button>
        )}
      </div>

      {isGeneratingAI && (
        <div className="mt-4 p-3.5 bg-gradient-to-r from-indigo-50/80 via-purple-50/80 to-amber-50/80 dark:from-slate-700/60 dark:via-slate-700/60 dark:to-slate-700/60 border border-indigo-100 dark:border-indigo-900/40 rounded-xl flex items-center justify-between gap-4 animate-fade-in shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin flex-shrink-0" />
            <div>
              <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                {aiProgressMessage || "Memproses analisis hasil belajar..."}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pemrosesan hybrid non-blocking di latar belakang tanpa membebani perangkat
              </p>
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/70 dark:bg-slate-800/70 border border-indigo-100 dark:border-indigo-900/50 text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
            <SparklesIcon className="w-3.5 h-3.5 animate-pulse" />
            <span>AI Hybrid</span>
          </div>
        </div>
      )}
    </div>
  );
};
