import React, { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useArchiveViewerLogic } from "./useArchiveViewerLogic";
import type {
  ArchiveViewerProps,
  Exam,
} from "../../../types";
import { storageService } from "../../../services/storage";
import { ExclamationTriangleIcon } from "../../Icons";
import { MobileInfoModalButton } from "../../ui/MobileInfoModalButton";

// Subcomponents
import { ArchiveSavedList } from "../archive/ArchiveSavedList";
import { ArchiveFileUploader } from "../archive/ArchiveFileUploader";
import { EditMetadataModal } from "../archive/EditMetadataModal";
import {
  ArchiveDetailUjianView,
  ArchiveStudentsRecapView,
} from "../archive/ArchiveExamDetails";
import { ArchiveQuestionAnalysis } from "../archive/ArchiveQuestionAnalysis";
import { ArchiveClassAnalysis } from "../archive/ArchiveClassAnalysis";
import { ArchiveHeaderActions } from "../archive/ArchiveHeaderActions";
import { ArchiveAiPromptPanel } from "../archive/ArchiveAiPromptPanel";
import { PrintArchiveScopeModal } from "../archive/PrintArchiveScopeModal";
import { PrintSoalModal } from "../modals/berlangsung/PrintSoalModal";
import { useArchiveViewer } from "../useArchiveViewer";
import { saveBlobCrossPlatform } from "../../../utils/platformUtils";
import { isChunkOrDynamicImportError, recoverFromChunkOrCdnError } from "../../../utils/cdnFallback";
import {
  resolveArchivePrintTabMeta,
  waitForPrintContainerReady,
  type ArchivePrintConfig,
} from "../archive/archivePrintUtils";
import type { ArchivePrintLayoutProps } from "../archive/ArchivePrintLayout";
import { showAlertModal } from "../../../stores/feedbackStore";

type ArchivePrintLayoutComponent = React.FC<ArchivePrintLayoutProps>;
let cachedArchivePrintLayout: ArchivePrintLayoutComponent | null = null;
let archivePrintLoadPromise: Promise<ArchivePrintLayoutComponent> | null = null;

const loadArchivePrintLayout = async (): Promise<ArchivePrintLayoutComponent> => {
  if (cachedArchivePrintLayout) return cachedArchivePrintLayout;
  if (!archivePrintLoadPromise) {
    archivePrintLoadPromise = import("../archive/ArchivePrintLayout")
      .then((module) => {
        cachedArchivePrintLayout = module.ArchivePrintLayout;
        return module.ArchivePrintLayout;
      })
      .catch(async (error) => {
        archivePrintLoadPromise = null;
        if (isChunkOrDynamicImportError(error)) {
          await recoverFromChunkOrCdnError({ storageKey: "ujiancerdas_archive_print_chunk" });
        }
        throw error;
      });
  }
  return archivePrintLoadPromise;
};

