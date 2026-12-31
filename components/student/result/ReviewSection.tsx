import React, { useState } from "react";
import type { Exam, Result, ChartData, Scene3DSpec } from "../../../types";
import {
  evaluateQuestionAnswerStatus,
  parseFlexibleBool,
  parseList,
  sanitizeHtml,
} from "../../teacher/examUtils";
import { ChartRenderer } from "../../ChartRenderer";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import { Scene3DViewer } from "../../Scene3DViewer";
import { enrichAccessibleMathHtml } from "../../../utils/mathRenderer";
import { hasStimulusMarker } from "../../../utils/stimulusMarker";
import {
  LightBulbIcon,
  AcademicCapIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "../../Icons";

const renderQuestionTextWithChart = (
  html: string,
  chartData: ChartData | undefined,
  scene3d?: Scene3DSpec,
) => {
  let sanitized = enrichAccessibleMathHtml(sanitizeHtml(html));
  sanitized = sanitized.replace(/(?:<p[^>]*>)?\s*\\?\[AUDIO_STIMULUS\\?\]\s*(?:<\/p>)?/gi, '');
  if (/\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]/i.test(sanitized)) {
    sanitized = sanitized.replace(
      /(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,
      '<span data-chart="true"></span>',
    );
  }
  const questionProseClass =
    "text-sm font-medium text-slate-800 dark:text-slate-200 mb-4 leading-relaxed prose prose-sm max-w-full min-w-0 break-words dark:prose-invert [&_img]:max-w-full [&_img]:h-auto [&_img]:bg-white [&_img]:p-1 [&_img]:rounded-lg [&_img]:border [&_img]:border-slate-200 [&_svg]:max-w-full [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1 [&_table]:text-xs";

  if (!chartData) {
    return (
      <SafeHtmlStimulus
        html={sanitized}
        scene3d={scene3d}
        className={questionProseClass}
      />
    );
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, "text/html");
  const chartNode = doc.querySelector('[data-chart="true"]');

  const hasScene3dMarker = Boolean(scene3d && hasStimulusMarker(sanitized));

  if (!chartNode) {
    return (
      <>
        <SafeHtmlStimulus
          html={sanitized}
          scene3d={hasScene3dMarker ? scene3d : undefined}
          className={questionProseClass}
        />
        <div className="mb-4 w-full max-w-3xl mx-auto min-w-0 overflow-hidden">
          <ChartRenderer data={chartData} />
        </div>
        {scene3d && !hasScene3dMarker && <Scene3DViewer scene={scene3d} />}
      </>
    );
  }

  const marker = "___CHART_MARKER___";
  chartNode.insertAdjacentText("beforebegin", marker);
  chartNode.remove();

  const newHtml = doc.body.innerHTML;
  const parts = newHtml.split(marker);
  const sceneInPartIndex = scene3d
    ? parts.findIndex((p) => hasStimulusMarker(p))
    : -1;

  return (
    <div className={questionProseClass}>
      {parts.map((part, index) => (
        <React.Fragment key={index}>
          <SafeHtmlStimulus
            html={part}
            scene3d={index === sceneInPartIndex ? scene3d : undefined}
          />
          {index < parts.length - 1 && (
            <div className="my-4 w-full max-w-3xl mx-auto min-w-0 overflow-hidden">
              <ChartRenderer data={chartData} />
            </div>
          )}
        </React.Fragment>
      ))}
      {scene3d && sceneInPartIndex === -1 && <Scene3DViewer scene={scene3d} />}
    </div>
  );
};

interface ReviewSectionProps {
  exam: Exam;
  result: Result;
}

export const ReviewSection: React.FC<ReviewSectionProps> = ({
  exam,
  result,
}) => {
  const [openHints, setOpenHints] = useState<Record<string, boolean>>({});
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});

  const showKeys = Boolean(exam.config?.showCorrectAnswer);

  const toggleHint = (qId: string) => {
    setOpenHints((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };

  const toggleSteps = (qId: string) => {
    setOpenSteps((prev) => ({ ...prev, [qId]: !prev[qId] }));
  };

  return (
    <section
      id="student-review-section"
      aria-label="Pembahasan dan rekapan jawaban"
      className="mt-8 space-y-4 text-left border-t border-slate-50 dark:border-slate-800 pt-6 sm:pt-8 animate-fade-in min-w-0 max-w-full"
    >
      {exam.questions
        .filter((q) => q.questionType !== "INFO")
        .map((q, idx) => {
          const rawStudentAns = result.answers?.[q.id] || "";
          const studentAns = rawStudentAns.trim().length > 0 ? rawStudentAns : "-";
          const correctAns = q.correctAnswer || "-";
          const manualGrade = result.answers?.[`_grade_${q.id}`];

          let isAnsweredByStudent = rawStudentAns.trim().length > 0;
          let isCorrect =
            showKeys && evaluateQuestionAnswerStatus(q, result.answers) === "CORRECT";

          let displayStudentAns = studentAns;
          let displayCorrectAns = correctAns;

          if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
            const parsedStudent = parseList(rawStudentAns, q.options);
            isAnsweredByStudent = parsedStudent.length > 0;
            try {
              parsedStudent.sort(
                (a, b) =>
                  (q.options || []).indexOf(a) - (q.options || []).indexOf(b),
              );
              if (parsedStudent.length > 0) {
                displayStudentAns = parsedStudent
                  .map((p) => `• ${p}`)
                  .join("<br/>");
              } else {
                displayStudentAns = "-";
              }
              const parsedCorrect = parseList(correctAns, q.options);
              parsedCorrect.sort(
                (a, b) =>
                  (q.options || []).indexOf(a) - (q.options || []).indexOf(b),
              );
              if (parsedCorrect.length > 0) {
                displayCorrectAns = parsedCorrect
                  .map((p) => `• ${p}`)
                  .join("<br/>");
              }
            } catch {
              /* ignore */
            }
          } else if (
            q.questionType === "TRUE_FALSE" ||
            q.questionType === "MATCHING"
          ) {
            const unwrapParagraph = (t: string) =>
              (t || "").replace(/^\s*<p[^>]*>/i, "").replace(/<\/p>\s*$/i, "").trim();

            if (q.questionType === "TRUE_FALSE") {
              let tfRows = q.trueFalseRows;
              if ((!tfRows || tfRows.length === 0) && q.correctAnswer) {
                try {
                  const parsedKey = JSON.parse(q.correctAnswer);
                  if (Array.isArray(parsedKey)) tfRows = parsedKey;
                } catch {
                  /* ignore */
                }
              }
              const trueLabel = (q.categoryLabels && q.categoryLabels[0]) || "Benar";
              const falseLabel = (q.categoryLabels && q.categoryLabels[1]) || "Salah";
              displayCorrectAns =
                tfRows
                  ?.map(
                    (r) =>
                      `• ${unwrapParagraph(r.text)}: <strong>${r.answer ? trueLabel : falseLabel}</strong>`,
                  )
                  .join("<br/>") || correctAns;
              try {
                const ansObj = rawStudentAns ? JSON.parse(rawStudentAns) : {};
                isAnsweredByStudent = Boolean(
                  ansObj &&
                    typeof ansObj === "object" &&
                    Object.values(ansObj as Record<string, unknown>).some(
                      (v) => v !== null && v !== undefined && String(v).trim().length > 0,
                    ),
                );
                displayStudentAns =
                  tfRows
                    ?.map((r, i) => {
                      const boolVal = parseFlexibleBool(ansObj[i]);
                      const valLabel =
                        boolVal === true
                          ? trueLabel
                          : boolVal === false
                            ? falseLabel
                            : "-";
                      return `• ${unwrapParagraph(r.text)}: <strong>${valLabel}</strong>`;
                    })
                    .join("<br/>") || studentAns;
              } catch {
                /* keep raw studentAns */
              }
            } else {
              let pairs = q.matchingPairs;
              if ((!pairs || pairs.length === 0) && q.correctAnswer) {
                try {
                  const parsedKey = JSON.parse(q.correctAnswer);
                  if (Array.isArray(parsedKey)) pairs = parsedKey;
                } catch {
                  /* ignore */
                }
              }
              displayCorrectAns =
                pairs
                  ?.map((p) => `• ${p.left} → <strong>${p.right}</strong>`)
                  .join("<br/>") || correctAns;
              try {
                const ansObj = rawStudentAns ? JSON.parse(rawStudentAns) : {};
                isAnsweredByStudent = Boolean(
                  ansObj &&
                    typeof ansObj === "object" &&
                    Object.values(ansObj as Record<string, unknown>).some(
                      (v) => v !== null && v !== undefined && String(v).trim().length > 0,
                    ),
                );
                displayStudentAns =
                  pairs
                    ?.map(
                      (p, i) =>
                        `• ${p.left} → <strong>${ansObj[i] || "-"}</strong>`,
                    )
                    .join("<br/>") || studentAns;
              } catch {
                /* keep raw studentAns */
              }
            }
          }

          if (manualGrade) {
            isCorrect = showKeys && manualGrade === "CORRECT";
          }

          const isPendingManualEssay =
            showKeys && q.questionType === "ESSAY" && !manualGrade;

          const solutionContent = q.solutionSteps || q.explanation || "";

          return (
            <article
              key={q.id}
              aria-labelledby={`review-q-heading-${q.id}`}
              className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 hover:border-slate-200 dark:hover:border-slate-600 transition-colors min-w-0 max-w-full overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <h4
                  id={`review-q-heading-${q.id}`}
                  className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500 tracking-widest shrink-0"
                >
                  Soal {idx + 1}
                </h4>
                {q.questionType === "QUESTIONNAIRE" ? (
                  <span className="text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wide bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300">
                    Respon Tercatat
                  </span>
                ) : !showKeys ? (
                  <span
                    className={`text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wide ${
                      isAnsweredByStudent
                        ? "bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300"
                        : "bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {isAnsweredByStudent ? "Sudah Dijawab" : "Kosong"}
                  </span>
                ) : isPendingManualEssay ? (
                  <span className="text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wide bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300">
                    Menunggu Penilaian
                  </span>
                ) : (
                  <span
                    className={`text-[10px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wide ${isCorrect ? "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400" : "bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400"}`}
                  >
                    {isCorrect ? "Benar" : "Salah"}
                  </span>
                )}
              </div>
              {renderQuestionTextWithChart(q.questionText, q.chartData, q.scene3d)}

              <div className="text-xs space-y-2.5 sm:space-y-2 bg-white dark:bg-slate-900 p-3 sm:p-3.5 rounded-xl border border-slate-100 dark:border-slate-700 min-w-0 max-w-full overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1.5 sm:gap-3 min-w-0">
                  <span className="text-[11px] sm:text-xs text-slate-400 dark:text-slate-500 font-bold shrink-0">
                    Jawaban Kamu:
                  </span>
                  <div
                    className={`text-left sm:text-right font-black option-content w-full sm:w-auto sm:flex-1 min-w-0 max-w-full break-words leading-relaxed [&_p]:inline [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_img]:max-w-full [&_img]:h-auto [&_svg]:max-w-full [&_table]:text-[11px] ${
                      q.questionType === "QUESTIONNAIRE"
                        ? "text-indigo-600 dark:text-indigo-400"
                        : !showKeys || isPendingManualEssay
                          ? isAnsweredByStudent
                            ? "text-slate-800 dark:text-slate-100"
                            : "text-slate-400 dark:text-slate-500 italic font-medium"
                          : isCorrect
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    <SafeHtmlStimulus
                      html={enrichAccessibleMathHtml(sanitizeHtml(displayStudentAns))}
                      inline
                      hideControls
                    />
                  </div>
                </div>
                {showKeys && q.questionType !== "QUESTIONNAIRE" && (
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start border-t border-slate-100 dark:border-slate-800 pt-2.5 sm:pt-2 mt-2 gap-1.5 sm:gap-3 min-w-0">
                    <span className="text-[11px] sm:text-xs text-slate-400 dark:text-slate-500 font-bold shrink-0">
                      Kunci Jawaban:
                    </span>
                    <div className="text-left sm:text-right font-black text-slate-700 dark:text-slate-300 option-content w-full sm:w-auto sm:flex-1 min-w-0 max-w-full break-words leading-relaxed [&_p]:inline [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_img]:max-w-full [&_img]:h-auto [&_svg]:max-w-full [&_table]:text-[11px]">
                      <SafeHtmlStimulus
                        html={enrichAccessibleMathHtml(sanitizeHtml(displayCorrectAns))}
                        inline
                        hideControls
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Petunjuk Pengerjaan & Langkah Pengerjaan (Hanya jika diizinkan oleh guru) */}
              {((exam.config?.showHints && q.hint && q.hint.trim() !== "") ||
                (exam.config?.showSolutionSteps && solutionContent.trim() !== "")) && (
                <div className="mt-3 pt-3 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-col gap-2">
                  {/* Accordion Petunjuk Pengerjaan */}
                  {exam.config?.showHints && q.hint && q.hint.trim() !== "" && (
                    <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 overflow-hidden bg-amber-50/40 dark:bg-amber-950/20">
                      <button
                        type="button"
                        onClick={() => toggleHint(q.id)}
                        aria-expanded={Boolean(openHints[q.id])}
                        aria-controls={`review-hint-panel-${q.id}`}
                        className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-amber-100/50 dark:hover:bg-amber-900/30 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <LightBulbIcon aria-hidden="true" className="w-4 h-4 text-amber-500 shrink-0" />
                          <span className="text-xs font-bold text-amber-800 dark:text-amber-300 truncate">
                            Petunjuk Pengerjaan
                          </span>
                        </div>
                        <div aria-hidden="true" className="flex items-center gap-1.5 shrink-0 text-amber-600 dark:text-amber-400 text-[11px] font-semibold">
                          <span>{openHints[q.id] ? "Tutup" : "Buka"}</span>
                          {openHints[q.id] ? (
                            <ChevronUpIcon className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDownIcon className="w-3.5 h-3.5" />
                          )}
                        </div>
                      </button>

                      {openHints[q.id] && (
                        <div
                          id={`review-hint-panel-${q.id}`}
                          className="px-3.5 pb-3.5 pt-1 text-xs text-slate-700 dark:text-slate-200 border-t border-amber-100 dark:border-amber-900/40 leading-relaxed min-w-0 max-w-full overflow-hidden"
                        >
                          <SafeHtmlStimulus
                            html={enrichAccessibleMathHtml(sanitizeHtml(q.hint))}
                            className="prose prose-sm dark:prose-invert max-w-full min-w-0 break-words text-slate-700 dark:text-slate-200 [&_p]:my-1 [&_img]:max-w-full [&_img]:h-auto [&_img]:bg-white [&_img]:p-1 [&_img]:rounded-lg [&_img]:border [&_img]:border-slate-200 [&_svg]:max-w-full [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_table]:text-xs"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Accordion Langkah Pengerjaan */}
                  {exam.config?.showSolutionSteps && solutionContent.trim() !== "" && (
                    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 overflow-hidden bg-indigo-50/40 dark:bg-indigo-950/20">
                      <button
                        type="button"
                        onClick={() => toggleSteps(q.id)}
                        aria-expanded={Boolean(openSteps[q.id])}
                        aria-controls={`review-steps-panel-${q.id}`}
                        className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-indigo-100/50 dark:hover:bg-indigo-900/30 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <AcademicCapIcon aria-hidden="true" className="w-4 h-4 text-indigo-500 shrink-0" />
                          <span className="text-xs font-bold text-indigo-800 dark:text-indigo-300 truncate">
                            Pembahasan Jawaban & Langkah Penyelesaian
                          </span>
                        </div>
                        <div aria-hidden="true" className="flex items-center gap-1.5 shrink-0 text-indigo-600 dark:text-indigo-400 text-[11px] font-semibold">
                          <span>{openSteps[q.id] ? "Tutup" : "Buka"}</span>
                          {openSteps[q.id] ? (
                            <ChevronUpIcon className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDownIcon className="w-3.5 h-3.5" />
                          )}
                        </div>
                      </button>

                      {openSteps[q.id] && (
                        <div
                          id={`review-steps-panel-${q.id}`}
                          className="px-3.5 pb-3.5 pt-1 text-xs text-slate-700 dark:text-slate-200 border-t border-indigo-100 dark:border-indigo-900/40 leading-relaxed min-w-0 max-w-full overflow-hidden"
                        >
                          <SafeHtmlStimulus
                            html={enrichAccessibleMathHtml(sanitizeHtml(solutionContent))}
                            className="prose prose-sm dark:prose-invert max-w-full min-w-0 break-words text-slate-700 dark:text-slate-200 [&_p]:my-1 [&_img]:max-w-full [&_img]:h-auto [&_img]:bg-white [&_img]:p-1 [&_img]:rounded-lg [&_img]:border [&_img]:border-slate-200 [&_svg]:max-w-full [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_table]:text-xs"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
    </section>
  );
};
