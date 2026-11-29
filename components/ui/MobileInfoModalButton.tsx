import React, { useState } from "react";
import { Info, X } from "lucide-react";

export interface MobileInfoModalButtonProps {
  title: string;
  description?: string;
  items?: string[];
  buttonAriaLabel?: string;
  mobileOnly?: boolean;
}

export const MobileInfoModalButton: React.FC<MobileInfoModalButtonProps> = ({
  title,
  description,
  items,
  buttonAriaLabel,
  mobileOnly = true,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen(true);
        }}
        aria-label={buttonAriaLabel || `Informasi ${title}`}
        title={`Informasi ${title}`}
        className={`${mobileOnly ? "inline-flex sm:hidden" : "inline-flex"} items-center justify-center w-10 h-10 min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 transition-colors shrink-0 cursor-pointer`}
      >
        <Info className="w-4 h-4" />
      </button>

      {isOpen && (
        <div
          data-math-ignore="true"
          className="fixed inset-0 z-[130] bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setIsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-info-modal-title"
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Info className="w-4 h-4" />
                </div>
                <h3
                  id="mobile-info-modal-title"
                  className="text-sm font-bold text-slate-900 dark:text-white truncate"
                >
                  {title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Tutup informasi"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {description && <p>{description}</p>}
              {items && items.length > 0 && (
                <ul className="space-y-2">
                  {items.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                        ·
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
