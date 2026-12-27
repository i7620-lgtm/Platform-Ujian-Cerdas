import React, { useState, useEffect, useMemo } from "react";
import type { Question } from "../../../types";
import { ChevronDownIcon } from "../../Icons";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import {
  QUESTION_TYPE_MARKER_META,
  hasQuestionTypeInstruction,
} from "../../../utils/questionTypeInstruction";

interface MatchingViewProps {
  question: Question;
  answerValue: string;
  onAnswerChange: (qId: string, value: string) => void;
  optimizeHtml: (html: string) => string;
  rightOptions: string[];
  onDropdownOpenChange?: (isOpen: boolean) => void;
}

export const MatchingView: React.FC<MatchingViewProps> = React.memo(({
  question,
  answerValue,
  onAnswerChange,
  optimizeHtml,
  rightOptions = [],
  onDropdownOpenChange,
}) => {
  const { id: qId, matchingPairs } = question;
  const [openDropdownIdx, setOpenDropdownIdx] = useState<number | null>(null);
  const [openUpward, setOpenUpward] = useState<boolean>(false);

  useEffect(() => {
    onDropdownOpenChange?.(openDropdownIdx !== null);
  }, [openDropdownIdx, onDropdownOpenChange]);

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

  const effectiveOptions = useMemo(() => {
    if (rightOptions && rightOptions.length > 0) return rightOptions;
    if (matchingPairs && matchingPairs.length > 0) return matchingPairs.map((p) => p.right);
    return [];
  }, [rightOptions, matchingPairs]);

  if (!matchingPairs) return null;

  const toggleDropdown = (i: number, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (openDropdownIdx === i) {
      setOpenDropdownIdx(null);
      return;
    }

    const triggerEl = e.currentTarget;
    const rect = triggerEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const estimatedHeight = Math.min((effectiveOptions.length || 4) * 48 + 16, 240);

    const shouldOpenUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    setOpenUpward(shouldOpenUpward);
    setOpenDropdownIdx(i);
  };

  const showFallbackInstruction = !hasQuestionTypeInstruction(
    question.questionText,
    "MATCHING",
  );

  return (
    <div className="space-y-3">
      {showFallbackInstruction && (
        <p className="text-xs italic font-medium text-indigo-700 dark:text-indigo-300">
          ({QUESTION_TYPE_MARKER_META.MATCHING.defaultInstruction})
        </p>
      )}
      {matchingPairs.map((pair, i) => {
        const selectedValue = currentAnsObj[i] || "";
        const isOpen = openDropdownIdx === i;

        return (
          <div
            key={i}
            className={`relative flex flex-col sm:flex-row sm:items-stretch gap-2.5 sm:gap-4 p-3 sm:p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 transition-all ${
              isOpen
                ? "z-30 shadow-md ring-1 ring-indigo-500/30 dark:ring-indigo-400/30"
                : "z-10"
            }`}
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

            <div className={`flex-1 relative custom-dropdown-container ${isOpen ? "z-40" : "z-10"}`}>
              <button
                id={`match-trigger-${qId}-${i}`}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-controls={`match-listbox-${qId}-${i}`}
                aria-labelledby={`match-left-${qId}-${i} match-trigger-val-${qId}-${i}`}
                onClick={(e) => toggleDropdown(i, e)}
                className={`w-full text-left bg-white dark:bg-slate-900 border ${
                  isOpen
                    ? "border-indigo-500 ring-2 ring-indigo-500/30 dark:ring-indigo-500/40"
                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                } text-slate-700 dark:text-slate-200 py-2.5 px-3 sm:py-3 sm:px-4 rounded-xl text-sm font-bold transition-all shadow-xs flex items-center justify-between min-h-[46px]`}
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
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute ${
                    openUpward ? "bottom-full mb-2" : "top-full mt-2"
                  } left-0 right-0 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl ring-1 ring-black/5 dark:ring-white/10 max-h-60 overflow-y-auto overscroll-contain custom-scrollbar animate-fast-fade`}
                >
                  {effectiveOptions.map((opt, idx) => {
                    const isSelected = selectedValue === opt;
                    return (
                      <button
                        key={idx}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={(e) => {
                          e.stopPropagation();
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
                        className={`w-full text-left p-3 min-h-[46px] text-sm cursor-pointer border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-indigo-50/80 dark:hover:bg-slate-800/80 transition-colors flex items-center justify-between gap-2.5 ${
                          isSelected
                            ? "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold"
                            : "text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        <span className="option-content block flex-1 break-words whitespace-normal text-left pointer-events-none">
                          <SafeHtmlStimulus html={optimizeHtml(opt)} inline hideControls />
                        </span>
                        {isSelected && (
                          <span className="shrink-0 text-indigo-600 dark:text-indigo-400 font-black text-xs">
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
});
