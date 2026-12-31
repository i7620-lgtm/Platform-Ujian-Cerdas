import React, { useState, useMemo, useEffect } from "react";
import {
  ArrowLeftIcon,
  UserIcon,
  QrCodeIcon,
  CheckCircleIcon,
  LockClosedIcon,
  SunIcon,
  MoonIcon,
  ChevronDownIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  SparklesIcon,
} from "../Icons";
import type { Student, Exam, Result, ExamConfig } from "../../types";
import { useStudentEntryForm, parseClassConfig } from "./useStudentEntryForm";
import { QrScannerModal } from "./QrScannerModal";
import { UnlockForm } from "./UnlockForm";
import { StudentInvitationCard } from "./StudentInvitationCard";
import { useStudentScheduleStore } from "../../stores/studentScheduleStore";
import { calculateStudentAccess } from "../../utils/scheduleUtils";
import { StudentDialogModal } from "./StudentDialogModal";
import { detectInAppBrowser } from "../../utils/platformUtils";
import { showToast } from "../../stores/feedbackStore";
import { requiresUnlockCode } from "../../utils/studentLockState";

interface StudentEntryFormProps {
  onLoginSuccess: (examCode: string, student: Student) => void;
  onViewResult?: (
    examCode: string,
    student: Student,
    existingResult?: Result | null,
    fallbackConfig?: ExamConfig | null,
  ) => void | Promise<void>;
  onBack: () => void;
  isDarkMode?: boolean;
  toggleTheme?: () => void;
  initialCode?: string;
}

