import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  XMarkIcon,
  CheckCircleIcon,
  BuildingOfficeIcon,
  ClockIcon,
  CalendarDaysIcon,
  UserGroupIcon,
  InformationCircleIcon,
} from "../Icons";
import type { SessionReviewGroup } from "./registerSchoolReviewUtils";


export interface RegisterSchoolConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  isSubmitting: boolean;
  schoolName: string;
  totalStudents: number;
  sessionReviews: SessionReviewGroup[];
  timezone?: string;
}

export const RegisterSchoolConfirmModal: React.FC<
  RegisterSchoolConfirmModalProps
> = ({
  isOpen,
  onClose,
  onConfirm,
  isSubmitting,
  schoolName,
  totalStudents,
  sessionReviews,
  timezone = "WIB",
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const totalClassesCount = sessionReviews.reduce(
    (acc, grp) => acc + grp.classes.length,
    0,
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[190] flex items-center justify-center p-3 sm:p-5 bg-slate-900/80 backdrop-blur-sm animate-fade-in font-sans select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-registration-title"
    >
      <div
        className="relative bg-white dark:bg-slate-900 w-full max-w-xl rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 animate-slide-in-up flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-700 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 flex items-center justify-center text-white backdrop-blur-sm border border-white/20 shrink-0">
              <CheckCircleIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="confirm-registration-title"
                className="text-base sm:text-lg font-black tracking-tight leading-snug"
              >
                Konfirmasi Pendaftaran Mandiri
              </h3>
              <p className="text-xs text-emerald-100 opacity-90 leading-snug">
                Periksa kembali data pendaftaran sekolah dan jadwal ujian
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 bg-white/10 hover:bg-white/20 text-white rounded-full transition-all backdrop-blur-sm active:scale-95 shrink-0 disabled:opacity-50 cursor-pointer"
            title="Tutup / Kembali"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar flex-1 space-y-4">
          {/* School & Student Summary Card */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 border border-indigo-200/60 dark:border-indigo-900/40">
                <BuildingOfficeIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">
                  Nama Sekolah Terdaftar
                </span>
                <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white break-words leading-snug">
                  {schoolName || "-"}
                </h4>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-100/70 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/40">
                <UserGroupIcon className="w-3.5 h-3.5" />
                {totalStudents} Siswa
              </span>
              <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                {totalClassesCount} Kelas
              </span>
            </div>
          </div>

          {/* Session & Class Schedules */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                Jadwal Ujian per Sesi & Kelas
              </span>
              <span className="text-[11px] font-bold text-slate-400">
                Zona {timezone}
              </span>
            </div>

            <div className="space-y-3">
              {sessionReviews.map((group, idx) => (
                <div
                  key={group.sessionKey || idx}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-2xs space-y-3"
                >
                  {/* Session Header */}
                  <div className="flex items-start sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                          {group.sessionName}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider ${
                            group.mode === "new"
                              ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60"
                              : "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-900/60"
                          }`}
                        >
                          {group.mode === "new" ? "Sesi Baru" : "Sesi Terdaftar"}
                        </span>
                      </div>
                    </div>

                    <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 shrink-0">
                      {group.totalStudents} Siswa
                    </span>
                  </div>

                  {/* Date & Time Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                      <CalendarDaysIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                          Hari & Tanggal
                        </span>
                        <span className="font-bold text-slate-800 dark:text-slate-200 break-words block leading-snug">
                          {group.formattedDate}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                      <ClockIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                          Jam Pelaksanaan
                        </span>
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200 break-words block leading-snug">
                          {group.startTime} - {group.endTime} {timezone}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Class Badges Row */}
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                      Daftar Kelas pada Sesi Ini:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {group.classes.map((c) => (
                        <span
                          key={c.className}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700"
                        >
                          <span>Kelas {c.className}</span>
                          <span className="text-[10px] text-slate-400 font-normal">
                            ({c.studentCount} siswa)
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Verification Notice */}
          <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl flex items-start gap-2.5">
            <InformationCircleIcon className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              Pastikan tanggal dan waktu pelaksanaan ujian sudah benar. Peserta
              hanya dapat mengakses dan mengerjakan ujian pada jadwal sesi yang telah
              ditentukan.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-full sm:w-auto px-4 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Cek Ulang / Batal
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="w-full sm:w-auto px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span>Menyimpan Pendaftaran...</span>
              </>
            ) : (
              <>
                <CheckCircleIcon className="w-4 h-4" />
                <span>Setuju & Daftarkan</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
