import React, { useState, useEffect, useMemo } from "react";
import type { Question } from "../../../types";
import { ChevronDownIcon } from "../../Icons";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";

interface MatchingViewProps {
  question: Question;
  answerValue: string;
  onAnswerChange: (qId: string, value: string) => void;
  optimizeHtml: (html: string) => string;
  rightOptions: string[];
}

export const MatchingView: React.FC<MatchingViewProps> = React.memo(({
  question,
  answerValue,
  onAnswerChange,
  optimizeHtml,
  rightOptions = [],
}) => {
  const { id: qId, matchingPairs } = question;
  const [openDropdownIdx, setOpenDropdownIdx] = useState<number | null>(null);

  useEffect(() => {
    if (openDropdownIdx === null) return;
    const handleClickOutside = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".custom-dropdown-container")) {
        setOpenDropdownIdx(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        const trigger = document.getElementById(`match-trigger-${qId}-${openDropdownIdx}`);
        setOpenDropdownIdx(null);
        trigger?.focus();
      }
    };
    document.addEventListener("pointerdown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [openDropdownIdx, qId]);

  const currentAnsObj = useMemo<Record<number, string>>(() => {
    if (!answerValue) return {};
    try {
      return JSON.parse(answerValue) || {};
    } catch {
      return {};
    }
  }, [answerValue]);

  if (!matchingPairs) return null;

  return (
    <div className="space-y-3">
      {matchingPairs.map((pair, i) => {
        const selectedValue = currentAnsObj[i] || "";
        const isOpen = openDropdownIdx === i;

        return (
          <div
            key={i}
            className="flex flex-col sm:flex-row sm:items-stretch gap-2.5 sm:gap-4 p-3 sm:p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700"
          >
            <div id={`match-left-${qId}-${i}`} className="flex-1 min-w-0 font-bold text-slate-700 dark:text-slate-300 text-sm flex items-center option-content">
              <SafeHtmlStimulus html={optimizeHtml(pair.left)} className="option-content w-full" />
            </div>

            {/* Mobile Connector */}
            <div aria-hidden="true" className="sm:hidden flex items-center gap-2 text-[10px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-widest">
              <div className="h-px bg-slate-200 dark:bg-slate-700 flex-1" />
              <span>Pasangkan Dengan</span>
              <div className="h-px bg-slate-200 dark:bg-slate-700 flex-1" />
            </div>

            <div aria-hidden="true" className="hidden sm:flex text-slate-300 dark:text-slate-600 items-center justify-center">
              →
            </div>

            <div className="flex-1 relative custom-dropdown-container">
              <button
                id={`match-trigger-${qId}-${i}`}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-controls={`match-listbox-${qId}-${i}`}
                aria-labelledby={`match-left-${qId}-${i} match-trigger-val-${qId}-${i}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenDropdownIdx(isOpen ? null : i);
                }}
                className={`w-full text-left bg-white dark:bg-slate-900 border ${
                  isOpen
                    ? "border-indigo-500 ring-1 ring-indigo-500"
                    : "border-slate-200 dark:border-slate-700"
                } text-slate-700 dark:text-slate-200 py-2.5 px-3 sm:py-3 sm:px-4 rounded-lg text-sm font-bold transition-all shadow-sm flex items-center justify-between min-h-[46px]`}
              >
                <div id={`match-trigger-val-${qId}-${i}`} className="truncate flex-1">
                  {selectedValue ? (
                    <span className="line-clamp-1 option-content">
                      <SafeHtmlStimulus html={optimizeHtml(selectedValue)} inline hideControls />
                    </span>
                  ) : (
                    <span className="text-slate-400 dark:text-slate-600 font-medium font-sans">
                      Pilih Jawaban...
                    </span>
                  )}
                </div>
                <ChevronDownIcon
                  aria-hidden="true"
                  className={`w-4 h-4 ml-2 transition-transform text-slate-400 ${isOpen ? "rotate-180" : ""}`}
                />
              </button>

              {isOpen && (
                <div
                  id={`match-listbox-${qId}-${i}`}
                  role="listbox"
                  aria-labelledby={`match-left-${qId}-${i}`}
                  data-scrollable="true"
                  className="absolute z-50 w-full mt-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-60 overflow-y-auto overscroll-contain custom-scrollbar animate-fade-in"
                >
                  {rightOptions.map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="option"
                      aria-selected={selectedValue === opt}
                      onClick={() => {
                        const newAnsObj = { ...currentAnsObj, [i]: opt };
                        const sortedAnsObj: Record<number, string> = {};
                        Object.keys(newAnsObj)
                          .map(Number)
                          .sort((a, b) => a - b)
                          .forEach((k) => {
                            sortedAnsObj[k] = newAnsObj[k];
                          });
                        onAnswerChange(qId, JSON.stringify(sortedAnsObj));
                        setOpenDropdownIdx(null);
                        document.getElementById(`match-trigger-${qId}-${i}`)?.focus();
                      }}
                      className={`w-full text-left p-3 min-h-[44px] text-sm cursor-pointer border-b border-slate-50 dark:border-slate-800 last:border-0 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors ${
                        selectedValue === opt
                          ? "bg-indigo-50 dark:bg-slate-800 text-indigo-700 dark:text-indigo-400"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span className="option-content block">
                        <SafeHtmlStimulus html={optimizeHtml(opt)} inline hideControls />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
});