export const StudentEntryForm: React.FC<StudentEntryFormProps> = ({
  onLoginSuccess,
  onViewResult,
  onBack,
  isDarkMode,
  toggleTheme,
  initialCode,
}) => {
  const {
    isLoading,
    isLocked,
    lockReason,
    availableClasses,
    registeredData,
    isQrScannerOpen,
    setIsQrScannerOpen,
    examCode,
    setExamCode,
    fullName,
    setFullName,
    schoolName,
    setSchoolName,
    studentClass,
    setStudentClass,
    absentNumber,
    setAbsentNumber,
    isCheckingCode,
    codeDetectionStatus,
    detectedExamSubject,
    isExamDetected,
    areIdentityFieldsLocked,
    error,
    unlockError,
    setUnlockError,
    isUnlocking,
    isFocused,
    setIsFocused,
    examCodeInputRef,
    nameInputRef,
    absentLimit,
    absentOptions,
    handleAbsentNumberChange,
    handleClassChange,
    handleFullNameChange,
    handleSelectStudent,
    nameSuggestions,
    availableSchools,
    filteredClasses,
    filteredStudents,
    handleQrScan,
    handleSubmit,
    handleUnlockAndResume,
    handleCheckPermissionAndResume,
    setIsLocked,
    setLockReason,
    pendingStudentData,
    setPendingStudentData,
    setIsLoading,
    activeMatchedSession,
    openMatchedResult,
    openForceClosedUnlock,
    retakeChoiceData,
    setRetakeChoiceData,
    handleRetakeChoiceViewResult,
    handleRetakeChoiceStartOver,
    prepareRetakeSession,
  } = useStudentEntryForm({ initialCode, onLoginSuccess, onViewResult });

  const [isNameDropdownOpen, setIsNameDropdownOpen] = useState(false);
  const [dismissedInAppBanner, setDismissedInAppBanner] = useState(false);
  const inAppInfo = useMemo(() => detectInAppBrowser(), []);

  useEffect(() => {
    if (!pendingStudentData && !retakeChoiceData) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (pendingStudentData) {
          setPendingStudentData(null);
          setIsLoading(false);
        } else if (retakeChoiceData) {
          setRetakeChoiceData(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingStudentData, retakeChoiceData, setPendingStudentData, setIsLoading, setRetakeChoiceData]);

  const handleCopyExamLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast({
        message: "Tautan ujian disalin. Tempel di aplikasi Safari atau Chrome.",
        tone: "success",
      });
    } catch {
      showToast({
        message: "Salin alamat dari bilah browser lalu buka di Safari atau Chrome.",
        tone: "info",
      });
    }
  };

  const filteredSuggestions = useMemo(() => {
    if (!nameSuggestions || nameSuggestions.length === 0) return [];
    if (!fullName || fullName.trim() === "") return nameSuggestions;
    const q = fullName.toLowerCase().trim();
    const matches = nameSuggestions.filter((s) => {
      const matchName = s.student_name.toLowerCase().includes(q);
      const matchAbsent = String(s.absent_number || "").includes(q);
      const matchClass = (s.class_name || "").toLowerCase().includes(q);
      return matchName || matchAbsent || matchClass;
    });
    return matches.length > 0 ? matches : nameSuggestions;
  }, [nameSuggestions, fullName]);

  const [invitationData, setInvitationData] = useState<{
    exam: Exam;
    student: Student;
  } | null>(null);
  const [isEnteringExam, setIsEnteringExam] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const liveAccessResult = useStudentScheduleStore((s) => s.accessResult);

  const handleEnterFromInvitation = () => {
    if (!invitationData) return;
    const check = calculateStudentAccess(
      invitationData.exam.config,
      invitationData.student.class,
      new Date(),
      invitationData.student.schoolName,
    );
    if (!check.canAccess) {
      setScheduleNotice(check.message);
      return;
    }
    setIsEnteringExam(true);
    useStudentScheduleStore.getState().stopTimer();
    onLoginSuccess(invitationData.exam.code, invitationData.student);
    setInvitationData(null);
    setIsEnteringExam(false);
  };

  const handleBackFromInvitation = () => {
    useStudentScheduleStore.getState().stopTimer();
    setInvitationData(null);
  };

  if (invitationData && liveAccessResult) {
    return (
      <>
        <StudentInvitationCard
          exam={invitationData.exam}
          student={invitationData.student}
          accessResult={liveAccessResult}
          onEnterExam={handleEnterFromInvitation}
          onBack={handleBackFromInvitation}
          isEntering={isEnteringExam}
        />
        <StudentDialogModal
          isOpen={!!scheduleNotice}
          variant="warning"
          title="Jadwal Sesi Belum Dibuka"
          message={scheduleNotice || ""}
          confirmLabel="Mengerti"
          onClose={() => setScheduleNotice(null)}
        />
      </>
    );
  }

  if (isLocked) {
    const lockRequiresCode = requiresUnlockCode(pendingStudentData?.config);
    const lockedTitle =
      lockReason === "force_closed"
        ? "Sesi Dihentikan Paksa"
        : lockReason === "other_device"
          ? "Sesi Aktif di Perangkat Lain"
          : "Sesi Terkunci";

    return (
      <main className="min-h-[100dvh] w-full flex flex-col items-center justify-center bg-[#FAFAFA] dark:bg-slate-950 relative font-sans safe-pt safe-pb transition-colors duration-300">
        <div aria-hidden="true" className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] bg-gradient-to-br from-rose-50/60 to-orange-50/60 dark:from-rose-900/20 dark:to-orange-900/20 rounded-full blur-[100px] animate-pulse"></div>
        </div>
        <div className="w-full max-w-[420px] px-4 relative z-10 py-10 my-auto">
          <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-6 sm:p-8 rounded-[2rem] shadow-[0_20px_60px_-15px_rgba(0,0,0,0.03)] dark:shadow-none border border-white dark:border-slate-800 ring-1 ring-slate-50 dark:ring-slate-800 text-center">
            <div aria-hidden="true" className="inline-flex items-center justify-center w-16 h-16 bg-rose-50 dark:bg-rose-900/30 text-rose-500 dark:text-rose-400 rounded-full mb-4 ring-8 ring-rose-50/50 dark:ring-rose-900/20">
              <LockClosedIcon className="w-8 h-8" />
            </div>
            <h1 className="text-xl font-black text-slate-800 dark:text-white mb-2 tracking-tight">
              {lockedTitle}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
              {error
                ? error
                : lockRequiresCode
                  ? `Akun "${fullName}" (Kelas ${studentClass}, Nomor ${absentNumber}) sedang aktif atau dihentikan paksa.`
                  : `Akun "${fullName}" (Kelas ${studentClass}, Nomor ${absentNumber}) sedang terkunci dan menunggu izin lanjut dari pengawas/guru tanpa kode.`}
              {lockRequiresCode && !error?.includes("Token") && (
                <>
                  <br />
                  Masukkan <strong>Token Buka Kunci 4 angka</strong> dari pengawas.
                </>
              )}
            </p>
            <UnlockForm
              onUnlock={handleUnlockAndResume}
              requiresCode={lockRequiresCode}
              lockReason={lockReason}
              onCheckPermission={handleCheckPermissionAndResume}
              errorMessage={unlockError}
              onClearError={() => setUnlockError("")}
              isSubmitting={isUnlocking}
              onCancel={() => {
                setUnlockError("");
                setIsLocked(false);
                setLockReason(null);
                setPendingStudentData(null);
                setIsLoading(false);
              }}
            />
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden overflow-y-auto overscroll-y-contain flex flex-col justify-between items-center bg-[#FAFAFA] dark:bg-slate-950 relative font-sans selection:bg-indigo-100 selection:text-indigo-800 safe-pt safe-pb safe-px transition-colors duration-300 select-none">
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute top-[-10%] left-[-10%] w-[60%] h-[60%] bg-gradient-to-br from-indigo-50/60 to-purple-50/60 dark:from-indigo-900/20 dark:to-purple-900/20 rounded-full blur-[100px] animate-pulse"
          style={{ animationDuration: "8s" }}
        ></div>
        <div
          className="absolute bottom-[-10%] right-[-10%] w-[60%] h-[60%] bg-gradient-to-tl from-blue-50/60 to-emerald-50/60 dark:from-blue-900/20 dark:to-emerald-900/20 rounded-full blur-[100px] animate-pulse"
          style={{ animationDuration: "10s" }}
        ></div>
      </div>

      {toggleTheme && (
        <div className="fixed top-[calc(0.875rem+env(safe-area-inset-top,0px))] sm:top-[calc(1.25rem+env(safe-area-inset-top,0px))] right-[calc(0.875rem+env(safe-area-inset-right,0px))] sm:right-[calc(1.5rem+env(safe-area-inset-right,0px))] z-50">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDarkMode ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
            aria-pressed={Boolean(isDarkMode)}
            className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/80 dark:bg-slate-800/80 backdrop-blur-md text-slate-500 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all shadow-sm border border-white/20 dark:border-slate-700 active:scale-95 cursor-pointer"
          >
            {isDarkMode ? (
              <SunIcon aria-hidden="true" className="w-4 h-4 sm:w-5 sm:h-5" />
            ) : (
              <MoonIcon aria-hidden="true" className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
          </button>
        </div>
      )}

      {/* Main Container Layout (Adaptive 2-Column for Landscape/Desktop) */}
      <main aria-label="Formulir masuk ujian siswa" className="w-full max-w-4xl px-4 sm:px-6 relative z-10 flex-1 flex flex-col justify-center items-center py-4 sm:py-6">
        {inAppInfo.isInApp && !dismissedInAppBanner && (
          <div className="w-full max-w-[420px] lg:max-w-2xl mb-3 p-3 rounded-2xl bg-amber-50/95 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-100 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 text-left">
              <ExclamationTriangleIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-snug font-medium">
                Terbuka di browser <strong>{inAppInfo.appName}</strong>. Agar kamera QR lancar & progres ujian tidak terpisah, buka tautan di <strong>Safari / Chrome</strong>.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={handleCopyExamLink}
                className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Salin Tautan
              </button>
              <button
                type="button"
                onClick={() => setDismissedInAppBanner(true)}
                className="px-2 py-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-200/50 dark:hover:bg-amber-900/40 text-[11px] font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
        <div className="w-full flex flex-col landscape:flex-row lg:flex-row items-center justify-center gap-4 sm:gap-6 lg:gap-8 animate-gentle-slide">
          
          {/* Kolom Kiri Hero (Tampil di Desktop & Landscape) */}
          <div className="hidden landscape:flex lg:flex flex-col items-start text-left max-w-xs shrink-0 space-y-3">
            <button
              onClick={onBack}
              className="group flex items-center gap-2 text-slate-400 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 text-[10px] font-bold uppercase tracking-widest transition-all mb-1"
            >
              <div className="w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 flex items-center justify-center shadow-xs group-hover:scale-110 transition-transform">
                <ArrowLeftIcon className="w-3 h-3" />
              </div>
              <span>Kembali</span>
            </button>

            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-white dark:bg-slate-800 shadow-[0_10px_20px_-5px_rgba(79,70,229,0.15)] dark:shadow-none text-indigo-600 dark:text-indigo-400 border border-indigo-50 dark:border-slate-700 relative overflow-hidden">
              <div className="absolute inset-0 bg-indigo-50/50 dark:bg-indigo-900/20 rounded-2xl transform rotate-45 translate-y-6 translate-x-6"></div>
              <UserIcon className="w-6 h-6 relative z-10" />
            </div>

            <div>
              <h2 className="text-2xl font-black text-slate-800 dark:text-white tracking-tight">
                Selamat Datang
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-xs font-medium leading-relaxed mt-1">
                Siapkan diri untuk ujian hari ini. Masukkan kode ujian terlebih dahulu, lalu lengkapi identitas Anda.
              </p>
            </div>
          </div>

          {/* Form Card */}
          <div className="w-full max-w-[420px] shrink-0">
            {/* Tombol kembali khusus Portrait Mobile */}
            <button
              onClick={onBack}
              className="landscape:hidden lg:hidden group self-start flex items-center gap-2 text-slate-400 dark:text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 mb-2.5 text-[10px] font-bold uppercase tracking-widest transition-all pl-1"
            >
              <div className="w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 flex items-center justify-center shadow-xs group-hover:scale-110 transition-transform">
                <ArrowLeftIcon className="w-3 h-3" />
              </div>
              <span>Kembali</span>
            </button>

            <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl p-5 sm:p-7 rounded-[2rem] shadow-[0_20px_60px_-15px_rgba(0,0,0,0.03)] dark:shadow-black/20 border border-white dark:border-slate-800 ring-1 ring-slate-50 dark:ring-slate-800">
              <div className="text-center mb-4 landscape:hidden lg:hidden">
                <div className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-white dark:bg-slate-800 shadow-xs mb-2 text-indigo-600 dark:text-indigo-400 border border-indigo-50 dark:border-slate-700 relative overflow-hidden">
                  <UserIcon className="w-5 h-5 relative z-10" />
                </div>
                <h2 className="text-lg font-black text-slate-800 dark:text-white tracking-tight">
                  Selamat Datang
                </h2>
                <p className="text-slate-400 dark:text-slate-500 text-[11px] font-medium">
                  Siapkan diri untuk ujian hari ini.
                </p>
              </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {/* Bagian Akses Ujian (Kode Ujian di Paling Atas) */}
            <div className="space-y-2">
              <div className="flex items-center gap-4 pb-0.5">
                <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                  Kode Ujian
                </div>
                <div aria-hidden="true" className="h-px bg-slate-100 dark:bg-slate-800 flex-1"></div>
              </div>

              <div
                className={`relative group transition-all duration-300 ${isFocused === "code" ? "scale-[1.02]" : ""}`}
              >
                <div
                  aria-hidden="true"
                  className={`absolute -inset-0.5 bg-gradient-to-r from-indigo-500 to-purple-500 rounded-xl opacity-0 group-hover:opacity-20 transition duration-500 blur ${isFocused === "code" ? "opacity-30" : ""}`}
                ></div>
                <div
                  className={`relative bg-white dark:bg-slate-900 rounded-xl p-1 flex items-center shadow-sm border transition-colors ${
                    codeDetectionStatus === "not_found"
                      ? "border-rose-300 dark:border-rose-700"
                      : isExamDetected
                        ? "border-emerald-300 dark:border-emerald-700"
                        : isFocused === "code"
                          ? "border-indigo-200 dark:border-indigo-500"
                          : "border-slate-100 dark:border-slate-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setIsQrScannerOpen(true)}
                    aria-label="Pindai QR Code ujian"
                    className="w-11 h-11 flex items-center justify-center rounded-lg bg-slate-50 dark:bg-slate-800 text-indigo-500 dark:text-indigo-400 shrink-0 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-colors cursor-pointer active:scale-95"
                    title="Pindai QR Code"
                  >
                    <QrCodeIcon aria-hidden="true" className="w-5 h-5" />
                  </button>
                  <div aria-hidden="true" className="h-6 w-px bg-slate-100 dark:bg-slate-800 mx-2"></div>
                  <label htmlFor="entry-exam-code" className="sr-only">
                    Kode Ujian
                  </label>
                  <input
                    id="entry-exam-code"
                    ref={examCodeInputRef}
                    type="text"
                    value={examCode}
                    onChange={(e) => setExamCode(e.target.value)}
                    onFocus={() => setIsFocused("code")}
                    onBlur={() => setIsFocused(null)}
                    className="w-full bg-transparent py-2 text-center font-code text-lg font-bold tracking-[0.25em] text-slate-800 dark:text-slate-100 placeholder:text-slate-200 dark:placeholder:text-slate-700 outline-none uppercase"
                    placeholder={isCheckingCode ? "CARI..." : "KODE"}
                    autoComplete="off"
                    maxLength={6}
                    required
                  />
                </div>
              </div>

              {/* Status Deteksi Kode Ujian */}
              <div className="min-h-[20px] px-1">
                {codeDetectionStatus === "checking" || isCheckingCode ? (
                  <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                    <ArrowPathIcon aria-hidden="true" className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Memeriksa kode ujian...</span>
                  </p>
                ) : isExamDetected ? (
                  <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircleIcon aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Kode terdeteksi{detectedExamSubject ? ` • ${detectedExamSubject}` : " — silakan isi identitas di bawah"}
                    </span>
                  </p>
                ) : codeDetectionStatus === "not_found" ? (
                  <p role="status" className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                    <ExclamationTriangleIcon aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                    <span>Kode ujian tidak ditemukan atau belum aktif.</span>
                  </p>
                ) : codeDetectionStatus === "network_error" ? (
                  <p role="status" className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                    <ExclamationTriangleIcon aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                    <span>Gagal memeriksa kode ujian. Periksa koneksi internet Anda.</span>
                  </p>
                ) : (
                  <p className="text-[11px] font-medium text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <LockClosedIcon aria-hidden="true" className="w-3 h-3 shrink-0" />
                    <span>Isi 6 karakter kode ujian terlebih dahulu untuk membuka kolom identitas.</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-4 py-0.5">
              <div aria-hidden="true" className="h-px bg-slate-100 dark:bg-slate-800 flex-1"></div>
              <div className="text-[10px] font-bold text-slate-300 dark:text-slate-600 uppercase tracking-widest">
                Identitas Peserta
              </div>
              <div aria-hidden="true" className="h-px bg-slate-100 dark:bg-slate-800 flex-1"></div>
            </div>

            <div className={`space-y-3 transition-opacity duration-200 ${areIdentityFieldsLocked ? "opacity-60" : "opacity-100"}`}>
              <div
                className={`transition-all duration-300 rounded-xl bg-slate-50 dark:bg-slate-950 border ${
                  areIdentityFieldsLocked
                    ? "border-slate-200/70 dark:border-slate-800/80 cursor-not-allowed"
                    : isFocused === "school"
                      ? "bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-500 shadow-[0_4px_20px_-4px_rgba(79,70,229,0.1)] ring-4 ring-indigo-500/5 dark:ring-indigo-500/20"
                      : "border-transparent dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900"
                }`}
              >
                <div className="px-4 pt-2">
                  <label htmlFor="entry-school" className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-0.5">
                    Asal Sekolah
                  </label>
                  {availableSchools.length > 0 ? (
                    <div className="relative group">
                      <select
                        id="entry-school"
                        value={schoolName}
                        disabled={areIdentityFieldsLocked}
                        onChange={(e) => {
                          setSchoolName(e.target.value);
                          setStudentClass("");
                        }}
                        onFocus={() => setIsFocused("school")}
                        onBlur={() => setIsFocused(null)}
                        className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 focus:ring-0 outline-none appearance-none cursor-pointer disabled:cursor-not-allowed"
                        required
                      >
                        <option value="" disabled className="dark:bg-slate-900">
                          Pilih Sekolah...
                        </option>
                        {availableSchools.map((s) => (
                          <option
                            key={s}
                            value={s}
                            className="dark:bg-slate-900"
                          >
                            {s}
                          </option>
                        ))}
                      </select>
                      <div aria-hidden="true" className="absolute right-0 top-0 text-slate-400 pointer-events-none">
                        <ChevronDownIcon className="w-4 h-4" />
                      </div>
                    </div>
                  ) : (
                    <input
                      id="entry-school"
                      type="text"
                      value={schoolName}
                      disabled={areIdentityFieldsLocked}
                      onChange={(e) => setSchoolName(e.target.value)}
                      onFocus={() => setIsFocused("school")}
                      onBlur={() => setIsFocused(null)}
                      className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:ring-0 outline-none disabled:cursor-not-allowed"
                      placeholder={areIdentityFieldsLocked ? "Terkunci — isi kode dulu" : "Nama sekolah..."}
                      required
                    />
                  )}
                </div>
              </div>

              <div
                className={`relative transition-all duration-300 rounded-xl bg-slate-50 dark:bg-slate-950 border ${
                  areIdentityFieldsLocked
                    ? "border-slate-200/70 dark:border-slate-800/80 cursor-not-allowed"
                    : isFocused === "name" || isNameDropdownOpen
                      ? "bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-500 shadow-[0_4px_20px_-4px_rgba(79,70,229,0.1)] ring-4 ring-indigo-500/5 dark:ring-indigo-500/20"
                      : "border-transparent dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900"
                }`}
              >
                <div className="px-4 pt-2">
                  <label htmlFor="entry-fullname" className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-0.5 text-left">
                    Nama Lengkap
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="entry-fullname"
                      ref={nameInputRef}
                      type="text"
                      role={isExamDetected && nameSuggestions.length > 0 ? "combobox" : undefined}
                      aria-autocomplete={isExamDetected && nameSuggestions.length > 0 ? "list" : undefined}
                      aria-expanded={isExamDetected && nameSuggestions.length > 0 ? (isNameDropdownOpen && filteredSuggestions.length > 0) : undefined}
                      aria-controls={isExamDetected && nameSuggestions.length > 0 ? "entry-name-listbox" : undefined}
                      value={fullName}
                      disabled={areIdentityFieldsLocked}
                      onChange={(e) => {
                        if (areIdentityFieldsLocked) return;
                        handleFullNameChange(e.target.value);
                        setIsNameDropdownOpen(true);
                      }}
                      onFocus={() => {
                        if (areIdentityFieldsLocked) return;
                        setIsFocused("name");
                        setIsNameDropdownOpen(true);
                      }}
                      onBlur={() => {
                        setIsFocused(null);
                        setTimeout(() => setIsNameDropdownOpen(false), 200);
                      }}
                      className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:ring-0 outline-none text-left disabled:cursor-not-allowed"
                      placeholder={areIdentityFieldsLocked ? "Terkunci — isi kode dulu" : "Ketik atau pilih nama..."}
                      required
                    />
                    {isExamDetected && nameSuggestions.length > 0 && (
                      <button
                        type="button"
                        disabled={areIdentityFieldsLocked}
                        aria-label="Tampilkan atau sembunyikan daftar nama siswa"
                        aria-expanded={isNameDropdownOpen}
                        onClick={() => setIsNameDropdownOpen((prev) => !prev)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 pb-2 pl-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ChevronDownIcon
                          aria-hidden="true"
                          className={`w-4 h-4 transition-transform duration-200 ${
                            isNameDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                    )}
                  </div>
                </div>

                {isExamDetected && isNameDropdownOpen && filteredSuggestions.length > 0 && (
                  <div
                    id="entry-name-listbox"
                    role="listbox"
                    aria-label="Daftar saran siswa"
                    data-scrollable="true"
                    onPointerDown={(e) => e.preventDefault()}
                    onTouchStart={(e) => e.stopPropagation()}
                    className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-h-56 overflow-y-auto overscroll-contain z-50 py-1.5 divide-y divide-slate-100 dark:divide-slate-800"
                  >
                    {filteredSuggestions.map((s, idx) => {
                      const isSelected =
                        fullName.trim().toLowerCase() ===
                        s.student_name.trim().toLowerCase();
                      return (
                        <button
                          key={s.id != null ? `${s.id}-${idx}` : `${s.class_name}-${s.absent_number}-${s.student_name}-${idx}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            handleSelectStudent(s);
                            setIsNameDropdownOpen(false);
                          }}
                          className={`w-full px-4 py-2.5 min-h-[44px] text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                            isSelected
                              ? "bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-800 dark:text-slate-200"
                          }`}
                        >
                          <div className="flex flex-col min-w-0 text-left">
                            <span className="text-sm font-semibold truncate text-left">
                              {s.student_name}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 text-left">
                              {!studentClass ? (
                                <>
                                  Kelas{" "}
                                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                    {s.class_name}
                                  </span>{" "}
                                  • Nomor:{" "}
                                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                    {s.absent_number || "-"}
                                  </span>
                                </>
                              ) : (
                                <>
                                  Nomor:{" "}
                                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                    {s.absent_number || "-"}
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                          {s.absent_number != null && s.absent_number !== "" && (
                            <span aria-hidden="true" className="shrink-0 text-xs px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono font-medium">
                              #{s.absent_number}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div
                  className={`transition-all duration-300 rounded-xl bg-slate-50 dark:bg-slate-950 border ${
                    areIdentityFieldsLocked
                      ? "border-slate-200/70 dark:border-slate-800/80 cursor-not-allowed"
                      : isFocused === "class"
                        ? "bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-500 shadow-[0_4px_20px_-4px_rgba(79,70,229,0.1)] ring-4 ring-indigo-500/5 dark:ring-indigo-500/20"
                        : "border-transparent dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900"
                  }`}
                >
                  <div className="px-4 pt-2">
                    <label htmlFor="entry-class" className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-0.5 text-left">
                      Kelas
                    </label>

                    {availableClasses.length > 0 ||
                    registeredData.length > 0 ? (
                      <div className="relative group">
                        <select
                          id="entry-class"
                          value={studentClass}
                          disabled={areIdentityFieldsLocked}
                          onChange={(e) => handleClassChange(e.target.value)}
                          onFocus={() => setIsFocused("class")}
                          onBlur={() => setIsFocused(null)}
                          className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 focus:ring-0 outline-none appearance-none cursor-pointer text-left disabled:cursor-not-allowed"
                          required
                        >
                          <option
                            value=""
                            disabled
                            className="dark:bg-slate-900 text-left"
                          >
                            Pilih...
                          </option>
                          {filteredClasses.map((c) => {
                            const { schoolName: sName, name } =
                              parseClassConfig(c);
                            const displayName =
                              sName && !schoolName
                                ? `${sName} - ${name}`
                                : name;
                            return (
                              <option
                                key={c}
                                value={c}
                                className="dark:bg-slate-900 text-left"
                              >
                                {displayName}
                              </option>
                            );
                          })}
                        </select>
                        <div aria-hidden="true" className="absolute right-0 top-0 text-slate-400 pointer-events-none">
                          <ChevronDownIcon className="w-4 h-4" />
                        </div>
                      </div>
                    ) : (
                      <input
                        id="entry-class"
                        type="text"
                        value={studentClass}
                        disabled={areIdentityFieldsLocked}
                        onChange={(e) => handleClassChange(e.target.value)}
                        onFocus={() => setIsFocused("class")}
                        onBlur={() => setIsFocused(null)}
                        className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:ring-0 outline-none text-left disabled:cursor-not-allowed"
                        placeholder={areIdentityFieldsLocked ? "Terkunci" : "Contoh: 9A"}
                        required
                      />
                    )}
                  </div>
                </div>

                <div
                  className={`transition-all duration-300 rounded-xl bg-slate-50 dark:bg-slate-950 border ${
                    areIdentityFieldsLocked
                      ? "border-slate-200/70 dark:border-slate-800/80 cursor-not-allowed"
                      : isFocused === "absent"
                        ? "bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-500 shadow-[0_4px_20px_-4px_rgba(79,70,229,0.1)] ring-4 ring-indigo-500/5 dark:ring-indigo-500/20"
                        : "border-transparent dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-900"
                  }`}
                >
                  <div className="px-4 pt-2">
                    <label htmlFor="entry-absent" className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-0.5 font-sans leading-none text-left">
                      Nomor
                    </label>
                    {absentOptions.length > 0 ? (
                      <div className="relative group">
                        <select
                          id="entry-absent"
                          value={absentNumber}
                          disabled={areIdentityFieldsLocked}
                          onChange={(e) => handleAbsentNumberChange(e.target.value)}
                          onFocus={() => setIsFocused("absent")}
                          onBlur={() => setIsFocused(null)}
                          className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 focus:ring-0 outline-none appearance-none cursor-pointer text-left disabled:cursor-not-allowed"
                          required
                        >
                          <option
                            value=""
                            disabled
                            className="dark:bg-slate-900 text-left"
                          >
                            Nomor...
                          </option>
                          {absentOptions.map((opt) => (
                            <option
                              key={opt.value}
                              value={opt.value}
                              className="dark:bg-slate-900 text-left"
                            >
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <div aria-hidden="true" className="absolute right-0 top-0 text-slate-400 pointer-events-none">
                          <ChevronDownIcon className="w-4 h-4" />
                        </div>
                      </div>
                    ) : (
                      <input
                        id="entry-absent"
                        type="text"
                        value={absentNumber}
                        disabled={areIdentityFieldsLocked}
                        onChange={(e) => handleAbsentNumberChange(e.target.value)}
                        onFocus={() => setIsFocused("absent")}
                        onBlur={() => setIsFocused(null)}
                        className="block w-full bg-transparent border-none p-0 pb-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600 focus:ring-0 outline-none text-left font-mono disabled:cursor-not-allowed"
                        placeholder={areIdentityFieldsLocked ? "Terkunci" : "00"}
                        required
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>

            {activeMatchedSession && (
              <div
                className={`rounded-2xl p-3.5 border text-left animate-fast-fade ${
                  activeMatchedSession.kind === "completed"
                    ? "bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-100"
                    : activeMatchedSession.kind === "queued_completed"
                      ? "bg-amber-50/90 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-100"
                      : "bg-rose-50/90 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-100"
                }`}
              >
                {activeMatchedSession.kind === "completed" && (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <CheckCircleIcon className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-black tracking-tight">
                          {activeMatchedSession.allowRetakes
                            ? "Riwayat Hasil Ditemukan (Ujian Ulang Aktif)"
                            : "Ujian Sudah Selesai Dikerjakan"}
                        </p>
                        <p className="text-[11px] leading-relaxed opacity-90 mt-0.5">
                          Data atas nama <span className="font-bold">{activeMatchedSession.student.fullName}</span>{" "}
                          ({activeMatchedSession.student.class} · No. {activeMatchedSession.student.absentNumber}) sudah tercatat selesai.
                          {activeMatchedSession.allowRetakes && activeMatchedSession.isExamClosed
                            ? " Masa pengerjaan ujian ulang telah berakhir, namun hasil terakhir tetap dapat dibuka."
                            : ""}
                        </p>
                      </div>
                    </div>

                    {activeMatchedSession.allowRetakes ? (
                      <div className="flex flex-col sm:flex-row gap-2">
                        <button
                          type="button"
                          onClick={() => openMatchedResult(activeMatchedSession)}
                          disabled={isLoading}
                          className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold tracking-wide transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          Lihat Hasil Terakhir
                        </button>
                        {!activeMatchedSession.isExamClosed && (
                          <button
                            type="button"
                            onClick={() => {
                              void prepareRetakeSession(
                                activeMatchedSession.examCode,
                                activeMatchedSession.student,
                                activeMatchedSession.config,
                              );
                            }}
                            disabled={isLoading}
                            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 text-xs font-bold tracking-wide transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-60"
                          >
                            Kerjakan Ulang
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openMatchedResult(activeMatchedSession)}
                        disabled={isLoading}
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <SparklesIcon className="w-4 h-4 shrink-0" />
                        <span>Lihat Hasil Ujian</span>
                      </button>
                    )}
                  </div>
                )}

                {(activeMatchedSession.kind === "queued_completed" ||
                  activeMatchedSession.kind === "failed_sync") && (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      {activeMatchedSession.kind === "failed_sync" ? (
                        <ExclamationTriangleIcon className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                      ) : (
                        <ArrowPathIcon className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-black tracking-tight">
                          {activeMatchedSession.kind === "failed_sync"
                            ? "Pengiriman Jawaban Gagal Sinkron"
                            : "Jawaban Menunggu Sinkronisasi Server"}
                        </p>
                        <p className="text-[11px] leading-relaxed opacity-90 mt-0.5">
                          {activeMatchedSession.kind === "failed_sync"
                            ? "Jawaban mentah Anda tersimpan aman di perangkat ini, namun pengiriman ke server gagal. Buka halaman status untuk mengirim ulang atau mengunduh Bukti JSON."
                            : "Ujian atas nama peserta ini sudah dikumpulkan dan masih berada di antrean sinkronisasi offline. Buka halaman status untuk memantau pengiriman atau mengirim ulang."}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openMatchedResult(activeMatchedSession)}
                      disabled={isLoading}
                      className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-white text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                        activeMatchedSession.kind === "failed_sync"
                          ? "bg-rose-600 hover:bg-rose-700"
                          : "bg-amber-600 hover:bg-amber-700"
                      }`}
                    >
                      <ArrowPathIcon className="w-4 h-4 shrink-0" />
                      <span>Buka Status & Bukti Jawaban</span>
                    </button>
                  </div>
                )}

                {(activeMatchedSession.kind === "force_closed" ||
                  activeMatchedSession.kind === "queued_force_closed") &&
                  (() => {
                    const matchedRequiresCode = requiresUnlockCode(activeMatchedSession.config);
                    return (
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2.5">
                          <LockClosedIcon className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-black tracking-tight">
                              {matchedRequiresCode
                                ? "Sesi Dihentikan Paksa — Menunggu Token Pengawas"
                                : "Sesi Dihentikan Paksa — Menunggu Izin Pengawas"}
                            </p>
                            <p className="text-[11px] leading-relaxed opacity-90 mt-0.5">
                              {activeMatchedSession.isExamClosed
                                ? "Sesi peserta ini terkunci karena penghentian paksa dan jadwal ujian telah berakhir atau ditutup. Hubungi pengawas/guru untuk pengecekan status sesi maupun pembukaan hasil."
                                : matchedRequiresCode
                                  ? activeMatchedSession.kind === "queued_force_closed"
                                    ? "Sesi peserta ini terkunci saat offline. Sambungkan ke internet dan minta Token Buka Kunci 4 angka dari pengawas/guru."
                                    : "Sesi peserta ini terkunci karena penghentian paksa dan menunggu Token Buka Kunci 4 angka dari pengawas/guru."
                                  : activeMatchedSession.kind === "queued_force_closed"
                                    ? "Sesi peserta ini terkunci saat offline. Sambungkan ke internet dan tunggu pengawas/guru mengizinkan lanjut tanpa kode."
                                    : "Sesi peserta ini terkunci karena penghentian paksa dan menunggu izin pengawas/guru tanpa kode."}
                            </p>
                          </div>
                        </div>
                        {!activeMatchedSession.isExamClosed && (
                          <button
                            type="button"
                            onClick={() => openForceClosedUnlock(activeMatchedSession)}
                            disabled={isLoading}
                            className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-white text-xs font-bold tracking-wide flex items-center justify-center gap-2 transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                              matchedRequiresCode
                                ? "bg-rose-600 hover:bg-rose-700"
                                : "bg-emerald-600 hover:bg-emerald-700"
                            }`}
                          >
                            <LockClosedIcon className="w-4 h-4 shrink-0" />
                            <span>
                              {matchedRequiresCode
                                ? "Masukkan Token Pengawas"
                                : "Cek Izin & Lanjutkan"}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })()}
              </div>
            )}

            {error && (
              <div role="alert" className="flex items-start gap-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-100 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-medium animate-fast-fade">
                <div aria-hidden="true" className="shrink-0 mt-0.5 w-4 h-4 rounded-full bg-rose-100 dark:bg-rose-800 flex items-center justify-center text-rose-500 dark:text-rose-300 font-bold">
                  !
                </div>
                <p>{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || isCheckingCode || !isExamDetected}
              className={`w-full bg-slate-900 dark:bg-indigo-600 text-white font-bold text-sm h-[48px] rounded-xl hover:bg-black dark:hover:bg-indigo-700 hover:shadow-xl hover:shadow-slate-200 dark:hover:shadow-indigo-900/30 transition-all active:scale-[0.98] mt-4 flex items-center justify-center gap-3 group relative overflow-hidden disabled:cursor-not-allowed ${
                !isExamDetected && !isLoading ? "disabled:opacity-45" : "disabled:opacity-75"
              }`}
            >
              {isLoading ? (
                <>
                  <span className="relative z-10">Memproses...</span>
                  <div className="absolute inset-0 bg-slate-800 dark:bg-indigo-700"></div>
                </>
              ) : (
                <>
                  <span className="relative z-10">
                    {activeMatchedSession?.kind === "completed" && !activeMatchedSession.allowRetakes
                      ? "Masuk & Lihat Hasil"
                      : activeMatchedSession?.kind === "completed" && activeMatchedSession.allowRetakes
                        ? "Pilih Hasil / Kerjakan Ulang"
                        : activeMatchedSession?.kind === "queued_completed" ||
                            activeMatchedSession?.kind === "failed_sync"
                          ? "Buka Status Jawaban"
                          : "Mulai Mengerjakan"}
                  </span>
                  <div className="absolute inset-0 bg-gradient-to-r from-indigo-600 to-indigo-600 opacity-0 group-hover:opacity-10 transition-opacity"></div>
                  <CheckCircleIcon className="w-4 h-4 text-emerald-400 dark:text-emerald-200 group-hover:text-emerald-300 transition-colors relative z-10" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  </main>

  <div className="py-2 text-center shrink-0 z-10">
        <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">
          Platform Ujian Cerdas
        </p>
      </div>

      {isQrScannerOpen && (
        <QrScannerModal
          onScanSuccess={(text) => {
            let code = text;
            try {
              const url = new URL(text);
              const joinCode = url.searchParams.get("join");
              if (joinCode) code = joinCode;
            } catch {
              /* ignore */
            }
            setExamCode(code);
            setIsQrScannerOpen(false);
          }}
          onClose={() => setIsQrScannerOpen(false)}
        />
      )}

      {pendingStudentData && (
        <div
          id="modal-konfirmasi-data-diri-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-identity-title"
          className="fixed inset-0 z-[100] bg-slate-900/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
        >
          <div
            id="modal-konfirmasi-data-diri-card"
            className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl shadow-2xl w-full max-w-md relative animate-slide-in-up border border-white dark:border-slate-700"
          >
            <div aria-hidden="true" className="flex justify-center mb-4">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-500 dark:text-indigo-400 shadow-sm">
                <UserIcon className="w-7 h-7" />
              </div>
            </div>
            <div className="text-center mb-6">
              <h3 id="confirm-identity-title" className="font-black text-slate-800 dark:text-white text-xl mb-1 tracking-tight">
                Konfirmasi Data Diri
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pastikan data di bawah ini adalah benar milik Anda sebelum memulai
                ujian.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl p-5 border border-slate-100 dark:border-slate-700/50 space-y-4 mb-6">
              <div>
                <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">
                  Nama Sekolah
                </p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {pendingStudentData.studentData.schoolName || "-"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">
                  Nama Siswa
                </p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {pendingStudentData.studentData.fullName}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">
                    Kelas
                  </p>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {pendingStudentData.studentData.class}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1 font-sans">
                    Nomor
                  </p>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200 font-mono">
                    {pendingStudentData.studentData.absentNumber}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                id="btn-bukan-kembali-modal"
                onClick={() => {
                  setPendingStudentData(null);
                  setIsLoading(false);
                }}
                className="flex-1 py-3 text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors uppercase tracking-wide min-h-[44px]"
              >
                Bukan, Kembali
              </button>
              <button
                id="btn-ya-data-benar-modal"
                onClick={() => {
                  if (pendingStudentData.config && !pendingStudentData.canResumeOvertime) {
                    const check = calculateStudentAccess(
                      pendingStudentData.config,
                      pendingStudentData.studentData.class,
                      new Date(),
                      pendingStudentData.studentData.schoolName,
                    );
                    if (
                      check.status === "OUTSIDE_DAILY_SESSION" ||
                      check.status === "NOT_STARTED_GLOBAL"
                    ) {
                      const examPreview: Exam = {
                        code: pendingStudentData.cleanExamCode,
                        config: pendingStudentData.config,
                        questions: [], // Anti-leak: jangan kirim naskah soal
                        status: "PUBLISHED",
                        authorSchool: pendingStudentData.studentData.schoolName,
                      };
                      useStudentScheduleStore
                        .getState()
                        .initScheduleMonitor(
                          examPreview,
                          pendingStudentData.studentData.class,
                          pendingStudentData.studentData.schoolName,
                        );
                      setInvitationData({
                        exam: examPreview,
                        student: pendingStudentData.studentData,
                      });
                      setPendingStudentData(null);
                      return;
                    }
                  }

                  onLoginSuccess(
                    pendingStudentData.cleanExamCode,
                    pendingStudentData.studentData,
                  );
                  setPendingStudentData(null);
                }}
                className="flex-[1.5] py-3 text-xs font-bold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-indigo-900/30 transition-all uppercase tracking-wide flex items-center justify-center gap-2 min-h-[44px]"
              >
                <CheckCircleIcon className="w-4 h-4" />
                Ya, Data Sudah Benar
              </button>
            </div>
          </div>
        </div>
      )}
      {retakeChoiceData && (
        <div
          id="modal-pilihan-ujian-ulang-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="retake-choice-title"
          className="fixed inset-0 z-[100] bg-slate-900/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
        >
          <div
            id="modal-pilihan-ujian-ulang-card"
            className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl shadow-2xl w-full max-w-md relative animate-slide-in-up border border-white dark:border-slate-700"
          >
            <div aria-hidden="true" className="flex justify-center mb-4">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 shadow-sm">
                <CheckCircleIcon className="w-7 h-7" />
              </div>
            </div>
            <div className="text-center mb-5">
              <h3 id="retake-choice-title" className="font-black text-slate-800 dark:text-white text-xl mb-1 tracking-tight">
                {retakeChoiceData.isQueuedOnly
                  ? "Jawaban Menunggu Sinkronisasi"
                  : "Ujian Sudah Pernah Dikerjakan"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Peserta <span className="font-bold text-slate-700 dark:text-slate-200">{retakeChoiceData.student.fullName}</span>{" "}
                ({retakeChoiceData.student.class} · No. {retakeChoiceData.student.absentNumber}) memiliki riwayat pengerjaan untuk ujian ini.
              </p>
            </div>

            {retakeChoiceData.isExamClosed && (
              <div className="mb-5 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-xs leading-relaxed text-left">
                {retakeChoiceData.closureReason ||
                  "Masa pengerjaan ujian telah ditutup oleh guru, sehingga pengerjaan ulang tidak lagi dibuka. Anda tetap dapat melihat hasil terakhir Anda."}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleRetakeChoiceViewResult}
                className="w-full min-h-[48px] py-3 px-4 text-xs font-bold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 shadow-lg shadow-emerald-200/60 dark:shadow-none transition-all uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer"
              >
                <SparklesIcon className="w-4 h-4 shrink-0" />
                <span>
                  {retakeChoiceData.isQueuedOnly
                    ? "Lihat Status & Bukti Jawaban"
                    : "Lihat Hasil Terakhir"}
                </span>
              </button>

              {!retakeChoiceData.isExamClosed && !retakeChoiceData.isQueuedOnly && (
                <button
                  type="button"
                  onClick={handleRetakeChoiceStartOver}
                  className="w-full min-h-[48px] py-3 px-4 text-xs font-bold text-indigo-700 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-all uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ArrowPathIcon className="w-4 h-4 shrink-0" />
                  <span>Kerjakan Ulang</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setRetakeChoiceData(null)}
                className="w-full min-h-[44px] py-2.5 px-4 text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-900/60 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors uppercase tracking-wide cursor-pointer"
              >
                Kembali ke Formulir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
