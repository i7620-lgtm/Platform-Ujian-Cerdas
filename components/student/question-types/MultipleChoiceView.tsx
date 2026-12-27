import React from "react";
import type { Question } from "../../../types";
import { parseList } from "../../teacher/examUtils";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import {
  QUESTION_TYPE_MARKER_META,
  hasQuestionTypeInstruction,
} from "../../../utils/questionTypeInstruction";

interface MultipleChoiceViewProps {
  question: Question;
  answerValue: string;
  onAnswerChange: (qId: string, value: string) => void;
  optimizeHtml: (html: string) => string;
}

export const MultipleChoiceView: React.FC<MultipleChoiceViewProps> = React.memo(({
  question,
  answerValue,
  onAnswerChange,
  optimizeHtml,
}) => {
  const { id: qId, options, questionType } = question;

  if (!options) return null;

  if (questionType === "MULTIPLE_CHOICE") {
    return (
      <div role="radiogroup" aria-label="Pilihan jawaban" className="grid grid-cols-1 gap-3">
        {options.map((opt, i) => {
          const isSelected = answerValue === opt;
          const letter = String.fromCharCode(65 + i);
          return (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onAnswerChange(qId, opt)}
              className={`w-full text-left p-3 sm:p-4 min-h-[44px] rounded-xl border-2 transition-all flex items-baseline gap-2.5 sm:gap-4 ${
                isSelected
                  ? "border-indigo-600 dark:border-indigo-500 bg-indigo-50/30 dark:bg-indigo-900/20"
                  : "border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              <span className="sr-only">{`Pilihan ${letter}: `}</span>
              <span
                aria-hidden="true"
                className={`inline-flex items-center justify-center w-6 h-6 rounded-full border text-xs font-bold shrink-0 ${
                  isSelected
                    ? "bg-indigo-600 dark:bg-indigo-500 border-indigo-600 dark:border-indigo-500 text-white"
                    : "border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800"
                }`}
              >
                {letter}
              </span>
              <span className="text-slate-700 dark:text-slate-200 font-medium option-content flex-1 min-w-0 text-left">
                <SafeHtmlStimulus html={optimizeHtml(opt)} inline hideControls />
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (questionType === "COMPLEX_MULTIPLE_CHOICE") {
    const currentAns = parseList(answerValue);
    const showFallbackInstruction = !hasQuestionTypeInstruction(
      question.questionText,
      "COMPLEX_MULTIPLE_CHOICE",
    );
    return (
      <div className="space-y-2.5">
        {showFallbackInstruction && (
          <p className="text-xs italic font-medium text-indigo-700 dark:text-indigo-300">
            ({QUESTION_TYPE_MARKER_META.COMPLEX_MULTIPLE_CHOICE.defaultInstruction})
          </p>
        )}
        <div role="group" aria-label="Pilihan ganda kompleks, pilih lebih dari satu jawaban" className="grid grid-cols-1 gap-3">
        {options.map((opt, i) => {
          const isSelected = currentAns.includes(opt);
          const letter = String.fromCharCode(65 + i);
          return (
            <button
              key={i}
              type="button"
              role="checkbox"
              aria-checked={isSelected}
              onClick={() => {
                const newAns = isSelected
                  ? currentAns.filter((o) => o !== opt)
                  : [...currentAns, opt];
                newAns.sort(
                  (a, b) =>
                    (options || []).indexOf(a) - (options || []).indexOf(b),
                );
                onAnswerChange(qId, JSON.stringify(newAns));
              }}
              className={`w-full text-left p-3 sm:p-4 min-h-[44px] rounded-xl border-2 transition-all flex items-baseline gap-2.5 sm:gap-4 ${
                isSelected
                  ? "border-indigo-600 dark:border-indigo-500 bg-indigo-50/30 dark:bg-indigo-900/20"
                  : "border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              <span className="sr-only">{`Pilihan ${letter}: `}</span>
              <div
                aria-hidden="true"
                className={`w-6 h-6 rounded-md inline-flex items-center justify-center border text-xs font-black shrink-0 transition-colors ${
                  isSelected
                    ? "bg-indigo-600 dark:bg-indigo-500 border-indigo-600 dark:border-indigo-500 text-white shadow-sm"
                    : "border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800"
                }`}
              >
                {letter}
              </div>
              <span className="text-slate-700 dark:text-slate-200 font-medium option-content flex-1 min-w-0 text-left">
                <SafeHtmlStimulus html={optimizeHtml(opt)} inline hideControls />
              </span>
            </button>
          );
        })}
        </div>
      </div>
    );
  }

  return null;
});