export const ArchiveViewer: React.FC<ArchiveViewerProps> = ({
  onReuseExam,
  teacherProfile,
}) => {
  const archiveViewerInstance = useArchiveViewer({ teacherProfile });
  const {
    aiAnalysisResult,
    activeAiSubTab,
    setActiveAiSubTab,
    isTargetModalOpen,
    setIsTargetModalOpen,
    analysisTargets,
    handleOpenAiTargetModal,
    sortedResults,
    uniqueSchools,
    uniqueClasses,
    filteredResults,
    questionAnalysisData,
    questionStats,
    categoryStats,
    levelStats,
    questionTypeStats,
    classAnalysisData,
    isNoAuthor,
    totalStudentsDisplay,
    realStudentCount,
    averageScore,
    highestScore,
    lowestScore,
    averageCompletionTime,
    handleGenerateAI,
    handleSaveImportedAnalysisBatch,
    studentStatsMap,
    isRecoveringQuestions,
    isRecoveredUnsaved,
    otherCloudArchives,
    handleAutoRetryRecoverQuestions,
    handleRecoverQuestionsFromFile,
    handleRecoverQuestionsFromCloudArchive,
    handleSaveRecoveredArchiveToCloud,
  } = useArchiveViewerLogic({ archiveViewer: archiveViewerInstance, teacherProfile });
  const {
    activeTab, setActiveTab, selectedSchool, setSelectedSchool, selectedClass,
    setSelectedClass,
    handleDownloadExcel,
    
    sourceType,
    currentCloudFilename,
    resetView,
    showEditMetadata,
    setShowEditMetadata,
    handleDownloadQuestionsPDF,
    isPrintModalOpen,
    setIsPrintModalOpen,
    handleUploadToCloud,
    handleReclaimArchive,
    expandedStudent,
    setExpandedStudent,
    handleUpdateKey,
  } = archiveViewerInstance;
  const {
    archiveData,
    isLoadingCloud,
    loadingMessage,
    cloudArchives,
    userRole,
    loadFromCloud,
    handleDeleteArchive,
    setArchiveData,
    setSourceType,
    error,
    setError,
    fixMessage,
  } = archiveViewerInstance;

  const exam = archiveData?.exam;
  const results = archiveData?.results || [];

  const [printPhase, setPrintPhase] = React.useState<"IDLE" | "PREPARING" | "PRINTING">("IDLE");
  const [isPrintScopeModalOpen, setIsPrintScopeModalOpen] = React.useState(false);
  const [activePrintConfig, setActivePrintConfig] = React.useState<
    ArchivePrintConfig | undefined
  >(undefined);
  const [printStatusMessage, setPrintStatusMessage] = React.useState(
    "Menyiapkan tampilan cetak...",
  );
  const [LoadedPrintLayout, setLoadedPrintLayout] = React.useState<ArchivePrintLayoutComponent | null>(
    () => cachedArchivePrintLayout,
  );
  const [printPortalNode, setPrintPortalNode] = React.useState<HTMLDivElement | null>(null);

  const printCancelledRef = React.useRef(false);
  const wasDarkBeforePrintRef = React.useRef(false);
  const layoutMountedResolveRef = React.useRef<(() => void) | null>(null);

  // Preload chunk layout cetak di latar belakang segera setelah arsip terbuka
  useEffect(() => {
    if (!archiveData) return;
    let active = true;
    loadArchivePrintLayout()
      .then((Comp) => {
        if (active) setLoadedPrintLayout(() => Comp);
      })
      .catch(() => {
        // Akan ditangani ulang saat pengguna menekan Print Arsip
      });
    return () => {
      active = false;
    };
  }, [archiveData]);

  const cleanupPrintSession = React.useCallback(() => {
    printCancelledRef.current = true;
    layoutMountedResolveRef.current?.();
    layoutMountedResolveRef.current = null;
    if (typeof document !== "undefined") {
      document.body.classList.remove("archive-printing-mode");
      if (wasDarkBeforePrintRef.current) {
        document.documentElement.classList.add("dark");
        document.documentElement.style.colorScheme = "dark";
        wasDarkBeforePrintRef.current = false;
      }
      const existingPortal = document.getElementById("archive-print-portal-root");
      if (existingPortal && existingPortal.parentNode) {
        existingPortal.parentNode.removeChild(existingPortal);
      }
    }
    setPrintPortalNode(null);
    setActivePrintConfig(undefined);
    setPrintPhase("IDLE");
  }, []);

  const ensurePortalElement = React.useCallback((): HTMLDivElement | null => {
    if (typeof document === "undefined") return null;
    let node = document.getElementById("archive-print-portal-root") as HTMLDivElement | null;
    if (!node) {
      node = document.createElement("div");
      node.id = "archive-print-portal-root";
      document.body.appendChild(node);
    }
    setPrintPortalNode(node);
    return node;
  }, []);

  const handlePrintLayoutReady = React.useCallback(() => {
    if (layoutMountedResolveRef.current) {
      layoutMountedResolveRef.current();
      layoutMountedResolveRef.current = null;
    }
  }, []);

  const handlePrintWithOnDemandLayout = React.useCallback(async (config?: ArchivePrintConfig) => {
    if (!archiveData || printPhase !== "IDLE") return;

    printCancelledRef.current = false;
    wasDarkBeforePrintRef.current =
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark");

    setActivePrintConfig(config);
    setPrintStatusMessage("Memuat modul tata letak cetak...");
    setPrintPhase("PREPARING");

    try {
      if (wasDarkBeforePrintRef.current && typeof document !== "undefined") {
        document.documentElement.classList.remove("dark");
        document.documentElement.style.colorScheme = "light";
      }

      const Comp = await loadArchivePrintLayout();
      if (printCancelledRef.current) return;

      setLoadedPrintLayout(() => Comp);
      setPrintStatusMessage("Menyusun konten, rumus, dan grafik laporan...");

      const portalEl = ensurePortalElement();
      if (!portalEl) {
        cleanupPrintSession();
        return;
      }

      // Tunggu sampai ArchivePrintLayout benar-benar ter-mount di dalam portal
      await new Promise<void>((resolve) => {
        layoutMountedResolveRef.current = resolve;
        setTimeout(resolve, 600);
      });
      if (printCancelledRef.current) return;

      // Tunggu font, gambar, KaTeX, dan grafik di dalam portal benar-benar siap
      await waitForPrintContainerReady(portalEl, {
        isCancelled: () => printCancelledRef.current,
        onProgress: (msg) => setPrintStatusMessage(msg),
      });
      if (printCancelledRef.current) return;

      document.body.classList.add("archive-printing-mode");
      setPrintPhase("PRINTING");

      // Beri satu tick animasi agar modal loading hilang sebelum dialog cetak terbuka
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => resolve());
        } else {
          setTimeout(resolve, 16);
        }
      });
      if (printCancelledRef.current) return;

      const handleAfterPrint = () => {
        window.removeEventListener("afterprint", handleAfterPrint);
        window.removeEventListener("focus", handleFocusFallback);
        cleanupPrintSession();
      };
      const handleFocusFallback = () => {
        setTimeout(() => {
          if (!printCancelledRef.current) {
            handleAfterPrint();
          }
        }, 300);
      };

      window.addEventListener("afterprint", handleAfterPrint, { once: true });
      window.print();
      window.addEventListener("focus", handleFocusFallback, { once: true });
    } catch (err) {
      console.error("Gagal menyiapkan cetak arsip:", err);
      cleanupPrintSession();
      void showAlertModal({
        title: "Gagal Memuat Tampilan Cetak",
        message:
          "Terjadi kendala saat menyiapkan dokumen cetak arsip. Silakan periksa koneksi Anda lalu coba lagi.",
        tone: "danger",
      });
    }
  }, [archiveData, printPhase, ensurePortalElement, cleanupPrintSession]);

  // Dukungan fallback jika pengguna menekan Ctrl+P secara langsung
  React.useEffect(() => {
    if (!archiveData || typeof window === "undefined") return;
    const handleBeforePrint = () => {
      if (printPhase !== "IDLE") return;
      if (cachedArchivePrintLayout) {
        wasDarkBeforePrintRef.current =
          document.documentElement.classList.contains("dark");
        if (wasDarkBeforePrintRef.current) {
          document.documentElement.classList.remove("dark");
          document.documentElement.style.colorScheme = "light";
        }
        setActivePrintConfig(undefined);
        setLoadedPrintLayout(() => cachedArchivePrintLayout);
        ensurePortalElement();
        document.body.classList.add("archive-printing-mode");
        setPrintPhase("PRINTING");
      }
    };
    const handleAfterPrint = () => {
      cleanupPrintSession();
    };
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [archiveData, printPhase, ensurePortalElement, cleanupPrintSession]);

  // Bersihkan portal cetak jika komponen unmount
  useEffect(() => {
    return () => {
      cleanupPrintSession();
    };
  }, [cleanupPrintSession]);

  const activePrintTabMeta = useMemo(
    () => resolveArchivePrintTabMeta(activeTab),
    [activeTab],
  );

  const printLoadingTitle = useMemo(() => {
    if (!activePrintConfig || activePrintConfig.contentMode === "ACTIVE_TAB") {
      return activePrintTabMeta.title;
    }
    if (activePrintConfig.contentMode === "FULL_ARCHIVE") {
      return "Laporan Arsip Lengkap (5 Bagian)";
    }
    return "Laporan Arsip Kustom";
  }, [activePrintConfig, activePrintTabMeta.title]);

  const aiReportCount = useMemo(() => {
    if (archiveData?.ai_analyses) {
      return Object.values(archiveData.ai_analyses).filter((v) => Boolean(v && v.trim())).length;
    }
    return aiAnalysisResult ? 1 : 0;
  }, [archiveData, aiAnalysisResult]);

  const handleOpenPrintScopeModal = React.useCallback(() => {
    if (!archiveData || printPhase !== "IDLE") return;
    setIsPrintScopeModalOpen(true);
  }, [archiveData, printPhase]);

  const handleConfirmPrintWithScope = React.useCallback(
    (config: ArchivePrintConfig) => {
      setIsPrintScopeModalOpen(false);
      void handlePrintWithOnDemandLayout(config);
    },
    [handlePrintWithOnDemandLayout],
  );

  const handleDownloadJSON = React.useCallback(async () => {
    if (!archiveData) return;
    const jsonString = JSON.stringify(archiveData, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const fileName = `${archiveData.exam.code}_archived.json`;
    await saveBlobCrossPlatform({
      blob,
      fileName,
      title: fileName,
      preferShareOnIOS: true,
    });
  }, [archiveData]);

  if (!archiveData) {
    return (
      <div className="w-full max-w-full mx-auto space-y-5 sm:space-y-8 animate-fade-in">
        {isLoadingCloud && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50">
            <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl shadow-xl flex flex-col items-center">
              <div className="w-10 h-10 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mb-3"></div>
              <p className="text-sm font-bold text-slate-700 dark:text-white">
                {loadingMessage}
              </p>
            </div>
          </div>
        )}

        <div className="text-left sm:text-center mb-4 sm:mb-8">
          <div className="flex items-center justify-between sm:justify-center gap-2">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-800 dark:text-white">
              Buka Arsip Ujian
            </h2>
            <MobileInfoModalButton
              title="Buka Arsip Ujian"
              description="Akses data ujian lama dari Cloud Storage atau unggah berkas arsip JSON dari perangkat Anda untuk meninjau hasil, mencetak soal, maupun menduplikasi ulang ujian."
            />
          </div>
          <p className="hidden sm:block text-sm text-slate-500 dark:text-slate-400 mt-2">
            Akses data ujian lama dari Cloud Storage atau file lokal.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8">
          <ArchiveSavedList
            cloudArchives={cloudArchives}
            userRole={userRole}
            onLoadFromCloud={loadFromCloud}
            onDeleteArchive={handleDeleteArchive}
          />
          <ArchiveFileUploader
            onFileProcessed={(data) => {
              setArchiveData(data);
              setActiveTab("DETAIL");
              setSourceType("LOCAL");
              setSelectedClass("ALL");
            }}
            error={error}
            setError={setError}
            teacherProfile={teacherProfile}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-full mx-auto space-y-6">
      <style>{`
                #archive-print-portal-root {
                    position: fixed;
                    left: -99999px;
                    top: 0;
                    width: 794px;
                    visibility: hidden;
                    pointer-events: none;
                    z-index: -1;
                    background-color: #ffffff;
                    color: #0f172a;
                }
                #archive-print-portal-root .katex {
                    font-size: 1.05em !important;
                    line-height: 1.25 !important;
                }
                #archive-print-portal-root .katex .katex {
                    font-size: 1em !important;
                }
                #archive-print-portal-root .katex .frac-line {
                    border-bottom-style: solid !important;
                    border-bottom-width: 1.25px !important;
                    border-color: #0f172a !important;
                    min-height: 1px !important;
                }
                #archive-print-portal-root .option-content {
                    line-height: 1.45 !important;
                }
                #archive-print-portal-root .option-content:has(.katex),
                #archive-print-portal-root .print-soal-content p:has(.katex),
                #archive-print-portal-root .print-soal-content p:has(.math-visual) {
                    line-height: 1.72 !important;
                }
                @media print {
                    @page { margin: 0.9cm 1cm; size: portrait; }
                    :root, html, body { color-scheme: light !important; background-color: #ffffff !important; color: #0f172a !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                    .dark { color-scheme: light !important; }
                    body.archive-printing-mode > *:not(#archive-print-portal-root) { display: none !important; }
                    body.archive-printing-mode #archive-print-portal-root {
                        display: block !important;
                        position: static !important;
                        left: auto !important;
                        top: auto !important;
                        width: 100% !important;
                        visibility: visible !important;
                        pointer-events: auto !important;
                        z-index: auto !important;
                        background-color: #ffffff !important;
                        color: #0f172a !important;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    #archive-print-portal-root *, #archive-print-portal-root *:before, #archive-print-portal-root *:after {
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    #archive-print-portal-root .print-bg-green { background-color: #dcfce7 !important; border-color: #86efac !important; color: #14532d !important; }
                    #archive-print-portal-root .print-bg-red { background-color: #fee2e2 !important; border-color: #fda4af !important; color: #881337 !important; }
                    #archive-print-portal-root .print-bg-orange { background-color: #ffedd5 !important; border-color: #fdba74 !important; color: #7c2d12 !important; }
                    #archive-print-portal-root .print-bg-gray { background-color: #f1f5f9 !important; border-color: #cbd5e1 !important; color: #475569 !important; }
                    #archive-print-portal-root .print-bar-green { background-color: #10b981 !important; }
                    #archive-print-portal-root .print-bar-orange { background-color: #f97316 !important; }
                    #archive-print-portal-root .print-bar-red { background-color: #ef4444 !important; }
                    #archive-print-portal-root table { width: 100% !important; border-collapse: collapse !important; font-size: 8.5pt !important; }
                    #archive-print-portal-root thead { display: table-header-group !important; }
                    #archive-print-portal-root tr { break-inside: avoid !important; page-break-inside: avoid !important; }
                    #archive-print-portal-root th, #archive-print-portal-root td { border: 1px solid #94a3b8 !important; padding: 3px 5px !important; color: #0f172a !important; }
                    #archive-print-portal-root thead th { background-color: #f8fafc !important; font-weight: bold !important; }
                    #archive-print-portal-root .print-students-table th,
                    #archive-print-portal-root .print-students-table td { padding: 2.5px 5px !important; font-size: 8.5pt !important; line-height: 1.25 !important; }
                    #archive-print-portal-root .print-question-text { font-size: 9pt !important; line-height: 1.48 !important; color: #0f172a !important; }
                    #archive-print-portal-root .print-question-text :is(p, li, td, th, blockquote) { font-size: 9pt !important; line-height: 1.48 !important; color: #0f172a !important; }
                    #archive-print-portal-root .print-question-text img { max-width: 100% !important; height: auto !important; }
                    #archive-print-portal-root .print-soal-content img { max-width: min(100%, 360px) !important; max-height: 230px !important; width: auto !important; height: auto !important; display: block !important; margin: 0.35rem auto !important; }
                    #archive-print-portal-root .print-soal-content .geometry-shape { max-width: 260px !important; padding: 0.25rem !important; margin: 0.25rem auto !important; }
                    #archive-print-portal-root .print-soal-content .geometry-shape svg { max-height: 185px !important; max-width: 250px !important; width: auto !important; height: auto !important; }
                    #archive-print-portal-root .print-soal-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not([data-scene3d-viewer] *):not([data-chart-renderer] *) { max-width: min(100%, 460px) !important; width: auto !important; max-height: 310px !important; height: auto !important; display: block !important; margin: 0.45rem auto !important; padding: 0.25rem !important; background-color: #ffffff !important; border: 1px solid #e2e8f0 !important; border-radius: 0.5rem !important; }
                    #archive-print-portal-root .option-content img { max-width: min(100%, 200px) !important; max-height: 120px !important; width: auto !important; height: auto !important; margin: 0.2rem 0 !important; }
                    #archive-print-portal-root .option-content svg:not(.katex *):not(.lucide):not(.geometry-shape *):not(.geometry-shape):not([data-scene3d-viewer] *):not([data-chart-renderer] *) { max-width: min(100%, 220px) !important; max-height: 150px !important; width: auto !important; height: auto !important; display: inline-block !important; margin: 0.2rem 0 !important; padding: 0.15rem !important; background-color: #ffffff !important; border: 1px solid #e2e8f0 !important; border-radius: 0.375rem !important; }
                    #archive-print-portal-root .print-soal-card .chart-renderer-container { min-height: 155px !important; height: 175px !important; padding: 0.45rem 0.65rem !important; margin: 0.2rem auto !important; }
                    #archive-print-portal-root .katex .frac-line { border-bottom-width: 1.25px !important; border-color: #0f172a !important; }
                    .no-print, .print\\:hidden { display: none !important; }
                    .page-break { break-before: page; }
                    .break-before-page { break-before: page; }
                    .break-after-avoid { break-after: avoid; }
                    .avoid-break { break-inside: avoid; }
                    .avoid-break-inside { break-inside: avoid; }
                    .shadow-sm, .shadow-md, .shadow-lg { box-shadow: none !important; }
                }
            `}</style>

      {fixMessage && (
        <div className="no-print bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-start sm:items-center gap-3">
            <ExclamationTriangleIcon className="w-6 h-6 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="flex-1">
              <p className="text-sm font-bold">
                {isRecoveredUnsaved
                  ? "Pemulihan Soal Siap Disimpan"
                  : "Pemulihan & Auto-Koreksi Arsip"}
              </p>
              <p className="text-xs mt-0.5">{fixMessage}</p>
            </div>
          </div>
          {isRecoveredUnsaved && sourceType === "CLOUD" && (
            <button
              type="button"
              onClick={handleSaveRecoveredArchiveToCloud}
              disabled={isLoadingCloud}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60"
            >
              Simpan Perbaikan ke Cloud
            </button>
          )}
        </div>
      )}

      {isNoAuthor && (
        <div className="no-print bg-rose-50 dark:bg-rose-900/30 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 p-4 rounded-xl flex items-center gap-3 animate-fade-in shadow-sm">
          <ExclamationTriangleIcon className="w-6 h-6 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="flex-1">
            <p className="text-sm font-bold">Arsip Tanpa Pemilik</p>
            <p className="text-xs mt-0.5">
              Arsip ini belum memiliki data author_id yang valid (Data Legacy).
              Klik tombol <strong>Klaim Arsip</strong> agar laporan statistik
              dikaitkan dengan akun Anda.
            </p>
          </div>
        </div>
      )}

      <ArchiveHeaderActions
        exam={exam}
        sourceType={sourceType}
        currentCloudFilename={currentCloudFilename}
        isNoAuthor={isNoAuthor}
        isLoadingCloud={isLoadingCloud}
        onReset={resetView}
        onEditMetadata={() => setShowEditMetadata(true)}
        onPrint={handleOpenPrintScopeModal}
        onDownloadPDF={handleDownloadQuestionsPDF}
        onDownloadExcel={handleDownloadExcel}
        onReuseExam={onReuseExam}
        onUploadToCloud={handleUploadToCloud}
        onDownloadJSON={handleDownloadJSON}
        onReclaimArchive={handleReclaimArchive}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        totalStudents={totalStudentsDisplay}
        onGenerateAI={handleOpenAiTargetModal}
        hasAiAnalysis={Boolean(archiveData?.ai_analyses && Object.keys(archiveData.ai_analyses).length > 0) || Boolean(aiAnalysisResult)}
      />

      <div className="animate-fade-in print:hidden">
        {activeTab !== "DETAIL" &&
          (uniqueSchools.length > 1 || uniqueClasses.length > 1) && (
            <div className="mb-4 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white dark:bg-slate-800 shadow-sm">
              <div className="flex flex-wrap items-center gap-4">
                {uniqueSchools.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-500 uppercase">
                      Sekolah:
                    </span>
                    <select
                      value={selectedSchool}
                      onChange={(e) => {
                        setSelectedSchool(e.target.value);
                        setSelectedClass("ALL");
                      }}
                      className="text-xs font-bold p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500 outline-none"
                    >
                      <option value="ALL">
                        Semua Sekolah ({results.length})
                      </option>
                      {uniqueSchools.map((s) => (
                        <option key={s} value={s}>
                          {s} (
                          {
                            results.filter(
                              (r) =>
                                (r.student.schoolName || "Tanpa Sekolah") === s,
                            ).length
                          }
                          )
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {uniqueClasses.length > 1 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-500 uppercase">
                      Kelas:
                    </span>
                    <select
                      value={selectedClass}
                      onChange={(e) => setSelectedClass(e.target.value)}
                      className="text-xs font-bold p-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="ALL">
                        Semua Kelas (
                        {
                          sortedResults.filter(
                            (r) =>
                              selectedSchool === "ALL" ||
                              (r.student.schoolName || "Tanpa Sekolah") ===
                                selectedSchool,
                          ).length
                        }
                        )
                      </option>
                      {uniqueClasses.map((c) => (
                        <option key={c} value={c}>
                          {c} (
                          {
                            sortedResults.filter(
                              (r) =>
                                String(r.student.class || "Tanpa Kelas") === c &&
                                (selectedSchool === "ALL" ||
                                  (r.student.schoolName || "Tanpa Sekolah") ===
                                    selectedSchool),
                            ).length
                          }
                          )
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

        {activeTab === "DETAIL" && (
          <ArchiveDetailUjianView
            exam={exam}
            participantCount={results.length}
            isRecoveringQuestions={isRecoveringQuestions}
            otherCloudArchives={otherCloudArchives}
            onAutoRetryRecover={handleAutoRetryRecoverQuestions}
            onRecoverFromFile={handleRecoverQuestionsFromFile}
            onRecoverFromCloudArchive={handleRecoverQuestionsFromCloudArchive}
          />
        )}

        {activeTab === "STUDENTS" && (
          <ArchiveStudentsRecapView
            exam={exam}
            filteredResults={filteredResults}
            uniqueSchools={uniqueSchools}
            selectedSchool={selectedSchool}
            expandedStudent={expandedStudent}
            studentStatsMap={studentStatsMap}
            toggleStudent={(id) =>
              setExpandedStudent(expandedStudent === id ? null : id)
            }
          />
        )}

        {activeTab === "ANALYSIS" && (
          <ArchiveQuestionAnalysis
            exam={exam}
            filteredResults={filteredResults}
            averageScore={averageScore}
            highestScore={highestScore}
            lowestScore={lowestScore}
            totalStudents={realStudentCount}
            averageCompletionTime={averageCompletionTime}
            categoryStats={categoryStats}
            levelStats={levelStats}
            questionTypeStats={questionTypeStats}
            questionStats={questionStats}
            onUpdateKey={handleUpdateKey}
            isRecoveringQuestions={isRecoveringQuestions}
            otherCloudArchives={otherCloudArchives}
            onAutoRetryRecover={handleAutoRetryRecoverQuestions}
            onRecoverFromFile={handleRecoverQuestionsFromFile}
            onRecoverFromCloudArchive={handleRecoverQuestionsFromCloudArchive}
          />
        )}

        {activeTab === "CLASS_ANALYSIS" && (
          <ArchiveClassAnalysis
            classAnalysisData={classAnalysisData}
            uniqueSchools={uniqueSchools}
            selectedSchool={selectedSchool}
            selectedClass={selectedClass}
            exam={exam}
            results={filteredResults}
            ai_analyses={archiveData?.ai_analyses}
            aiAnalysisResult={aiAnalysisResult}
            activeAiSubTab={activeAiSubTab}
            onSelectAiSubTab={setActiveAiSubTab}
            onOpenTargetModal={handleOpenAiTargetModal}
            viewMode="CLASS_ONLY"
          />
        )}

        {activeTab === "AI_ANALYSIS" && (
          <ArchiveClassAnalysis
            classAnalysisData={classAnalysisData}
            uniqueSchools={uniqueSchools}
            selectedSchool={selectedSchool}
            selectedClass={selectedClass}
            exam={exam}
            results={filteredResults}
            ai_analyses={archiveData?.ai_analyses}
            aiAnalysisResult={aiAnalysisResult}
            activeAiSubTab={activeAiSubTab}
            onSelectAiSubTab={setActiveAiSubTab}
            onOpenTargetModal={handleOpenAiTargetModal}
            viewMode="AI_ONLY"
          />
        )}
      </div>

      {/* Indikator Loading saat Menyiapkan Tampilan Cetak */}
      {printPhase === "PREPARING" && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[120] bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 print:hidden no-print"
        >
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-sm w-full p-6 flex flex-col items-center text-center gap-3">
            <div className="w-11 h-11 border-4 border-indigo-200 dark:border-indigo-900 border-t-indigo-600 dark:border-t-indigo-400 rounded-full animate-spin" />
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Menyiapkan Tampilan Cetak
              </h3>
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">
                {printLoadingTitle}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {printStatusMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={cleanupPrintSession}
              className="mt-1 px-4 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Modal Pilih Cakupan Cetak Arsip */}
      {isPrintScopeModalOpen && exam && (
        <PrintArchiveScopeModal
          key={`${exam.code}-${activeTab}-${selectedSchool}-${selectedClass}`}
          isOpen={isPrintScopeModalOpen}
          onClose={() => setIsPrintScopeModalOpen(false)}
          onConfirmPrint={handleConfirmPrintWithScope}
          exam={exam}
          allResults={results}
          filteredResults={filteredResults}
          activeTab={activeTab}
          selectedSchool={selectedSchool}
          selectedClass={selectedClass}
          hasAiAnalysis={aiReportCount > 0}
          aiReportCount={aiReportCount}
        />
      )}

      {/* Portal Cetak Terisolasi di document.body */}
      {printPhase !== "IDLE" &&
        LoadedPrintLayout &&
        printPortalNode &&
        createPortal(
          <LoadedPrintLayout
            activeTab={activeTab}
            exam={exam}
            allResults={results}
            filteredResults={filteredResults}
            selectedSchool={selectedSchool}
            selectedClass={selectedClass}
            averageScore={averageScore}
            highestScore={highestScore}
            lowestScore={lowestScore}
            totalStudents={realStudentCount}
            averageCompletionTime={averageCompletionTime}
            categoryStats={categoryStats}
            levelStats={levelStats}
            questionTypeStats={questionTypeStats}
            uniqueSchools={uniqueSchools}
            questionAnalysisData={questionAnalysisData}
            classAnalysisData={classAnalysisData}
            ai_analyses={archiveData?.ai_analyses}
            aiAnalysisResult={aiAnalysisResult}
            activeAiSubTab={activeAiSubTab}
            studentStatsMap={studentStatsMap}
            printConfig={activePrintConfig}
            onReady={handlePrintLayoutReady}
          />,
          printPortalNode,
        )}

      {showEditMetadata && (
        <EditMetadataModal
          onClose={() => setShowEditMetadata(false)}
          exam={exam}
          onSave={async (updatedExam) => {
            const updatedData = { ...archiveData, exam: updatedExam as Exam };
            setArchiveData(updatedData);
            setShowEditMetadata(false);

            if (sourceType === "CLOUD" && currentCloudFilename) {
              try {
                const jsonString = JSON.stringify(updatedData);
                await storageService.uploadArchive(
                  updatedExam.code || exam.code,
                  jsonString,
                  {
                    school: updatedExam.authorSchool || exam.authorSchool,
                    subject: updatedExam.config?.subject || exam.config.subject,
                    classLevel:
                      updatedExam.config?.classLevel || exam.config.classLevel,
                    examType:
                      updatedExam.config?.examType || exam.config.examType,
                    targetClasses:
                      updatedExam.config?.targetClasses ||
                      exam.config.targetClasses,
                    date: updatedExam.config?.date || exam.config.date,
                    participantCount: results.length,
                    authorId: updatedExam.authorId || exam.authorId,
                  },
                );
              } catch (err) {
                console.warn(
                  "Failed to synchronize updated metadata to Cloud Storage",
                  err,
                );
              } finally {
              }
            }
          }}
          teacherProfile={teacherProfile}
        />
      )}

      <PrintSoalModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        exam={exam || null}
        teacherProfile={teacherProfile}
      />

      {exam && (
        <ArchiveAiPromptPanel
          isOpen={isTargetModalOpen}
          onClose={() => setIsTargetModalOpen(false)}
          exam={exam}
          results={results}
          targets={analysisTargets}
          onSaveAnalysisBatch={handleSaveImportedAnalysisBatch}
        />
      )}
    </div>
  );
};
