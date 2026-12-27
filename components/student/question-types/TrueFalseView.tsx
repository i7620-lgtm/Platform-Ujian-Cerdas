import React, { useMemo } from "react";
import type { Question } from "../../../types";
import { CheckCircleIcon } from "../../Icons";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import {
  getDefaultQuestionInstruction,
  hasQuestionTypeInstruction,
} from "../../../utils/questionTypeInstruction";

interface TrueFalseViewProps {
  question: Question;
  answerValue: string;
  onAnswerChange: (qId: string, value: string) => void;
  optimizeHtml: (html: string) => string;
}

export const TrueFalseView: React.FC<TrueFalseViewProps> = React.memo(({
  question,
  answerValue,
  onAnswerChange,
  optimizeHtml,
}) => {
  const { id: qId, trueFalseRows, categoryLabels } = question;

  const trueLabel = (categoryLabels && categoryLabels[0]) || "Benar";
  const falseLabel = (categoryLabels && categoryLabels[1]) || "Salah";

  const currentAnsObj = useMemo<Record<number, boolean>>(() => {
    if (!answerValue) return {};
    try {
      return JSON.parse(answerValue) || {};
    } catch {
      return {};
    }
  }, [answerValue]);

  if (!trueFalseRows) return null;

  const showFallbackInstruction = !hasQuestionTypeInstruction(
    question.questionText,
    "TRUE_FALSE",
    categoryLabels,
  );

  return (
    <div className="space-y-3">
      {showFallbackInstruction && (
        <p className="text-xs italic font-medium text-indigo-700 dark:text-indigo-300">
          ({getDefaultQuestionInstruction("TRUE_FALSE", categoryLabels)})
        </p>
      )}
      {trueFalseRows.map((row, i) => {
        const isTrue = currentAnsObj[i] === true;
        const isFalse = currentAnsObj[i] === false;

        return (
          <div
            key={i}
            role="radiogroup"
            aria-labelledby={`tf-stmt-${qId}-${i}`}
            className="p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50"
          >
            <div id={`tf-stmt-${qId}-${i}`} className="mb-3 sm:mb-4 font-medium text-slate-700 dark:text-slate-300 option-content min-w-0">
              <SafeHtmlStimulus html={optimizeHtml(row.text)} className="option-content" />
            </div>
            <div className="flex gap-2 sm:gap-3">
              <button
                type="button"
                role="radio"
                aria-checked={isTrue}
                onClick={() => {
                  const newAnsObj = { ...currentAnsObj, [i]: true };
                  const sortedAnsObj: Record<number, boolean> = {};
                  Object.keys(newAnsObj)
                    .map(Number)
                    .sort((a, b) => a - b)
                    .forEach((k) => {
                      sortedAnsObj[k] = newAnsObj[k];
                    });
                  onAnswerChange(qId, JSON.stringify(sortedAnsObj));
                }}
                className={`flex-1 min-h-[44px] py-2.5 px-3 sm:px-4 rounded-lg border font-bold text-sm transition-all flex items-center justify-center gap-2 ${
                  isTrue
                    ? "bg-indigo-600 border-indigo-600 text-white shadow-md shadow-indigo-200 dark:shadow-none"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700"
                }`}
              >
                {isTrue && <CheckCircleIcon aria-hidden="true" className="w-4 h-4" />}
                {trueLabel}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isFalse}
                onClick={() => {
                  const newAnsObj = { ...currentAnsObj, [i]: false };
                  const sortedAnsObj: Record<number, boolean> = {};
                  Object.keys(newAnsObj)
                    .map(Number)
                    .sort((a, b) => a - b)
                    .forEach((k) => {
                      sortedAnsObj[k] = newAnsObj[k];
                    });
                  onAnswerChange(qId, JSON.stringify(sortedAnsObj));
                }}
                className={`flex-1 min-h-[44px] py-2.5 px-3 sm:px-4 rounded-lg border font-bold text-sm transition-all flex items-center justify-center gap-2 ${
                  isFalse
                    ? "bg-rose-600 border-rose-600 text-white shadow-md shadow-rose-200 dark:shadow-none"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700"
                }`}
              >
                {isFalse && <CheckCircleIcon aria-hidden="true" className="w-4 h-4" />}
                {falseLabel}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
});
