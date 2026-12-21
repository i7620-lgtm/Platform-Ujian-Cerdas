import React, { useState } from "react";
import type { Exam, Student } from "../../../types";
import {
  ClockIcon,
  CheckCircleIcon,
  ShieldCheckIcon,
  MapPinIcon,
  ArrowsRightLeftIcon,
  LockClosedIcon,
  SparklesIcon,
  SunIcon,
  MoonIcon,
  ArrowLeftIcon,
  LogoIcon,
  UserIcon,
  BookOpenIcon,
  InformationCircleIcon,
} from "../../Icons";
import { isOvertimeAllowedForExam } from "../../../utils/scheduleUtils";
import { KioskRulesInfoModal } from "./KioskRulesInfoModal";

export interface StudentExamIntroModalProps {
  exam: Exam;
  student?: Student;
  onStart: () => void;
  onBack?: () => void;
  isDarkMode?: boolean;
  toggleTheme?: () => void;
}

export const StudentExamIntroModal: React.FC<StudentExamIntroModalProps> = ({
  exam,
  student,
  onStart,
  onBack,
  isDarkMode,
  toggleTheme,
}) => {
  const [showKioskInfo, setShowKioskInfo] = useState(false);
  const isPreview = student?.class === "PREVIEW" || student?.studentId?.includes("PREVIEW");
  const scorableQuestions = exam.questions?.filter((q) => q.questionType !== "INFO") || [];
  const totalQuestionsCount = scorableQuestions.length > 0 ? scorableQuestions.length : (exam.questions?.length || 0);
  const legacyConfigTitle = (exam.config as { title?: string } | undefined)?.title;
  const legacyExamSchool = (exam as { school?: string }).school;
  const examTitle =
    (exam.config?.examType && exam.config.examType !== "Lainnya" ? exam.config.examType : "") ||
    legacyConfigTitle ||
    exam.config?.subject ||
    "Ujian Sekolah";
  const subjectName = exam.config?.subject || legacyConfigTitle || "";
  const hostSchool = exam.authorSchool || legacyExamSchool || "";

  return (
    <div
      data-math-ignore="true"
      role="region"
      aria-label="Ruang Persiapan dan Aturan Ujian"
      className="min-h-[100dvh] w-full bg-[#F8FAFC] dark:bg-slate-950 font-sans flex flex-col justify-between py-4 sm:py-6 px-3 sm:px-6 safe-pt safe-pb select-none transition-colors duration-300"
    >
      {/* Top Bar: Identitas Aplikasi & Aksi Cepat */}
      <header className="w-full max-w-2xl mx-auto flex items-center justify-between gap-3 mb-4 sm:mb-6">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <LogoIcon className="w-8 h-8 sm:w-9 sm:h-9 shadow-md shadow-indigo-500/20 shrink-0" />
          <div className="min-w-0">
            <span className="text-xs sm:text-sm font-black text-slate-800 dark:text-white tracking-tight truncate block">
              Platform Ujian Cerdas
            </span>
            <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400 block truncate">
              Ruang Persiapan Siswa
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {toggleTheme && (
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors shadow-xs cursor-pointer"
              title={isDarkMode ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
              aria-label={isDarkMode ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
            >
              {isDarkMode ? <SunIcon className="w-4 h-4 sm:w-4.5 sm:h-4.5" /> : <MoonIcon className="w-4 h-4 sm:w-4.5 sm:h-4.5" />}
            </button>
          )}

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              <ArrowLeftIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{isPreview ? "Kembali ke Dashboard" : "Kembali"}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Container Card */}
      <main className="w-full max-w-2xl mx-auto my-auto">
        {/* Banner Mode Pratinjau Guru jika dalam mode preview */}
        {isPreview && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs mb-3 sm:mb-4">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0 animate-pulse"></span>
              <div className="min-w-0">
                <strong className="block font-bold text-xs sm:text-sm text-amber-900 dark:text-amber-100">
                  Mode Pratinjau Guru {exam.status === "DRAFT" ? "(Draf Soal)" : "(Jadwal Mendatang)"}
                </strong>
                <p className="text-[11px] sm:text-xs text-amber-700 dark:text-amber-300 mt-0.5">
                  Anda sedang mencoba alur persiapan ujian. Tekan tombol &quot;Mulai Mengerjakan&quot; di bawah untuk membuka lembar soal.
                </p>
              </div>
            </div>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0 self-end sm:self-center transition-colors shadow-xs cursor-pointer flex items-center gap-1"
              >
                Tutup Pratinjau
              </button>
            )}
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 rounded-[1.75rem] sm:rounded-[2.25rem] shadow-xl sm:shadow-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-7 md:p-8">
          {/* Header Info Ujian & Ikon */}
          <div className="flex flex-col items-center text-center mb-5 sm:mb-6">
            <div
              aria-hidden="true"
              className="w-12 h-12 sm:w-14 sm:h-14 bg-indigo-50 dark:bg-indigo-900/30 rounded-2xl flex items-center justify-center text-indigo-600 dark:text-indigo-400 mb-3 shadow-xs"
            >
              <ShieldCheckIcon className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200/80 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold uppercase tracking-wider mb-2">
              <BookOpenIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{subjectName || "Ujian Online"}</span>
            </div>

            <h1
              id="exam-intro-title"
              className="text-xl sm:text-2xl md:text-3xl font-black text-slate-800 dark:text-white tracking-tight leading-tight"
            >
              Aturan &amp; Tata Tertib Ujian
            </h1>

            <p
              id="exam-intro-desc"
              className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium mt-1 max-w-lg"
            >
              {examTitle} {hostSchool ? `· ${hostSchool}` : ""}
            </p>
          </div>

          {/* Profil Peserta / Siswa */}
          {student && !isPreview && (
            <div className="mb-4 sm:mb-5 p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 font-bold">
                  <UserIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider block">
                    Peserta Ujian
                  </span>
                  <p className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-white truncate">
                    {student.fullName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Kelas {student.class || "-"} · No. Absen {student.absentNumber || "-"}
                    {student.schoolName ? ` · ${student.schoolName}` : ""}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Grid Konfigurasi & Aturan Ujian */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
            {/* Batas Waktu */}
            <div className="flex items-center gap-3 p-3 sm:p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl sm:rounded-2xl border border-slate-100 dark:border-slate-800">
              <div className="w-9 h-9 rounded-xl bg-indigo-100/70 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <ClockIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] sm:text-[11px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-wider">
                  Batas Waktu
                </p>
                <p className="text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-200 truncate">
                  {exam.config.examMode === "PR"
                    ? "Tanpa Batas Waktu"
                    : exam.config.timeLimit > 0
                      ? `${exam.config.timeLimit} Menit`
                      : "Tanpa Batas Waktu"}
                </p>
                {exam.config.examMode !== "PR" && exam.config.timeLimit > 0 && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {isOvertimeAllowedForExam(exam.config)
                      ? "Durasi utuh meski melewati jam tutup"
                      : "Mengikuti sisa jam ujian/sesi"}
                  </p>
                )}
              </div>
            </div>

            {/* Jumlah Soal */}
            <div className="flex items-center gap-3 p-3 sm:p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-xl sm:rounded-2xl border border-slate-100 dark:border-slate-800">
              <div className="w-9 h-9 rounded-xl bg-violet-100/70 dark:bg-violet-900/40 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <BookOpenIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] sm:text-[11px] font-black uppercase text-violet-500 dark:text-violet-400 tracking-wider">
                  Jumlah Soal
                </p>
                <p className="text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-200 truncate">
                  {totalQuestionsCount} Butir Soal
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  Dikerjakan berurutan atau acak
                </p>
              </div>
            </div>

            {/* Target Nilai / KKM */}
            {exam.config.kkm && (
              <div className="flex items-center gap-3 p-3 sm:p-3.5 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl sm:rounded-2xl border border-emerald-100 dark:border-emerald-900/30">
                <div className="w-9 h-9 rounded-xl bg-emerald-100/70 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircleIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] font-black uppercase text-emerald-600 dark:text-emerald-400 tracking-wider">
                    Target Nilai
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-300 truncate">
                    KKM Minimal {exam.config.kkm}
                  </p>
                  <p className="text-[10px] text-emerald-600/80 dark:text-emerald-300/80 truncate mt-0.5">
                    Kriteria Ketuntasan Minimal
                  </p>
                </div>
              </div>
            )}

            {/* Pengawasan Aktif & Mode Kiosk */}
            {exam.config.detectBehavior && exam.config.examMode !== "PR" && (
              <div className="flex items-center gap-3 p-3 sm:p-3.5 bg-rose-50 dark:bg-rose-900/20 rounded-xl sm:rounded-2xl border border-rose-100 dark:border-rose-900/30">
                <div className="w-9 h-9 rounded-xl bg-rose-100/70 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <LockClosedIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <p className="text-[10px] sm:text-[11px] font-black uppercase text-rose-500 dark:text-rose-400 tracking-wide sm:tracking-wider truncate">
                      Pengawasan &amp; Mode Kiosk
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowKioskInfo(true)}
                      className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-rose-100/80 hover:bg-rose-200 dark:bg-rose-900/50 dark:hover:bg-rose-800/70 text-rose-600 dark:text-rose-300 transition-colors shrink-0 cursor-pointer"
                      aria-label="Informasi hal yang dianggap kecurangan dalam pengawasan ujian"
                      title="Lihat hal yang dianggap kecurangan"
                    >
                      <InformationCircleIcon className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs sm:text-sm font-extrabold text-rose-700 dark:text-rose-300 truncate">
                    {exam.config.continueWithPermission
                      ? "Layar Penuh Terkunci"
                      : "Layar Penuh Terpantau"}
                  </p>
                  <p className="text-[10px] text-rose-600/85 dark:text-rose-300/80 truncate mt-0.5">
                    {exam.config.continueWithPermission
                      ? "Terkunci jika keluar ujian"
                      : "Aktivitas diawasi sistem"}
                  </p>
                </div>
              </div>
            )}

            {/* Mode Acak */}
            {(exam.config.shuffleQuestions || exam.config.shuffleAnswers) && (
              <div className="flex items-center gap-3 p-3 sm:p-3.5 bg-blue-50 dark:bg-blue-900/20 rounded-xl sm:rounded-2xl border border-blue-100 dark:border-blue-900/30">
                <div className="w-9 h-9 rounded-xl bg-blue-100/70 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <ArrowsRightLeftIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] font-black uppercase text-blue-500 dark:text-blue-400 tracking-wider">
                    Mode Acak
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-blue-700 dark:text-blue-300 truncate">
                    Soal &amp; Jawaban Diacak
                  </p>
                  <p className="text-[10px] text-blue-600/80 dark:text-blue-300/80 truncate mt-0.5">
                    Urutan berbeda untuk setiap siswa
                  </p>
                </div>
              </div>
            )}

            {/* Pelacakan Lokasi */}
            {exam.config.trackLocation && exam.config.examMode !== "PR" && (
              <div className="flex items-center gap-3 p-3 sm:p-3.5 bg-teal-50 dark:bg-teal-900/20 rounded-xl sm:rounded-2xl border border-teal-100 dark:border-teal-900/30">
                <div className="w-9 h-9 rounded-xl bg-teal-100/70 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                  <MapPinIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] font-black uppercase text-teal-600 dark:text-teal-400 tracking-wider">
                    Pelacakan Lokasi
                  </p>
                  <p className="text-xs sm:text-sm font-extrabold text-teal-700 dark:text-teal-300 truncate">
                    Koordinat GPS Dicatat
                  </p>
                  <p className="text-[10px] text-teal-600/80 dark:text-teal-300/80 truncate mt-0.5">
                    Verifikasi kehadiran di lokasi ujian
                  </p>
                </div>
              </div>
            )}

            {/* Sistem Penilaian Mode Olimpiade */}
            {exam.config.isOlympiadMode && (
              <div className="flex flex-col p-3.5 bg-amber-50/80 dark:bg-amber-950/30 rounded-xl sm:rounded-2xl border border-amber-200/80 dark:border-amber-900/40 sm:col-span-2">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <SparklesIcon className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] sm:text-[11px] font-black uppercase text-amber-800 dark:text-amber-300 tracking-wider">
                      Sistem Penilaian
                    </span>
                  </div>
                  <span className="text-[9px] sm:text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-amber-500 text-white tracking-wider">
                    Mode Olimpiade
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-white/90 dark:bg-slate-800/90 border border-emerald-200/60 dark:border-emerald-900/40 shadow-2xs">
                    <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">Benar</span>
                    <span className="text-xs sm:text-sm font-black font-mono text-emerald-600 dark:text-emerald-400">
                      +{exam.config.olympiadScoring?.correctMultiplier ?? 4}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-white/90 dark:bg-slate-800/90 border border-rose-200/60 dark:border-rose-900/40 shadow-2xs">
                    <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">Salah</span>
                    <span className="text-xs sm:text-sm font-black font-mono text-rose-600 dark:text-rose-400">
                      {exam.config.olympiadScoring?.wrongMultiplier ?? -1}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-white/90 dark:bg-slate-800/90 border border-slate-200/60 dark:border-slate-700 shadow-2xs">
                    <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400">Kosong</span>
                    <span className="text-xs sm:text-sm font-black font-mono text-slate-600 dark:text-slate-300">
                      {exam.config.olympiadScoring?.emptyMultiplier ?? 0}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Garis Pemisah & Tombol Mulai Mengerjakan */}
          <div className="mt-5 sm:mt-6 pt-4 sm:pt-5 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onStart}
              className="w-full py-3.5 sm:py-4 px-6 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-extrabold text-sm sm:text-base rounded-2xl shadow-lg shadow-indigo-500/25 transition-all flex items-center justify-center gap-2.5 group cursor-pointer"
            >
              <span>Mulai Mengerjakan</span>
              <CheckCircleIcon className="w-5 h-5 shrink-0 group-hover:scale-110 transition-transform" />
            </button>

            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="w-full mt-2.5 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeftIcon className="w-4 h-4 shrink-0" />
                <span>{isPreview ? "Kembali ke Dashboard Guru" : "Batal &amp; Kembali"}</span>
              </button>
            )}
          </div>
        </div>
      </main>

      {/* Footer Catatan */}
      <footer className="w-full max-w-2xl mx-auto text-center mt-4 sm:mt-6">
        <p className="text-[11px] sm:text-xs text-slate-400 dark:text-slate-500">
          Pastikan perangkat terhubung internet dan daya baterai mencukupi sebelum memulai pengerjaan.
        </p>
      </footer>

      <KioskRulesInfoModal
        isOpen={showKioskInfo}
        onClose={() => setShowKioskInfo(false)}
        continueWithPermission={exam.config.continueWithPermission}
        detectBehavior={exam.config.detectBehavior}
      />
    </div>
  );
};

