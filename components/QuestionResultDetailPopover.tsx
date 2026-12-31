import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import type { Question } from "../types";
import {
  XMarkIcon,
  CheckIcon,
  LightBulbIcon,
  AcademicCapIcon,
} from "./Icons";
import {
  isAnswerMatch,
  parseList,
  normalize,
  sanitizeHtml,
} from "./teacher/examUtils";
import { renderMathInHtml, enrichAccessibleMathHtml } from "../utils/mathRenderer";
import { openVisualLightbox } from "../utils/lightboxUtils";
import { getSafeImageUrl } from "../utils/mediaWhitelist";
import { SafeHtmlStimulus } from "./SafeHtmlStimulus";
import { ChartRenderer } from "./ChartRenderer";
import { Scene3DViewer } from "./Scene3DViewer";

interface QuestionResultDetailPopoverProps {
  question: Question;
  questionIndex: number;
  answers: Record<string, string>;
  status: string; // "CORRECT" | "WRONG" | "EMPTY"
  isManual?: boolean;
  isGraded?: boolean | string;
  showCorrectAnswer?: boolean;
  showSolutionSteps?: boolean;
  showHints?: boolean;
  size?: "sm" | "md";
}

const hasQuestionAnswer = (q: Question, ans: string): boolean => {
  if (!ans || ans.trim().length === 0) return false;
  if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
    return parseList(ans, q.options).length > 0;
  }
  if (q.questionType === "TRUE_FALSE" || q.questionType === "MATCHING") {
    try {
      const parsed = JSON.parse(ans);
      return Boolean(
        parsed &&
          typeof parsed === "object" &&
          Object.values(parsed as Record<string, unknown>).some(
            (v) => v !== null && v !== undefined && String(v).trim().length > 0,
          ),
      );
    } catch {
      return false;
    }
  }
  return true;
};

export const QuestionResultDetailPopover: React.FC<
  QuestionResultDetailPopoverProps
