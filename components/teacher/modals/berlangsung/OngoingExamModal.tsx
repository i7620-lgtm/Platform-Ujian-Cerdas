import React from "react";
import { createPortal } from "react-dom";
import type { Exam, TeacherProfile } from "../../../../types";
import {
  XMarkIcon,
  LockClosedIcon,
  CheckCircleIcon,
  ArrowPathIcon,
  QrCodeIcon,
  ShareIcon,
  UserIcon,
  ClockIcon,
  SignalIcon,
  TrashIcon,
  PencilIcon,
  LockOpenIcon,
  DocumentDuplicateIcon,
  BookOpenIcon,
  TableCellsIcon,
  SunIcon,
  MoonIcon,
  MagnifyingGlassIcon,
} from "../../../Icons";
import { RemainingTime } from "../../DashboardViews";

// Subcomponents
import { ShareModal } from "./ShareModal";
import { JoinQRModal } from "./JoinQRModal";
import { GuideModal } from "./GuideModal";
import { ManualEditStudentModal } from "./ManualEditStudentModal";
import { GeneratedTokenPopup } from "./GeneratedTokenPopup";
import { AddTimeModal } from "./AddTimeModal";
import { PrintSoalModal } from "./PrintSoalModal";
import { PrintKisiKisiModal } from "./PrintKisiKisiModal";
import { useOngoingExamModal } from "./useOngoingExamModal";
import { requiresUnlockCode } from "../../../../utils/studentLockState";
import { extractCleanClassLabel } from "../../../../utils/studentIdentity";

interface OngoingExamModalProps {
  exam: Exam | null;
  teacherProfile?: TeacherProfile;
  onClose: () => void;
  onExamFinished?: (finishedExam: Exam) => void;
  isReadOnly?: boolean;
  isProctor?: boolean;
  proctorToken?: string;
  isPremium?: boolean;
}

