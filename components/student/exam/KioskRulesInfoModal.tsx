import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  ExclamationTriangleIcon,
  InformationCircleIcon,
  LockClosedIcon,
  XMarkIcon,
} from "../../Icons";
import {
  KIOSK_VIOLATION_RULES,
  getKioskConsequenceInfo,
} from "./kioskRulesInfo";

interface KioskRulesInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  continueWithPermission?: boolean;
  detectBehavior?: boolean;
}

export const KioskRulesInfoModal: React.FC<KioskRulesInfoModalProps> = ({
  isOpen,
  onClose,
  continueWithPermission,
  detectBehavior = true,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  const consequence = getKioskConsequenceInfo(
    continueWithPermission,
    detectBehavior,
  );

  return createPortal(
    <div
      data-math-ignore="true"
      data-app-portal="true"
      className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 animate-fade-in font-sans"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="kiosk-rules-info-title"
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-rose-50/70 dark:bg-rose-950/30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <LockClosedIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="kiosk-rules-info-title"
                className="text-sm font-extrabold text-slate-800 dark:text-white truncate"
              >
                Info Pengawasan &amp; Kecurangan
              </h3>
              <p className="text-[11px] text-rose-600 dark:text-rose-300 font-semibold truncate">
                {consequence.modeLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label="Tutup informasi pengawasan"
            title="Tutup"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto overscroll-contain custom-scrollbar">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Selama ujian berlangsung, sistem otomatis memantau aktivitas berikut sebagai indikasi kecurangan:
          </p>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/40">
            {KIOSK_VIOLATION_RULES.map((rule, index) => (
              <div key={rule.id} className="px-3.5 py-2.5 flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                    {rule.title}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5">
                    {rule.description}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Consequence Card */}
          <div
            className={`p-3 rounded-xl border text-xs leading-relaxed flex items-start gap-2.5 ${
              consequence.isStrictLock
                ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-100"
                : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-100"
            }`}
          >
            <ExclamationTriangleIcon
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                consequence.isStrictLock
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            />
            <div className="min-w-0">
              <p className="font-bold">
                Konsekuensi: {consequence.badgeText}
              </p>
              <p className="text-[11px] opacity-90 mt-0.5">
                {consequence.summary}
              </p>
            </div>
          </div>

          {/* Practical Tip */}
          <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 text-[11px] text-indigo-800 dark:text-indigo-200 leading-relaxed">
            <InformationCircleIcon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <span>
              Tip: Aktifkan mode <strong>Jangan Ganggu (DND)</strong>, matikan terjemahan browser otomatis, dan tetap di mode layar penuh hingga selesai.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex justify-end bg-slate-50/60 dark:bg-slate-800/40 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
