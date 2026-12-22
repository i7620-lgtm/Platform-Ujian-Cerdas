import React from "react";
import { Maximize2 } from "lucide-react";
import {
  ExclamationTriangleIcon,
  ShieldCheckIcon,
  XMarkIcon,
} from "../../Icons";

export interface KioskViolationOverlayState {
  active: boolean;
  reason: "fullscreen_exit" | "window_resized" | "tab_hidden";
  message: string;
}

export interface KioskStatusNoticeState {
  id: number;
  message: string;
}

interface StudentExamKioskOverlayProps {
  violationOverlay: KioskViolationOverlayState | null;
  statusNotice: KioskStatusNoticeState | null;
  onReenterFullscreen: () => void;
  onDismissNotice: () => void;
}

export const StudentExamKioskOverlay: React.FC<StudentExamKioskOverlayProps> = ({
  violationOverlay,
  statusNotice,
  onReenterFullscreen,
  onDismissNotice,
}) => {
  const isTabHidden = violationOverlay?.reason === "tab_hidden";
  const isWindowResized = violationOverlay?.reason === "window_resized";

  return (
    <>
      {statusNotice && (
        <div
          data-kiosk-overlay="true"
          data-math-ignore="true"
          role="alert"
          className="fixed top-[calc(0.75rem+env(safe-area-inset-top,0px))] left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-lg z-[10120] bg-rose-600 text-white rounded-2xl shadow-lg border border-rose-500 px-4 py-3 flex items-center justify-between gap-3 transition-transform duration-150"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ExclamationTriangleIcon className="w-5 h-5 shrink-0 text-rose-100" />
            <p className="text-xs sm:text-sm font-semibold leading-snug">
              {statusNotice.message}
            </p>
          </div>
          <button
            type="button"
            onClick={onDismissNotice}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-rose-100 hover:text-white hover:bg-rose-700/70 transition-colors shrink-0 cursor-pointer"
            aria-label="Tutup peringatan keamanan"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>
      )}

      {violationOverlay?.active && (
        <div
          data-kiosk-overlay="true"
          data-math-ignore="true"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kiosk-recovery-title"
          className="fixed inset-0 z-[10100] bg-slate-950/90 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 sm:p-7 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ShieldCheckIcon className="w-7 h-7" />
            </div>

            <h2
              id="kiosk-recovery-title"
              className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight text-balance"
            >
              {isTabHidden
                ? "Anda Keluar dari Halaman Ujian"
                : isWindowResized
                  ? "Kembalikan Layar Penuh Ujian"
                  : "Mode Layar Penuh Terhenti"}
            </h2>

            <p className="mt-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {violationOverlay.message}
            </p>

            <div className="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-left">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {isTabHidden
                  ? "Kejadian ini telah dicatat ke riwayat pengawasan ujian. Tetap berada di halaman ujian agar sesi Anda tidak terkunci otomatis."
                  : "Kejadian ini telah dicatat ke riwayat pengawasan ujian. Tutup jendela melayang atau layar terbelah lalu ketuk tombol di bawah untuk melanjutkan."}
              </p>
            </div>

            <button
              type="button"
              onClick={onReenterFullscreen}
              className="mt-5 w-full min-h-[48px] px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-md transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="w-5 h-5 shrink-0" />
              <span>{isTabHidden ? "Lanjutkan Ujian" : "Kembali ke Layar Penuh"}</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