export const OngoingExamModal: React.FC<OngoingExamModalProps> = (props) => {
  const { exam, onClose, onExamFinished, teacherProfile, isReadOnly, isProctor: isProctorProp, proctorToken, isPremium } = props;
  const isProctor = !!isProctorProp || teacherProfile?.accountType === "collaborator";
  const isOwner = !isReadOnly && !isProctor;
  const isPublicAccess = isReadOnly && !isProctorProp;
  const canShowActionColumn = isOwner || isProctor;

  const {
    displayExam,
    selectedClass,
    selectedSchool,
    statusFilter,
    sortMode,
    searchQuery,
    currentPage,
    pageSize,
    totalPages,
    totalFilteredCount,
    paginatedResults,
    localResults,
    schoolScopedResults,
    totalScopedCount,
    classCounts,
    isInitialLoading,
    loadError,
    isRefreshing,
    isAddTimeOpen,
    addTimeValue,
    isShareModalOpen,
    isJoinQrModalOpen,
    isGuideModalOpen,
    isPrintModalOpen,
    isKisiKisiModalOpen,
    confirmDialog,
    alertDialog,
    generatedTokenData,
    editingStudent,
    onlineStudents,
    broadcastCounts,
    setSelectedClass,
    setSelectedSchool,
    setStatusFilter,
    setSortMode,
    setSearchQuery,
    setCurrentPage,
    setIsAddTimeOpen,
    setAddTimeValue,
    setIsShareModalOpen,
    setIsJoinQrModalOpen,
    setIsGuideModalOpen,
    setIsPrintModalOpen,
    setIsKisiKisiModalOpen,
    kisiKisiQuestions,
    setConfirmDialog,
    setAlertDialog,
    setEditingStudent,
    setGeneratedTokenData,
    fetchLatest,
    handleGenerateToken,
    handleUnlockWithoutCode,
    handleUpdateStudentSubmit,
    handleDeleteStudent,
    handleFinishStudentExam,
    handleFinishAllExams,
    handleAddTimeSubmit,
    getRelativeTime,
    proctorUrl,
    liveUrl,
    joinUrl,
    lockedCount,
    onlineCount,
    completedCount,
    drainState,
    uniqueClassesInResults,
    uniqueSchoolsInResults,
    getAbsentDisplayInfo,
  } = useOngoingExamModal({ exam, teacherProfile, onClose, onExamFinished, proctorToken, isPremium });

  // Mode Terang / Gelap State & Sinkronisasi
  const [isDarkTheme, setIsDarkTheme] = React.useState(() => {
    if (typeof window !== "undefined") {
      return document.documentElement.classList.contains("dark");
    }
    return false;
  });

  const handleToggleTheme = () => {
    const nextTheme = !isDarkTheme;
    setIsDarkTheme(nextTheme);
    if (nextTheme) {
      document.documentElement.classList.add("dark");
      document.documentElement.style.colorScheme = "dark";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0f172a");
      try { localStorage.setItem("theme", "dark"); } catch { /* ignore */ }
    } else {
      document.documentElement.classList.remove("dark");
      document.documentElement.style.colorScheme = "light";
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#ffffff");
      try { localStorage.setItem("theme", "light"); } catch { /* ignore */ }
    }
  };

  // Auto-scroll student list table in live monitoring (OFF by default, low-overhead interval when enabled)
  const [autoScrollEnabled, setAutoScrollEnabled] = React.useState(false);
  const [isInteracting, setIsInteracting] = React.useState(false);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const isHoveredRef = React.useRef(false);
  const lastTimeRef = React.useRef<number | null>(null);
  const directionRef = React.useRef<"down" | "up">("down");
  const pauseUntilRef = React.useRef<number>(0);
  const pageSwitchPendingRef = React.useRef(false);

  const scorableQuestionCount = React.useMemo(() => {
    const fromConfig = displayExam?.config?.scorableQuestionCount;
    if (typeof fromConfig === "number" && fromConfig > 0) return fromConfig;
    const loadedQuestions = displayExam?.questions || [];
    if (loadedQuestions.length > 0) {
      return loadedQuestions.filter((q) => q.questionType !== "INFO").length;
    }
    return localResults[0]?.totalQuestions || 0;
  }, [displayExam?.config?.scorableQuestionCount, displayExam?.questions, localResults]);

  const handlePageChange = (nextPage: number) => {
    pageSwitchPendingRef.current = false;
    setCurrentPage(nextPage);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  React.useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !autoScrollEnabled) {
      pageSwitchPendingRef.current = false;
      return;
    }

    lastTimeRef.current = performance.now();
    pauseUntilRef.current = performance.now() + 1500;
    pageSwitchPendingRef.current = false;

    const speed = 26; // px/sec

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) {
        lastTimeRef.current = performance.now();
        return;
      }
      const now = performance.now();
      if (!lastTimeRef.current) lastTimeRef.current = now;
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.1);
      lastTimeRef.current = now;

      if (!isHoveredRef.current && el) {
        const maxScroll = el.scrollHeight - el.clientHeight;
        if (now >= pauseUntilRef.current) {
          if (pageSwitchPendingRef.current) {
            pageSwitchPendingRef.current = false;
            el.scrollTop = 0;
            pauseUntilRef.current = now + 1500;
            setCurrentPage((p) => (p >= totalPages ? 1 : p + 1));
          } else if (maxScroll > 15) {
            if (directionRef.current === "down") {
              el.scrollTop += speed * dt;
              if (el.scrollTop >= maxScroll - 1) {
                el.scrollTop = maxScroll;
                if (totalPages > 1) {
                  pageSwitchPendingRef.current = true;
                  pauseUntilRef.current = now + 2000;
                } else {
                  directionRef.current = "up";
                  pauseUntilRef.current = now + 2000;
                }
              }
            } else {
              el.scrollTop -= speed * dt;
              if (el.scrollTop <= 1) {
                el.scrollTop = 0;
                directionRef.current = "down";
                pauseUntilRef.current = now + 2000;
              }
            }
          } else if (totalPages > 1) {
            pageSwitchPendingRef.current = true;
            pauseUntilRef.current = now + 3500;
          }
        }
      }
    }, 40);

    return () => {
      clearInterval(timer);
    };
  }, [autoScrollEnabled, totalPages, setCurrentPage]);

  if (!displayExam) return null;

  return createPortal(
    <>
      <div
        data-math-ignore="true"
        className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-0 sm:p-4 z-50"
      >
        <div className="bg-white dark:bg-slate-800 sm:rounded-[2rem] shadow-2xl w-full max-w-full h-full sm:h-[90vh] flex flex-col overflow-hidden relative border border-white dark:border-slate-700">
          {/* Header Modal */}
          <div className="px-4 py-3 sm:px-6 sm:py-3.5 border-b border-slate-100 dark:border-slate-700/80 bg-white dark:bg-slate-800 sticky top-0 z-20 shadow-xs font-sans flex flex-col gap-2.5">
            {/* Top Row: Title, Code, Timer, and Close Button */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white shadow-xs shrink-0">
                  <SignalIcon className="w-4 h-4" />
                </div>
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <h2 className="text-sm sm:text-base font-black text-slate-800 dark:text-white tracking-tight leading-tight whitespace-nowrap">
                    Live Monitoring
                  </h2>
                  <span className="text-[10px] font-mono font-black px-1.5 py-0.5 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded border border-slate-200 dark:border-slate-600 tracking-wider uppercase">
                    {displayExam.code}
                  </span>
                  {isPublicAccess && (
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 rounded-full border border-teal-200 dark:border-teal-800 flex items-center gap-1 shrink-0">
                      <span>👨‍👩‍👧‍👦</span> Pantauan Orang Tua / Publik
                    </span>
                  )}
                  <RemainingTime exam={displayExam} size="sm" />
                  {isRefreshing && (
                    <span className="text-[10px] font-bold text-indigo-500 dark:text-indigo-400">
                      Sync...
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => fetchLatest(false)}
                  disabled={isRefreshing}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all shadow-xs flex items-center justify-center disabled:opacity-50"
                  title="Perbarui Data Pantauan"
                >
                  <ArrowPathIcon className={`w-4 h-4 ${isRefreshing ? "animate-spin text-indigo-600" : ""}`} />
                </button>
                <button
                  onClick={handleToggleTheme}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all shadow-xs flex items-center justify-center"
                  title={isDarkTheme ? "Ganti ke Mode Terang" : "Ganti ke Mode Gelap"}
                >
                  {isDarkTheme ? (
                    <SunIcon className="w-4 h-4 text-amber-400" />
                  ) : (
                    <MoonIcon className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                  )}
                </button>

                <button
                  onClick={onClose}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all shadow-xs shrink-0"
                  title="Tutup Modal"
                >
                  <XMarkIcon className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Bottom Row: All Filter and Action Buttons Flowing Adjacent to Each Other */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/60">
              <button
                onClick={() => setStatusFilter("ALL")}
                className={`px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0 ${
                  statusFilter === "ALL"
                    ? "bg-indigo-600 border-indigo-600 text-white shadow-indigo-200 dark:shadow-none ring-1 ring-indigo-400/30"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-750"
                }`}
              >
                <span
                  className={`min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[9px] font-bold ${
                    statusFilter === "ALL"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {totalScopedCount}
                </span>
                <span>SEMUA</span>
              </button>

              <button
                onClick={() =>
                  setStatusFilter(
                    statusFilter === "ONLINE" ? "ALL" : "ONLINE",
                  )
                }
                className={`px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0 ${
                  statusFilter === "ONLINE"
                    ? "bg-emerald-600 border-emerald-600 text-white shadow-emerald-200 dark:shadow-none ring-1 ring-emerald-400/30"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-750"
                }`}
              >
                <span
                  className={`min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[9px] font-bold ${
                    statusFilter === "ONLINE"
                      ? "bg-white/20 text-white"
                      : "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300"
                  }`}
                >
                  {onlineCount}
                </span>
                <span>MENGERJAKAN</span>
              </button>

              <button
                onClick={() =>
                  setStatusFilter(
                    statusFilter === "LOCKED" ? "ALL" : "LOCKED",
                  )
                }
                className={`px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0 ${
                  statusFilter === "LOCKED"
                    ? "bg-rose-600 border-rose-600 text-white shadow-rose-200 dark:shadow-none ring-1 ring-rose-400/30"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-750"
                }`}
              >
                <span
                  className={`min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[9px] font-bold ${
                    statusFilter === "LOCKED"
                      ? "bg-white/20 text-white"
                      : "bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-300"
                  }`}
                >
                  {lockedCount}
                </span>
                <span>TERKUNCI</span>
              </button>

              <button
                onClick={() =>
                  setStatusFilter(
                    statusFilter === "COMPLETED" ? "ALL" : "COMPLETED",
                  )
                }
                className={`px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0 ${
                  statusFilter === "COMPLETED"
                    ? "bg-blue-600 border-blue-600 text-white shadow-blue-200 dark:shadow-none ring-1 ring-blue-400/30"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-750"
                }`}
              >
                <span
                  className={`min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[9px] font-bold ${
                    statusFilter === "COMPLETED"
                      ? "bg-white/20 text-white"
                      : "bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-300"
                  }`}
                >
                  {completedCount}
                </span>
                <span>SELESAI</span>
              </button>

              <select
                value={selectedSchool}
                onChange={(e) => setSelectedSchool(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer shadow-xs shrink-0"
                title="Filter Sekolah"
              >
                <option value="ALL">Semua Sekolah</option>
                {uniqueSchoolsInResults.map((sch) => (
                  <option key={sch} value={sch}>
                    {sch}
                  </option>
                ))}
              </select>

              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-black uppercase text-slate-700 dark:text-slate-300 outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer shadow-xs shrink-0"
                title="Filter Kelas"
              >
                <option value="ALL">
                  Semua Kelas ({schoolScopedResults ? schoolScopedResults.length : localResults.length})
                </option>
                {uniqueClassesInResults.map((cl) => (
                  <option key={cl} value={cl}>
                    {cl} ({classCounts[cl] || 0})
                  </option>
                ))}
              </select>

              {isOwner && displayExam.config.examMode !== "PR" && (
                <button
                  onClick={handleFinishAllExams}
                  className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
                >
                  <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>SELESAIKAN UJIAN</span>
                </button>
              )}

              {isOwner && displayExam.config.examMode !== "PR" && (
                <button
                  onClick={() => setIsAddTimeOpen(true)}
                  className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-purple-200 dark:border-purple-800 text-purple-600 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
                >
                  <ClockIcon className="w-3.5 h-3.5 text-purple-500" />
                  <span>TAMBAH WAKTU</span>
                </button>
              )}
              
              {!isPublicAccess && (
                <button
                  id="ongoing-student-access-btn"
                  onClick={() => setIsJoinQrModalOpen(true)}
                  className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
                >
                  <QrCodeIcon className="w-3.5 h-3.5 text-indigo-500" />
                  <span>AKSES SISWA</span>
                </button>
              )}

              {isOwner && Boolean(proctorUrl || liveUrl) && (
                <button
                  id="ongoing-share-stream-btn"
                  onClick={() => setIsShareModalOpen(true)}
                  className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-teal-200 dark:border-teal-800 text-teal-600 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/40 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
                  title="Bagikan Pantauan Pengawas & Orang Tua"
                >
                  <ShareIcon className="w-3.5 h-3.5 text-teal-500" />
                  <span>BAGIKAN STREAM</span>
                </button>
              )}

              {!isPublicAccess && (
                <button
                  onClick={() => setIsPrintModalOpen(true)}
                  className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
                >
                  <DocumentDuplicateIcon className="w-3.5 h-3.5 text-slate-400" />
                  <span>SOAL PDF</span>
                </button>
              )}

              <button
                onClick={() => setIsKisiKisiModalOpen(true)}
                className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
                title="Pratinjau & Cetak Kisi-Kisi Naskah Soal"
              >
                <TableCellsIcon className="w-3.5 h-3.5 text-slate-400" />
                <span>KISI-KISI</span>
              </button>

              <button
                onClick={() => setIsGuideModalOpen(true)}
                className="px-2.5 py-1.5 flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 text-[10px] font-black uppercase tracking-wider transition-all shadow-xs shrink-0"
              >
                <BookOpenIcon className="w-3.5 h-3.5 text-blue-500" />
                <span>PANDUAN</span>
              </button>
            </div>
          </div>

          {/* Content Section */}
          <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col gap-4 font-sans">
            {loadError && (
              <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-between gap-3">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => fetchLatest(false)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black uppercase tracking-wider shrink-0 cursor-pointer"
                >
                  Muat Ulang
                </button>
              </div>
            )}
            {drainState.shouldShowPostExamWaitingBanner && !isInitialLoading && (
              <div
                role="status"
                aria-live="polite"
                className="px-4 py-3.5 rounded-2xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <ClockIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-indigo-950 dark:text-indigo-100">
                      {drainState.isWithinCoolingDownWindow
                        ? "Waktu Ujian Telah Berakhir — Masa Sinkronisasi Akhir (1–3 Menit)"
                        : "Sebagian Perangkat Siswa Masih Mengantre Kirim Jawaban"}
                    </p>
                    <p className="text-xs text-indigo-900/85 dark:text-indigo-200/85 tabular-nums leading-relaxed">
                      {onlineCount > 0 || lockedCount > 0
                        ? `${completedCount} siswa sudah selesai · ${onlineCount + lockedCount} siswa masih berstatus mengerjakan/antre kirim akhir. Mohon tunggu 1–3 menit sebelum menutup laporan agar semua perangkat tuntas dinilai.`
                        : "Seluruh perangkat siswa yang mengalami antrean jaringan sedang menyelesaikan pengiriman akhir ke server. Mohon tunggu 1–3 menit sebelum menutup laporan."}
                    </p>
                  </div>
                </div>
                {drainState.coolingDownRemainingSec > 0 && (
                  <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap shrink-0 tabular-nums">
                    Sisa tunggu ~{Math.floor(drainState.coolingDownRemainingSec / 60) > 0
                      ? `${Math.floor(drainState.coolingDownRemainingSec / 60)}m ${drainState.coolingDownRemainingSec % 60}d`
                      : `${drainState.coolingDownRemainingSec % 60}d`}
                  </span>
                )}
              </div>
            )}
            {/* Main Student List Board */}
            <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm flex-1 min-h-0 overflow-hidden flex flex-col">
              {/* Instant Search Toolbar */}
              <div className="px-4 sm:px-6 py-2.5 border-b border-slate-100 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <MagnifyingGlassIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa, absen, kelas, atau sekolah..."
                    className="w-full pl-9 pr-8 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      title="Hapus pencarian"
                    >
                      <XMarkIcon className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {uniqueClassesInResults.length > 1 && selectedClass === "ALL" && (
                    <select
                      value={sortMode}
                      onChange={(e) =>
                        setSortMode(
                          e.target.value as "CLASS_ABSENT" | "ABSENT_ONLY",
                        )
                      }
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
                      title="Urutan Tampilan Daftar Siswa"
                    >
                      <option value="CLASS_ABSENT">Urut: Kelas &amp; Absen</option>
                      <option value="ABSENT_ONLY">Urut: Absen (01–{totalScopedCount})</option>
                    </select>
                  )}
                  <div className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
                    {totalFilteredCount > 0 ? (
                      <>
                        Menampilkan {(currentPage - 1) * pageSize + 1}–
                        {Math.min(currentPage * pageSize, totalFilteredCount)} dari{" "}
                        {totalFilteredCount} siswa
                      </>
                    ) : (
                      "0 siswa"
                    )}
                  </div>
                </div>
              </div>
              <div
                ref={scrollContainerRef}
                onMouseEnter={() => {
                  isHoveredRef.current = true;
                  setIsInteracting(true);
                }}
                onMouseLeave={() => {
                  isHoveredRef.current = false;
                  setIsInteracting(false);
                  lastTimeRef.current = performance.now();
                  pauseUntilRef.current = performance.now() + 1000;
                }}
                onTouchStart={() => {
                  isHoveredRef.current = true;
                  setIsInteracting(true);
                }}
                onTouchEnd={() => {
                  isHoveredRef.current = false;
                  setIsInteracting(false);
                  lastTimeRef.current = performance.now();
                  pauseUntilRef.current = performance.now() + 1000;
                }}
                onWheel={() => {
                  pauseUntilRef.current = performance.now() + 2500;
                }}
                className="overflow-x-auto overflow-y-auto flex-1 min-h-0 custom-scrollbar"
              >
                <table className="w-full text-left border-collapse min-w-[700px]">
                  <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 sticky top-0 z-10">
                    <tr>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                        IDENTITAS SISWA
                      </th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">
                        KELAS
                      </th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                        STATUS
                      </th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">
                        {displayExam?.config?.isOlympiadMode ? "SKOR OLIMPIADE" : "NILAI"}
                      </th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-center">
                        WAKTU
                      </th>
                      {canShowActionColumn && (
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest text-right">
                          AKSI
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                    {isInitialLoading && paginatedResults.length === 0 ? (
                      Array.from({ length: 5 }).map((_, idx) => (
                        <tr key={`loading-skeleton-${idx}`}>
                          <td colSpan={canShowActionColumn ? 6 : 5} className="px-6 py-4">
                            <div className="h-5 bg-slate-100 dark:bg-slate-700/60 rounded-lg w-full" />
                          </td>
                        </tr>
                      ))
                    ) : paginatedResults.length > 0 ? (
                      paginatedResults.map((r) => {
                        const isPlaceholder = !!r.isPlaceholder || !r.student.fullName;
                        const cleanClass =
                          extractCleanClassLabel(r.student.class, r.student.schoolName) || "-";
                        const absentInfo = getAbsentDisplayInfo(r);

                        if (isPlaceholder) {
                          return (
                            <tr
                              key={r.student.studentId}
                              className="hover:bg-slate-50/40 dark:hover:bg-slate-800/30 transition-colors opacity-75 hover:opacity-100"
                            >
                              <td className="px-6 py-4 whitespace-nowrap">
                                <div className="flex items-center gap-3">
                                  <div
                                    title={absentInfo.isTruncated ? `Absen asli: ${r.student.absentNumber}` : undefined}
                                    className="w-8 h-8 rounded-full bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center font-bold text-slate-400 dark:text-slate-500 text-xs shrink-0 tabular-nums"
                                  >
                                    {absentInfo.display}
                                  </div>
                                  <div>
                                    <div className={`text-xs font-semibold ${r.student.fullName ? "text-slate-600 dark:text-slate-300" : "text-slate-400 dark:text-slate-500 italic"}`}>
                                      {r.student.fullName || "- Belum Ada Data Siswa -"}
                                    </div>
                                    <div className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider mt-0.5 flex items-center gap-1.5 flex-wrap">
                                      <span>{r.student.schoolName || "-"}</span>
                                      {cleanClass !== "-" && (
                                        <span className="sm:hidden text-indigo-500 dark:text-indigo-400">
                                          • {cleanClass}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap text-center">
                                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider bg-slate-50/60 dark:bg-slate-800/60 px-2 py-1 rounded-md border border-slate-100 dark:border-slate-700/60">
                                  {cleanClass || "-"}
                                </span>
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500 rounded-lg text-[10px] font-bold uppercase border border-slate-200 dark:border-slate-700/60 shadow-2xs">
                                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600"></span>
                                  <span>Belum Mengerjakan</span>
                                </span>
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap text-center">
                                <span className="text-xs font-bold text-slate-300 dark:text-slate-600 font-mono">
                                  -
                                </span>
                              </td>
                              <td className="px-6 py-4 whitespace-nowrap text-center">
                                <span className="text-[10px] font-bold text-slate-300 dark:text-slate-600">
                                  -
                                </span>
                              </td>
                              {canShowActionColumn && (
                                <td className="px-6 py-4 text-right whitespace-nowrap">
                                  <div className="flex items-center justify-end pr-3 text-slate-300 dark:text-slate-600 text-xs font-bold">
                                    -
                                  </div>
                                </td>
                              )}
                            </tr>
                          );
                        }

                        const liveBroadcast = broadcastCounts[r.student.studentId];
                        const totalQuestions =
                          liveBroadcast?.total || r.totalQuestions || scorableQuestionCount;
                        const answeredCount =
                          liveBroadcast?.answered ??
                          Object.keys(r.answers || {}).filter((k) => !k.startsWith("_")).length;
                        const isOnline = onlineStudents[r.student.studentId];

                        return (
                          <tr
                            key={r.student.studentId}
                            className="hover:bg-slate-50/50 dark:hover:bg-slate-700/30 transition-colors"
                          >
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div
                                  title={absentInfo.isTruncated ? `Absen asli: ${r.student.absentNumber}` : undefined}
                                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 text-xs shrink-0 tabular-nums"
                                >
                                  {absentInfo.display}
                                </div>
                                <div>
                                  <div className="text-sm font-bold text-slate-800 dark:text-white">
                                    {r.student.fullName}
                                  </div>
                                  <div className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider mt-0.5 flex items-center gap-1.5 flex-wrap">
                                    <span>{r.student.schoolName || "-"}</span>
                                    {cleanClass !== "-" && (
                                      <span className="sm:hidden text-indigo-500 dark:text-indigo-400">
                                        • {cleanClass}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded-md border border-slate-100 dark:border-slate-700">
                                {cleanClass || "-"}
                              </span>
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              {r.status === "completed" ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-lg text-[10px] font-black uppercase border border-indigo-200 dark:border-indigo-800 shadow-sm">
                                  <CheckCircleIcon className="w-3.5 h-3.5 text-indigo-500" />
                                  <span>Sudah Selesai</span>
                                </span>
                              ) : r.status === "force_closed" ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg text-[10px] font-black uppercase border border-rose-200 dark:border-rose-800 shadow-sm">
                                  <LockClosedIcon className="w-3.5 h-3.5 text-rose-500" />
                                  <span>Terkunci</span>
                                </span>
                              ) : (
                                <div className="flex flex-col gap-1">
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 rounded-lg text-[10px] font-black uppercase border border-emerald-200 dark:border-emerald-800 shadow-sm">
                                    <span className="w-2 h-2 bg-emerald-500 rounded-full"></span>
                                    <span>Sedang Mengerjakan</span>
                                    {isOnline && displayExam?.config?.disableRealtime === false ? (
                                      <span className="text-[8px] px-1.5 py-0.5 bg-emerald-200/60 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 rounded font-black tracking-widest ml-0.5">
                                        ONLINE
                                      </span>
                                    ) : null}
                                  </span>
                                  {displayExam?.config?.disableRealtime === false && totalQuestions > 0 && (
                                    <div className="flex items-center gap-1.5 text-[9px] text-slate-400 dark:text-slate-500 font-bold pl-0.5">
                                      <div className="w-16 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                        <div
                                          className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                                          style={{
                                            width: `${Math.min(100, Math.round((answeredCount / totalQuestions) * 100))}%`,
                                          }}
                                        />
                                      </div>
                                      <span>
                                        {answeredCount}/{totalQuestions} Soal
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>

                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              {(() => {
                                const isOlympiad = !!displayExam?.config?.isOlympiadMode;
                                const liveScore =
                                  typeof r.score === "number" && !isNaN(r.score)
                                    ? Math.round(r.score) || 0
                                    : 0;
                                return (
                                  <span className={`text-sm font-black font-mono px-2 py-1 rounded ${
                                    isOlympiad
                                      ? (liveScore > 0 ? "text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40" : liveScore < 0 ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40" : "text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800")
                                      : "text-indigo-600 dark:text-indigo-400 bg-indigo-50/50 dark:bg-indigo-900/10"
                                  }`}>
                                    {liveScore}{isOlympiad ? " pt" : ""}
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              {r.status === "completed" ? (
                                <span className="text-[10px] font-black text-slate-400 uppercase">Selesai</span>
                              ) : r.timestamp ? (
                                <span className="text-[10px] font-black text-slate-500 font-mono">
                                  {getRelativeTime(r.timestamp)}
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-slate-300">-</span>
                              )}
                            </td>

                            {canShowActionColumn && (
                              <td className="px-6 py-4 text-right whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1 sm:gap-2">
                                  {/* Edit Data Siswa: Pemilik & Pengawas */}
                                  <button
                                    onClick={() =>
                                      setEditingStudent({
                                        id: r.id,
                                        studentId: r.student.studentId,
                                        fullName: r.student.fullName,
                                        schoolName: r.student.schoolName,
                                        class: r.student.class,
                                        absentNumber: r.student.absentNumber,
                                      })
                                    }
                                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 rounded-lg transition-colors"
                                    title="Edit Data Siswa"
                                  >
                                    <PencilIcon className="w-4 h-4" />
                                  </button>

                                  {/* Hapus Data Siswa: Hanya Pemilik */}
                                  {isOwner && (
                                    <button
                                      onClick={() =>
                                        handleDeleteStudent(
                                          r.student.studentId,
                                          r.student.fullName,
                                        )
                                      }
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors"
                                      title="Hapus Data Siswa"
                                    >
                                      <TrashIcon className="w-4 h-4" />
                                    </button>
                                  )}

                                  {/* Buka Kunci & Buat Token: Pemilik & Pengawas */}
                                  {r.status !== "completed" &&
                                    displayExam.config.examMode !== "PR" && (
                                      <div className="flex items-center gap-1 border-l pl-2 border-slate-100 dark:border-slate-700 ml-1">
                                        {r.status === "force_closed" ? (
                                          <button
                                            onClick={() =>
                                              requiresUnlockCode(displayExam.config)
                                                ? handleGenerateToken(
                                                    r.student.studentId,
                                                    r.student.fullName,
                                                  )
                                                : handleUnlockWithoutCode(
                                                    r.student.studentId,
                                                    r.student.fullName,
                                                  )
                                            }
                                            title={
                                              requiresUnlockCode(displayExam.config)
                                                ? "Buat token 4 angka untuk membuka kunci siswa"
                                                : "Buka kunci langsung agar siswa lanjut tanpa kode"
                                            }
                                            className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-[10px] font-black uppercase rounded-lg transition-all shadow-sm active:scale-95 flex items-center gap-1"
                                          >
                                            <LockOpenIcon className="w-3 h-3" />
                                            <span>
                                              {requiresUnlockCode(displayExam.config)
                                                ? "Buka Kunci"
                                                : "Izinkan Lanjut"}
                                            </span>
                                          </button>
                                        ) : (
                                          (displayExam.config.detectBehavior !== false &&
                                            displayExam.config.continueWithPermission !== false) &&
                                          (requiresUnlockCode(displayExam.config) ? (
                                            <button
                                              onClick={() =>
                                                handleGenerateToken(
                                                  r.student.studentId,
                                                  r.student.fullName,
                                                )
                                              }
                                              className="px-3 py-1.5 bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 text-[10px] font-black uppercase rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-700 dark:hover:text-indigo-300 transition-all border border-indigo-200 dark:border-indigo-800 shadow-sm active:scale-95"
                                            >
                                              Buat Token
                                            </button>
                                          ) : (
                                            <button
                                              onClick={() =>
                                                handleUnlockWithoutCode(
                                                  r.student.studentId,
                                                  r.student.fullName,
                                                  { isDeviceReset: true },
                                                )
                                              }
                                              title="Reset kunci perangkat agar siswa dapat lanjut tanpa kode"
                                              className="px-3 py-1.5 bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/30 hover:text-emerald-700 dark:hover:text-emerald-300 transition-all border border-emerald-200 dark:border-emerald-800 shadow-sm active:scale-95"
                                            >
                                              Izinkan Pindah
                                            </button>
                                          ))
                                        )}

                                        {/* Hentikan Ujian: Hanya Pemilik */}
                                        {isOwner && (
                                          <button
                                            onClick={() =>
                                              handleFinishStudentExam(
                                                r.student.studentId,
                                                r.student.fullName,
                                              )
                                            }
                                            className="px-3 py-1.5 bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 text-[10px] font-black uppercase rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-all border border-rose-200 dark:border-rose-800 shadow-sm active:scale-95"
                                          >
                                            Hentikan
                                          </button>
                                        )}
                                      </div>
                                    )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={canShowActionColumn ? 6 : 5} className="px-6 py-20 text-center">
                          <div className="flex flex-col items-center justify-center text-slate-300 dark:text-slate-600 gap-2">
                            <UserIcon className="w-8 h-8 opacity-20" />
                            <span className="text-sm font-medium italic">
                              {searchQuery.trim()
                                ? `Tidak ada siswa yang cocok dengan "${searchQuery.trim()}"`
                                : "Belum ada siswa yang bergabung..."}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 dark:text-slate-500 font-medium flex flex-wrap justify-between items-center gap-2 sticky bottom-0">
                <div className="flex items-center gap-3 flex-wrap">
                  <span>Total: {totalScopedCount} Siswa</span>
                  {totalFilteredCount > 5 && (
                    <button
                      type="button"
                      onClick={() => setAutoScrollEnabled(!autoScrollEnabled)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[10px] font-bold transition-all shadow-xs ${
                        autoScrollEnabled
                          ? isInteracting
                            ? "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300"
                            : "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300"
                          : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                      }`}
                      title={
                        autoScrollEnabled
                          ? isInteracting
                            ? "Auto-scroll dijeda otomatis karena kursor berada di atas tabel"
                            : "Auto-scroll sedang aktif (akan otomatis berhenti jika kursor diarahkan)"
                          : "Klik untuk mengaktifkan auto-scroll"
                      }
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          autoScrollEnabled
                            ? isInteracting
                              ? "bg-amber-500"
                              : "bg-indigo-500"
                            : "bg-slate-400"
                        }`}
                      ></span>
                      <span>
                        {autoScrollEnabled
                          ? isInteracting
                            ? "Auto-Scroll: Jeda (Kursor Aktif)"
                            : "Auto-Scroll: Aktif"
                          : "Auto-Scroll: Nonaktif"}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  {totalPages > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePageChange(Math.max(1, currentPage - 1))}
                        disabled={currentPage <= 1}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        Sebelumnya
                      </button>
                      <span className="px-2 font-bold text-slate-600 dark:text-slate-300">
                        Hal {currentPage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handlePageChange(Math.min(totalPages, currentPage + 1))
                        }
                        disabled={currentPage >= totalPages}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        Berikutnya
                      </button>
                    </div>
                  )}
                  <span>Updated: {new Date().toLocaleTimeString()}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modular Sub-modals (Conditionally mounted ONLY when opened) */}
      {isShareModalOpen && (
        <ShareModal
          isOpen={isShareModalOpen}
          onClose={() => setIsShareModalOpen(false)}
          liveUrl={liveUrl}
          proctorUrl={proctorUrl}
          examCode={displayExam.code}
        />
      )}

      {isJoinQrModalOpen && (
        <JoinQRModal
          isOpen={isJoinQrModalOpen}
          onClose={() => setIsJoinQrModalOpen(false)}
          joinUrl={joinUrl}
          examCode={displayExam.code}
        />
      )}

      {isGuideModalOpen && (
        <GuideModal
          isOpen={isGuideModalOpen}
          onClose={() => setIsGuideModalOpen(false)}
          examMode={displayExam.config.examMode}
        />
      )}

      {!!editingStudent && (
        <ManualEditStudentModal
          isOpen={!!editingStudent}
          onClose={() => setEditingStudent(null)}
          student={editingStudent}
          onSave={handleUpdateStudentSubmit}
        />
      )}

      {!!generatedTokenData && (
        <GeneratedTokenPopup
          isOpen={!!generatedTokenData}
          onClose={() => setGeneratedTokenData(null)}
          tokenData={generatedTokenData}
        />
      )}

      {isAddTimeOpen && (
        <AddTimeModal
          isOpen={isAddTimeOpen}
          onClose={() => setIsAddTimeOpen(false)}
          addTimeValue={addTimeValue}
          setAddTimeValue={setAddTimeValue}
          onSubmit={handleAddTimeSubmit}
        />
      )}

      {isPrintModalOpen && (
        <PrintSoalModal
          isOpen={isPrintModalOpen}
          onClose={() => setIsPrintModalOpen(false)}
          exam={displayExam}
          teacherProfile={teacherProfile}
        />
      )}

      {isKisiKisiModalOpen && (
        <PrintKisiKisiModal
          isOpen={isKisiKisiModalOpen}
          onClose={() => setIsKisiKisiModalOpen(false)}
          exam={
            kisiKisiQuestions.length > 0 && !displayExam.questions?.some((q) => Boolean(q?.questionText?.trim()))
              ? { ...displayExam, questions: kisiKisiQuestions }
              : displayExam
          }
          teacherProfile={teacherProfile}
        />
      )}

      {confirmDialog?.isOpen && (
        <div
          data-math-ignore="true"
          className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-sm p-6 border border-slate-100 dark:border-slate-700 animate-slide-up">
            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-2">Konfirmasi</h3>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mb-6">{confirmDialog.message}</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setConfirmDialog((prev: any) => ({ ...prev, isOpen: false }))}
                className="px-4 py-2 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                Batal
              </button>
              <button
                onClick={confirmDialog.onConfirm}
                className="px-4 py-2 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-all active:scale-95"
              >
                Lanjutkan
              </button>
            </div>
          </div>
        </div>
      )}

      {alertDialog?.isOpen && (
        <div
          data-math-ignore="true"
          className="fixed inset-0 z-[100] bg-slate-900/60 flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-sm p-6 border border-slate-100 dark:border-slate-700 animate-slide-up text-center">
            <h3 className="text-lg font-black text-slate-800 dark:text-white mb-2">Pemberitahuan</h3>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mb-6">{alertDialog.message}</p>
            <button
              onClick={() => setAlertDialog((prev: any) => ({ ...prev, isOpen: false }))}
              className="px-6 py-2 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-all active:scale-95 w-full"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
};
