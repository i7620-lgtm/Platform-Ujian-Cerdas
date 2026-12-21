import React from "react";
import type { Exam, Result } from "../../../../types";
import { evaluateQuestionAnswerStatus, isAnswerMatch, parseList, sanitizeHtml } from "../../examUtils";
import { isStudentSubmissionBlank } from "../archivePrintUtils";
import { renderMathInHtml } from "../../../../utils/mathRenderer";

const renderPrintHtml = (raw?: string): string =>
  renderMathInHtml(sanitizeHtml(raw || "", { forPrint: true }));

interface PrintItemDifficultyProps {
  exam: Exam;
  results: Result[];
  questionAnalysisData: {
    id: string;
    correctRate: number;
    options?: string[];
    distribution: Record<string, number>;
  }[];
  pageBreakBefore?: boolean;
}

const toPlainLength = (raw: string): number =>
  raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*?\$/g, "xx")
    .replace(/\s+/g, " ")
    .trim().length;

export const PrintItemDifficulty: React.FC<PrintItemDifficultyProps> = ({
  exam,
  results,
  questionAnalysisData,
  pageBreakBefore = false,
}) => {
  const activeResults = results.filter((r) => !isStudentSubmissionBlank(r, exam.questions));
  const denominator = activeResults.length > 0 ? activeResults.length : results.length;

  return (
    <div className={`mb-4 ${pageBreakBefore ? "break-before-page pt-4" : "pt-2"}`}>
      <h3 className="font-bold text-sm uppercase tracking-wider mb-2 border-l-4 border-slate-800 pl-2 break-after-avoid">
        Analisis Butir Soal
      </h3>

      <div className="grid grid-cols-2 gap-3">
        {questionAnalysisData.map((data, idx) => {
          const difficultyLabel =
            data.correctRate >= 80
              ? "Mudah"
              : data.correctRate >= 50
                ? "Sedang"
                : "Sulit";

          let diffColorClass = "print-bg-green";
          let barColorClass = "print-bar-green";

          if (data.correctRate < 50) {
            diffColorClass = "print-bg-red";
            barColorClass = "print-bar-red";
          } else if (data.correctRate < 80) {
            diffColorClass = "print-bg-orange";
            barColorClass = "print-bar-orange";
          }

          const originalQ = exam.questions.find((q) => q.id === data.id);

          const processedOptions = data.options
            ? data.options.map((opt, i) => {
                const label = String.fromCharCode(65 + i);
                const count = Object.entries(data.distribution).reduce(
                  (acc, [ans, c]) => {
                    if (originalQ?.questionType === "COMPLEX_MULTIPLE_CHOICE") {
                      const sList = parseList(ans, originalQ.options);
                      return sList.some((a) =>
                        isAnswerMatch(a, opt, originalQ.questionType, originalQ.options),
                      )
                        ? acc + (c as number)
                        : acc;
                    }
                    return isAnswerMatch(
                      ans,
                      opt,
                      originalQ?.questionType || "MULTIPLE_CHOICE",
                      originalQ?.options,
                    )
                      ? acc + (c as number)
                      : acc;
                  },
                  0,
                );
                const pct =
                  denominator > 0
                    ? Math.round((count / denominator) * 100)
                    : 0;
                const isCorrect =
                  (originalQ?.questionType === "MULTIPLE_CHOICE" &&
                    evaluateQuestionAnswerStatus(originalQ, { [originalQ.id]: opt }) === "CORRECT") ||
                  (originalQ?.questionType === "COMPLEX_MULTIPLE_CHOICE" &&
                    parseList(originalQ.correctAnswer, originalQ.options).some((ans) =>
                      isAnswerMatch(ans, opt, originalQ.questionType, originalQ.options),
                    ));
                return {
                  opt,
                  label,
                  count,
                  pct,
                  isCorrect,
                  plainLen: toPlainLength(opt || ""),
                };
              })
            : null;

          const processedDistEntries = !data.options
            ? Object.entries(data.distribution)
                .sort(([, a], [, b]) => (b as number) - (a as number))
                .slice(0, 10)
                .map(([ans, count]) => {
                  const numCount = count as number;
                  const pct =
                    denominator > 0
                      ? Math.round((numCount / denominator) * 100)
                      : 0;

                  let displayAns = ans;
                  let structuredTokens: string[] | null = null;
                  let isCorrect = false;

                  try {
                    if (originalQ?.questionType === "MATCHING") {
                      const parsed = JSON.parse(ans);
                      const orderedValues = (originalQ.matchingPairs || []).map(
                        (_, pIdx) => String(parsed[pIdx] || "—"),
                      );
                      structuredTokens = orderedValues;
                      isCorrect =
                        evaluateQuestionAnswerStatus(originalQ, {
                          [originalQ.id]: ans,
                        }) === "CORRECT";
                    } else if (originalQ?.questionType === "TRUE_FALSE") {
                      const parsed = JSON.parse(ans);
                      const orderedValues = (originalQ.trueFalseRows || []).map(
                        (_, rIdx) => {
                          const val = parsed[rIdx];
                          return val === true || val === "true" || val === "Benar"
                            ? "Benar"
                            : val === false || val === "false" || val === "Salah"
                              ? "Salah"
                              : "—";
                        },
                      );
                      displayAns = orderedValues.join(", ");
                      isCorrect =
                        evaluateQuestionAnswerStatus(originalQ, {
                          [originalQ.id]: ans,
                        }) === "CORRECT";
                    } else if (originalQ?.questionType === "COMPLEX_MULTIPLE_CHOICE") {
                      const parsed = parseList(ans, originalQ.options);
                      parsed.sort(
                        (a, b) =>
                          (originalQ.options || []).indexOf(a) -
                          (originalQ.options || []).indexOf(b),
                      );
                      structuredTokens = parsed;
                      isCorrect =
                        evaluateQuestionAnswerStatus(originalQ, {
                          [originalQ.id]: ans,
                        }) === "CORRECT";
                    } else if (originalQ) {
                      isCorrect =
                        evaluateQuestionAnswerStatus(originalQ, {
                          [originalQ.id]: ans,
                        }) === "CORRECT";
                    }
                  } catch {
                    /* ignore */
                  }

                  const plainLen = structuredTokens
                    ? toPlainLength(structuredTokens.join(", "))
                    : toPlainLength(displayAns);

                  return {
                    ans,
                    numCount,
                    pct,
                    displayAns,
                    structuredTokens,
                    isCorrect,
                    plainLen,
                  };
                })
            : [];

          const maxOptionLen = processedOptions
            ? Math.max(0, ...processedOptions.map((o) => o.plainLen))
            : 0;
          const maxDistLen = processedDistEntries.length
            ? Math.max(0, ...processedDistEntries.map((d) => d.plainLen))
            : 0;

          const isWideCard = processedOptions
            ? maxOptionLen > 56
            : processedDistEntries.length > 0 &&
              (maxDistLen > 40 || processedDistEntries.length >= 6);

          const useTwoColSubGrid =
            isWideCard &&
            !processedOptions &&
            processedDistEntries.length >= 4 &&
            maxDistLen <= 68;

          const knownTeacherTokens = new Set<string>([
            ...(originalQ?.options || []),
            ...(originalQ?.matchingPairs || []).map((p) => p.right),
          ]);

          return (
            <div
              key={data.id}
              data-item-layout={isWideCard ? "wide" : "compact"}
              className={`avoid-break border border-slate-300 rounded-md p-2 text-xs flex flex-col gap-1.5 bg-white ${
                isWideCard ? "col-span-2" : ""
              }`}
            >
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[10px] border border-slate-200">
                  Soal {idx + 1}
                </span>
                <span
                  className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${diffColorClass}`}
                >
                  {difficultyLabel}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex-1 bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
                  <div
                    className={`h-full ${barColorClass}`}
                    style={{ width: `${data.correctRate}%` }}
                  ></div>
                </div>
                <span className="font-bold text-[10px] w-16 text-right tabular-nums">
                  {data.correctRate}% Benar
                </span>
              </div>

              <div className="pt-1 border-t border-slate-100">
                {processedOptions ? (
                  <div
                    className={`grid ${isWideCard ? "grid-cols-2" : "grid-cols-1"} gap-1 text-[9px]`}
                  >
                    {processedOptions.map((item, i) => (
                      <div
                        key={i}
                        className={`flex items-center justify-between px-2 py-1 rounded border leading-[1.55] ${
                          item.isCorrect
                            ? "print-bg-green font-bold"
                            : "border-slate-100 text-slate-600"
                        }`}
                      >
                        <div className="flex gap-1.5 items-center w-full overflow-hidden">
                          <span className="w-4 font-bold shrink-0">
                            {item.label}.
                          </span>
                          <div
                            className="min-w-0 option-content [&_p]:inline [&_br]:hidden [&_img]:max-h-16 [&_img]:w-auto [&_img]:inline-block"
                            dangerouslySetInnerHTML={{
                              __html: renderPrintHtml(item.opt || ""),
                            }}
                          ></div>
                        </div>
                        <span className="shrink-0 ml-2 tabular-nums whitespace-nowrap">
                          <b>{item.count}</b> ({item.pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className={`grid ${useTwoColSubGrid ? "grid-cols-2" : "grid-cols-1"} gap-1 text-[9px]`}
                  >
                    {processedDistEntries.length > 0 ? (
                      processedDistEntries.map((entry, i) => (
                        <div
                          key={i}
                          className={`flex items-center justify-between px-2 py-1 rounded border leading-[1.5] ${
                            entry.isCorrect
                              ? "print-bg-green font-bold"
                              : "bg-slate-50 border-slate-100 text-slate-600"
                          }`}
                        >
                          {entry.structuredTokens ? (
                            <div className="flex-1 mr-2 min-w-0 option-content [&_p]:inline [&_br]:hidden [&_img]:max-h-10 [&_img]:w-auto [&_img]:inline-block">
                              {entry.structuredTokens.map((token, tIdx) => (
                                <React.Fragment key={tIdx}>
                                  {tIdx > 0 && ", "}
                                  {knownTeacherTokens.has(token) ? (
                                    <span
                                      className="inline"
                                      dangerouslySetInnerHTML={{
                                        __html: renderPrintHtml(token),
                                      }}
                                    />
                                  ) : (
                                    <span>{token}</span>
                                  )}
                                </React.Fragment>
                              ))}
                            </div>
                          ) : (
                            <div className="flex-1 mr-2 min-w-0 whitespace-pre-wrap break-words">
                              {entry.displayAns}
                            </div>
                          )}
                          <span className="shrink-0 font-bold tabular-nums whitespace-nowrap">
                            {entry.numCount} ({entry.pct}%)
                          </span>
                        </div>
                      ))
                    ) : (
                      <span className="text-slate-400 italic text-center py-1">
                        Belum ada jawaban.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