> = ({
  question,
  questionIndex,
  answers,
  status,
  isManual = false,
  isGraded = false,
  showCorrectAnswer = true,
  showSolutionSteps = true,
  showHints,
  size = "sm",
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen]);

  const studentAns = answers[question.id] || "";
  const correctAns = question.correctAnswer || "";
  const isAnsweredByStudent = hasQuestionAnswer(question, studentAns);
  const canShowHints = showHints ?? showSolutionSteps;

  // Hitung poin dan status terpadu
  const maxPoints = (question as Question & { points?: number }).points ?? question.scoreWeight ?? 1;
  let statusText = "Kosong (Tidak Dijawab)";
  let pointsText = showCorrectAnswer ? `0/${maxPoints} Poin` : "Tidak Diisi";
  let statusBadgeStyle =
    "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";

  // Styling badge warna nomor soal
  let badgeColorClass =
    "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600";

  if (question.questionType === "QUESTIONNAIRE") {
    if (isAnsweredByStudent) {
      badgeColorClass =
        "bg-indigo-500 dark:bg-indigo-600 text-white font-black hover:bg-indigo-600";
      statusText = "Respon Tercatat";
      pointsText = "Non-Skor";
      statusBadgeStyle =
        "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800";
    } else {
      badgeColorClass =
        "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600";
      statusText = "Kosong (Tidak Diisi)";
      pointsText = "Non-Skor";
      statusBadgeStyle =
        "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";
    }
  } else if (!showCorrectAnswer) {
    if (isAnsweredByStudent) {
      badgeColorClass =
        "bg-indigo-500 dark:bg-indigo-600 text-white font-black hover:bg-indigo-600";
      statusText = "Sudah Dijawab";
      pointsText = "Tercatat";
      statusBadgeStyle =
        "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800";
    } else {
      badgeColorClass =
        "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600";
      statusText = "Kosong (Tidak Dijawab)";
      pointsText = "Belum Diisi";
      statusBadgeStyle =
        "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";
    }
  } else if (isManual && !isGraded && question.questionType === "ESSAY") {
    badgeColorClass =
      "bg-amber-300 dark:bg-amber-500 text-slate-900 font-black hover:bg-amber-400";
    statusText = "Belum Dinilai";
    pointsText = `Maks ${maxPoints} Poin`;
    statusBadgeStyle =
      "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800";
  } else if (status === "CORRECT") {
    badgeColorClass =
      "bg-emerald-400 dark:bg-emerald-600 text-white font-black hover:bg-emerald-500";
    statusText = "Jawaban Benar";
    pointsText = `${maxPoints}/${maxPoints} Poin`;
    statusBadgeStyle =
      "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800";
  } else if (status === "WRONG") {
    badgeColorClass =
      "bg-rose-400 dark:bg-rose-600 text-white font-black hover:bg-rose-500";
    statusText = "Jawaban Salah";
    pointsText = `0/${maxPoints} Poin`;
    statusBadgeStyle =
      "bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800";
  } else {
    statusText = "Kosong (Tidak Dijawab)";
    pointsText = `0/${maxPoints} Poin`;
    statusBadgeStyle =
      "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";
  }

  const handleTriggerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsModalOpen(true);
  };

  const solutionContent = question.solutionSteps || question.explanation || "";

  // Helper render konten soal
  const renderDetailContent = (onClose?: () => void) => {
    return (
      <div className="space-y-3.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
        {/* Header Rincian Terpadu & Tombol Tutup Bersanding Aman */}
        <div className="flex items-start sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <h3
              id={`popover-q-title-${question.id}`}
              className="font-black text-sm sm:text-base text-slate-900 dark:text-white shrink-0"
            >
              Soal #{questionIndex + 1}
            </h3>
            <span
              className={`text-[10px] sm:text-xs font-bold px-2.5 py-0.5 sm:py-1 rounded-full border ${statusBadgeStyle} inline-flex items-center gap-1.5`}
            >
              <span>{statusText}</span>
              <span aria-hidden="true" className="opacity-40">·</span>
              <span className="font-mono font-bold">{pointsText}</span>
            </span>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 -mt-1 -mr-1 cursor-pointer"
              aria-label="Tutup Detail Soal"
            >
              <XMarkIcon aria-hidden="true" className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Teks Soal */}
        <div className="bg-slate-50/80 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
            Pertanyaan:
          </p>
          {(() => {
            let processedHtml = enrichAccessibleMathHtml(
              renderMathInHtml(sanitizeHtml(question.questionText || "-")),
            );
            if (/\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]/i.test(processedHtml)) {
              processedHtml = processedHtml.replace(
                /(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,
                '<span data-chart="true"></span>',
              );
            }
            const proseClass =
              "font-medium text-slate-800 dark:text-slate-200 prose prose-sm max-w-none dark:prose-invert leading-relaxed [&_img]:max-w-full [&_img]:max-h-72 [&_img]:object-contain [&_img]:rounded-xl [&_img]:border [&_img]:border-slate-200 dark:[&_img]:border-slate-600 [&_img]:bg-white [&_img]:p-1 [&_img]:mx-auto [&_img]:my-2 [&_svg]:max-w-full [&_svg]:max-h-72 [&_svg]:mx-auto [&_svg]:my-2 [&_table]:w-auto [&_table]:max-w-full [&_table]:overflow-x-auto";

            if (!question.chartData) {
              return (
                <SafeHtmlStimulus
                  html={processedHtml}
                  scene3d={question.scene3d}
                  compact3d={true}
                  className={proseClass}
                />
              );
            }

            const parser = new DOMParser();
            const doc = parser.parseFromString(processedHtml, "text/html");
            const chartNode = doc.querySelector('[data-chart="true"]');
            const hasScene3dMarker = Boolean(
              question.scene3d && /\\?\[\s*(?:ai_svg|STIMULUS)(?::\s*[^\]]*)?\s*\\?\]/i.test(processedHtml),
            );
            if (!chartNode) {
              return (
                <>
                  <SafeHtmlStimulus
                    html={processedHtml}
                    scene3d={hasScene3dMarker ? question.scene3d : undefined}
                    compact3d={true}
                    className={proseClass}
                  />
                  <div className="my-2 w-full max-w-md mx-auto">
                    <ChartRenderer data={question.chartData} />
                  </div>
                  {question.scene3d && !hasScene3dMarker && (
                    <Scene3DViewer scene={question.scene3d} compact={true} />
                  )}
                </>
              );
            }

            const marker = "___CHART_MARKER___";
            chartNode.insertAdjacentText("beforebegin", marker);
            chartNode.remove();
            const parts = doc.body.innerHTML.split(marker);
            const sceneInPartIndex = question.scene3d
              ? parts.findIndex((p) =>
                  /\\?\[\s*(?:ai_svg|STIMULUS)(?::\s*[^\]]*)?\s*\\?\]/i.test(p),
                )
              : -1;
            return (
              <div className={proseClass}>
                {parts.map((part, pIdx) => (
                  <React.Fragment key={pIdx}>
                    <SafeHtmlStimulus
                      html={part}
                      scene3d={pIdx === sceneInPartIndex ? question.scene3d : undefined}
                      compact3d={true}
                    />
                    {pIdx < parts.length - 1 && (
                      <div className="my-2 w-full max-w-md mx-auto">
                        <ChartRenderer data={question.chartData} />
                      </div>
                    )}
                  </React.Fragment>
                ))}
                {question.scene3d && sceneInPartIndex === -1 && (
                  <Scene3DViewer scene={question.scene3d} compact={true} />
                )}
              </div>
            );
          })()}
          {(() => {
            const safeImageUrl = getSafeImageUrl(question.imageUrl);
            if (!safeImageUrl) return null;
            return (
              <div
                style={{ colorScheme: "light", forcedColorAdjust: "none" }}
                className="mt-2.5 flex flex-col items-center justify-center p-2 rounded-xl bg-white text-slate-900 border border-slate-200 dark:border-slate-600"
              >
                <img
                  src={safeImageUrl}
                  alt={`Stimulus Soal #${questionIndex + 1}`}
                  className="max-w-full max-h-64 sm:max-h-72 object-contain bg-white rounded-lg shadow-2xs cursor-pointer hover:opacity-95"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onClick={(e) => {
                    e.stopPropagation();
                    openVisualLightbox({
                      src: safeImageUrl,
                      alt: `Stimulus Soal #${questionIndex + 1}`,
                      title: `Gambar Stimulus Soal #${questionIndex + 1}`,
                    });
                  }}
                />
                <span className="text-[10px] text-slate-400 mt-1">Klik gambar untuk memperbesar</span>
              </div>
            );
          })()}
        </div>

        {/* Opsi & Jawaban: Pilihan Ganda Biasa */}
        {question.questionType === "MULTIPLE_CHOICE" && question.options && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Pilihan Jawaban:
            </p>
            <div className="space-y-1.5">
              {question.options.map((opt, oIdx) => {
                const optLetter = String.fromCharCode(65 + oIdx);
                const isSelectedByStudent =
                  isAnsweredByStudent &&
                  (studentAns === opt ||
                    isAnswerMatch(studentAns, opt, "MULTIPLE_CHOICE", question.options));
                const isCorrectOption =
                  showCorrectAnswer &&
                  Boolean(correctAns) &&
                  isAnswerMatch(correctAns, opt, "MULTIPLE_CHOICE", question.options);

                let cardStyle =
                  "bg-white dark:bg-slate-800/80 border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-300";
                let badgeNode: React.ReactNode = null;

                if (showCorrectAnswer) {
                  if (isCorrectOption) {
                    cardStyle =
                      "bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-bold ring-1 ring-emerald-400/30";
                    badgeNode = (
                      <span className="text-[9px] bg-emerald-600 text-white font-extrabold px-1.5 py-0.5 rounded ml-auto shrink-0 flex items-center gap-0.5">
                        <CheckIcon className="w-2.5 h-2.5" /> Kunci Benar
                      </span>
                    );
                  }

                  if (isSelectedByStudent) {
                    if (isCorrectOption) {
                      badgeNode = (
                        <span className="text-[9px] bg-emerald-600 text-white font-extrabold px-1.5 py-0.5 rounded ml-auto shrink-0 flex items-center gap-0.5">
                          <CheckIcon className="w-2.5 h-2.5" /> Jawaban Siswa (Benar)
                        </span>
                      );
                    } else {
                      cardStyle =
                        "bg-rose-50/90 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 font-bold ring-1 ring-rose-400/30";
                      badgeNode = (
                        <span className="text-[9px] bg-rose-600 text-white font-extrabold px-1.5 py-0.5 rounded ml-auto shrink-0 flex items-center gap-0.5">
                          <XMarkIcon className="w-2.5 h-2.5" /> Jawaban Siswa (Salah)
                        </span>
                      );
                    }
                  }
                } else if (isSelectedByStudent) {
                  cardStyle =
                    "bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 font-bold ring-1 ring-indigo-400/30";
                  badgeNode = (
                    <span className="text-[9px] bg-indigo-600 text-white font-extrabold px-1.5 py-0.5 rounded ml-auto shrink-0 flex items-center gap-0.5">
                      <CheckIcon className="w-2.5 h-2.5" /> Pilihan Siswa
                    </span>
                  );
                }

                return (
                  <div
                    key={oIdx}
                    className={`flex items-baseline gap-2 p-2 rounded-xl border text-xs transition-colors ${cardStyle}`}
                  >
                    <span className="w-5 h-5 rounded-lg bg-black/5 dark:bg-white/10 inline-flex items-center justify-center font-bold text-[10px] shrink-0">
                      {optLetter}
                    </span>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <SafeHtmlStimulus
                        html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(opt)))}
                        inline
                        hideControls
                        className="option-content [&_img]:max-h-20 [&_img]:max-w-full [&_img]:object-contain"
                      />
                      {(() => {
                        const safeOptImg = getSafeImageUrl(question.optionImages?.[oIdx]);
                        if (!safeOptImg) return null;
                        return (
                          <img
                            src={safeOptImg}
                            alt={`Gambar Opsi ${optLetter}`}
                            className="max-h-20 sm:max-h-24 max-w-full object-contain rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 mt-0.5 cursor-pointer hover:opacity-95"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onClick={(e) => {
                              e.stopPropagation();
                              openVisualLightbox({
                                src: safeOptImg,
                                alt: `Gambar Opsi ${optLetter}`,
                                title: `Gambar Pilihan ${optLetter}`,
                              });
                            }}
                          />
                        );
                      })()}
                    </div>
                    {badgeNode}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pilihan Ganda Kompleks */}
        {question.questionType === "COMPLEX_MULTIPLE_CHOICE" &&
          question.options && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Pilihan Ganda Kompleks:
              </p>
              <div className="space-y-1.5">
                {question.options.map((opt, oIdx) => {
                  const studentChoices = parseList(studentAns, question.options);
                  const correctChoices = parseList(correctAns, question.options);
                  const isSelected = studentChoices.some(
                    (s) =>
                      normalize(s, "COMPLEX_MULTIPLE_CHOICE") ===
                        normalize(opt, "COMPLEX_MULTIPLE_CHOICE") ||
                      isAnswerMatch(s, opt, "COMPLEX_MULTIPLE_CHOICE", question.options),
                  );
                  const isCorrect =
                    showCorrectAnswer &&
                    correctChoices.some(
                      (c) =>
                        normalize(c, "COMPLEX_MULTIPLE_CHOICE") ===
                          normalize(opt, "COMPLEX_MULTIPLE_CHOICE") ||
                        isAnswerMatch(c, opt, "COMPLEX_MULTIPLE_CHOICE", question.options),
                    );

                  let cardStyle =
                    "bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300";

                  if (showCorrectAnswer) {
                    if (isCorrect) {
                      cardStyle =
                        "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-bold";
                    } else if (isSelected) {
                      cardStyle =
                        "bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 font-bold";
                    }
                  } else if (isSelected) {
                    cardStyle =
                      "bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 font-bold";
                  }

                  return (
                    <div
                      key={oIdx}
                      className={`flex items-start gap-2 p-2 rounded-xl border text-xs ${cardStyle}`}
                    >
                      <div className="w-4 h-4 rounded border flex items-center justify-center shrink-0 mt-0.5">
                        {isSelected && (
                          <CheckIcon className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <SafeHtmlStimulus
                          html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(opt)))}
                          inline
                          hideControls
                          className="option-content [&_img]:max-h-20 [&_img]:max-w-full [&_img]:object-contain"
                        />
                        {(() => {
                          const safeOptImg = getSafeImageUrl(question.optionImages?.[oIdx]);
                          if (!safeOptImg) return null;
                          return (
                            <img
                              src={safeOptImg}
                              alt={`Gambar Opsi ${String.fromCharCode(65 + oIdx)}`}
                              className="max-h-20 sm:max-h-24 max-w-full object-contain rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 mt-0.5 cursor-pointer hover:opacity-95"
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onClick={(e) => {
                                e.stopPropagation();
                                openVisualLightbox({
                                  src: safeOptImg,
                                  alt: `Gambar Opsi ${String.fromCharCode(65 + oIdx)}`,
                                  title: `Gambar Pilihan ${String.fromCharCode(65 + oIdx)}`,
                                });
                              }}
                            />
                          );
                        })()}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        {isSelected && (
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded text-white ${
                              !showCorrectAnswer
                                ? "bg-indigo-600"
                                : isCorrect
                                  ? "bg-emerald-600"
                                  : "bg-rose-600"
                            }`}
                          >
                            Pilihan Siswa
                          </span>
                        )}
                        {showCorrectAnswer && isCorrect && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                            Kunci Benar
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        {/* Tipe Benar-Salah (True/False) */}
        {question.questionType === "TRUE_FALSE" && question.trueFalseRows && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Pernyataan {(question.categoryLabels && question.categoryLabels[0]) || "Benar"} / {(question.categoryLabels && question.categoryLabels[1]) || "Salah"}:
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-800/80">
              {question.trueFalseRows.map((row, rIdx) => {
                const trueLabel = (question.categoryLabels && question.categoryLabels[0]) || "Benar";
                const falseLabel = (question.categoryLabels && question.categoryLabels[1]) || "Salah";
                let rawStudentVal: boolean | undefined = undefined;
                try {
                  const parsed = JSON.parse(studentAns);
                  if (parsed && typeof parsed === "object" && parsed[rIdx] !== undefined) {
                    rawStudentVal = Boolean(parsed[rIdx]);
                  }
                } catch {
                  /* ignore */
                }
                const studentRowLabel =
                  rawStudentVal === true ? trueLabel : rawStudentVal === false ? falseLabel : "-";
                const correctRowLabel = row.answer ? trueLabel : falseLabel;
                const isRowMatch =
                  showCorrectAnswer &&
                  rawStudentVal !== undefined &&
                  rawStudentVal === row.answer;
                const statementHtml =
                  row.text || (row as { statement?: string }).statement || "-";

                return (
                  <div
                    key={rIdx}
                    className="p-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex-1 font-medium text-slate-700 dark:text-slate-200 min-w-0">
                      <SafeHtmlStimulus
                        html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(statementHtml)))}
                        inline
                        hideControls
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          !showCorrectAnswer
                            ? rawStudentVal !== undefined
                              ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                            : isRowMatch
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        Siswa: {studentRowLabel}
                      </span>
                      {showCorrectAnswer && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Kunci: {correctRowLabel}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tipe Menjodohkan (Matching) */}
        {question.questionType === "MATCHING" && question.matchingPairs && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Pasangan Menjodohkan:
            </p>
            <div className="space-y-1.5">
              {question.matchingPairs.map((pair, pIdx) => {
                let studentPairRight = "-";
                try {
                  const parsed = JSON.parse(studentAns);
                  const val = parsed?.[pIdx] ?? parsed?.[pair.left];
                  if (val !== undefined && val !== null && String(val).trim() !== "") {
                    studentPairRight = String(val);
                  }
                } catch {
                  /* ignore */
                }
                const hasPairAnswer = studentPairRight !== "-";
                const isPairMatch =
                  showCorrectAnswer &&
                  hasPairAnswer &&
                  isAnswerMatch(studentPairRight, pair.right, "MATCHING");

                return (
                  <div
                    key={pIdx}
                    className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-xs flex flex-col gap-1"
                  >
                    <SafeHtmlStimulus
                      html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(pair.left)))}
                      className="font-bold text-slate-800 dark:text-slate-200"
                    />
                    <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          !showCorrectAnswer
                            ? hasPairAnswer
                              ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                              : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                            : isPairMatch
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                        }`}
                      >
                        Pasangan Siswa:{" "}
                        <SafeHtmlStimulus
                          html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(studentPairRight)))}
                          inline
                          hideControls
                          className="inline [&_p]:inline"
                        />
                      </span>
                      {showCorrectAnswer && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Kunci:{" "}
                          <SafeHtmlStimulus
                            html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(pair.right)))}
                            inline
                            hideControls
                            className="inline [&_p]:inline"
                          />
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tipe Isian Singkat & Esai */}
        {(question.questionType === "FILL_IN_THE_BLANK" ||
          question.questionType === "ESSAY") && (
          <div className="space-y-2">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-1">
                Jawaban Siswa:
              </span>
              <p className="font-medium text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                {studentAns || "(Kosong)"}
              </p>
            </div>
            {showCorrectAnswer && correctAns && (
              <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block mb-1">
                  Kunci Jawaban / Pembahasan Singkat:
                </span>
                <SafeHtmlStimulus
                  html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(correctAns)))}
                  className="font-bold text-emerald-900 dark:text-emerald-200 prose prose-sm max-w-none dark:prose-invert"
                />
              </div>
            )}
          </div>
        )}

        {/* Tipe Kuisioner / Angket */}
        {question.questionType === "QUESTIONNAIRE" && (
          <div className="space-y-2">
            <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 block mb-1">
                Respon / Pilihan Siswa:
              </span>
              <p className="font-bold text-indigo-950 dark:text-indigo-100">
                {studentAns ? (
                  question.questionnaireFormat === "rating" ? (
                    `★ Rating ${studentAns} dari 5 Bintang`
                  ) : question.questionnaireFormat === "scale" ? (
                    `Skala Nilai ${studentAns} (${studentAns === String(question.scaleMin ?? 1) ? question.scaleLabels?.[0] || "" : studentAns === String(question.scaleMax ?? 5) ? question.scaleLabels?.[1] || "" : "Pilihan Siswa"})`
                  ) : (
                    studentAns
                  )
                ) : (
                  <span className="text-slate-400 italic font-normal">Tidak Mengisi</span>
                )}
              </p>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
              * Butir soal kuisioner murni menghimpun data umpan balik dan tidak dihitung ke skor kompetensi siswa.
            </p>
          </div>
        )}

        {/* Petunjuk Pengerjaan (Jika Diizinkan & Tersedia) */}
        {canShowHints && question.hint && question.hint.trim() !== "" && (
          <div className="mt-3 p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/80">
            <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-black text-xs mb-1.5">
              <LightBulbIcon aria-hidden="true" className="w-4 h-4 shrink-0 text-amber-500" />
              <span>Petunjuk Pengerjaan:</span>
            </div>
            <SafeHtmlStimulus
              html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(question.hint)))}
              className="text-xs text-amber-950 dark:text-amber-100 leading-relaxed prose prose-sm max-w-none dark:prose-invert"
            />
          </div>
        )}

        {/* Pembahasan / Langkah Penyelesaian (Jika Diizinkan & Tersedia) */}
        {showSolutionSteps && solutionContent.trim() !== "" && (
          <div className="mt-3 p-3 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/80">
            <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 font-black text-xs mb-1.5">
              <AcademicCapIcon aria-hidden="true" className="w-4 h-4 shrink-0 text-indigo-500" />
              <span>Pembahasan Soal:</span>
            </div>
            <SafeHtmlStimulus
              html={enrichAccessibleMathHtml(renderMathInHtml(sanitizeHtml(solutionContent)))}
              className="text-xs text-indigo-950 dark:text-indigo-200 leading-relaxed prose prose-sm max-w-none dark:prose-invert"
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Tombol Kotak Nomor Soal */}
      <button
        type="button"
        onClick={handleTriggerClick}
        className={`${
          size === "md" ? "w-9 h-9 text-xs" : "w-7 h-7 text-[10px]"
        } flex items-center justify-center rounded-lg font-bold cursor-pointer transition-all duration-150 transform hover:scale-105 active:scale-95 shadow-2xs select-none ${badgeColorClass}`}
        title={`Soal #${questionIndex + 1}: ${statusText} · ${pointsText} (Klik untuk rincian)`}
        aria-label={`Rincian Soal nomor ${questionIndex + 1}, ${statusText}, ${pointsText}`}
      >
        <span aria-hidden="true">{questionIndex + 1}</span>
      </button>

      {/* Modal Dialog Pop-up Rincian Saat Diklik */}
      {isModalOpen &&
        createPortal(
          <div
            data-app-portal="true"
            data-math-ignore="true"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`popover-q-title-${question.id}`}
            className="fixed inset-0 z-[10000] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fade-in"
            onClick={() => setIsModalOpen(false)}
          >
            <div
              className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 max-h-[88vh] overflow-y-auto custom-scrollbar animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              {renderDetailContent(() => setIsModalOpen(false))}

              <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="min-h-[44px] px-5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
