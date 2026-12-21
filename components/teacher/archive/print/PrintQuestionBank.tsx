import type { Exam, Result } from "../../../../types";
import { parseList, isAnswerMatch, sanitizeHtml } from "../../examUtils";
import { Scene3DViewer } from "../../../Scene3DViewer";
import { ChartRenderer } from "../../../ChartRenderer";
import { renderMathInHtml } from "../../../../utils/mathRenderer";
import { getSafeImageUrl } from "../../../../utils/mediaWhitelist";
import { resolveClassSessionBreakdown } from "../archivePrintUtils";

interface PrintQuestionBankProps {
  exam: Exam;
  results?: Result[];
  pageBreakBefore?: boolean;
  showConfigSummary?: boolean;
}

const renderPrintHtml = (raw?: string): string =>
  renderMathInHtml(sanitizeHtml(raw || "", { forPrint: true }));

const stripHtmlForLengthCheck = (raw: string): string =>
  raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\\[a-zA-Z]+/g, "")
    .replace(/[${}\s]+/g, " ")
    .trim();

const shouldUseTwoColumnOptions = (
  options: string[],
  optionImages?: string[],
): boolean => {
  if (!Array.isArray(options) || options.length < 2 || options.length > 6) {
    return false;
  }
  if (
    Array.isArray(optionImages) &&
    optionImages.some((img) => Boolean(getSafeImageUrl(img)))
  ) {
    return false;
  }
  return options.every((opt) => {
    const raw = String(opt || "");
    if (/<(table|img|svg|pre|ul|ol|blockquote)\b/i.test(raw)) return false;
    if (/<br\s*\/?>/i.test(raw)) return false;
    if ((raw.match(/<\/p>/gi) || []).length > 1) return false;
    return stripHtmlForLengthCheck(raw).length <= 32;
  });
};

export const PrintQuestionBank: React.FC<PrintQuestionBankProps> = ({
  exam,
  results,
  pageBreakBefore = false,
  showConfigSummary = false,
}) => {
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];
  const activeQuestionCount = questions.filter(
    (q) => q.questionType !== "INFO" && (q as { type?: string }).type !== "INFO",
  ).length;
  const infoStimulusCount = questions.length - activeQuestionCount;
  const targetClassesText =
    Array.isArray(exam.config.targetClasses) && exam.config.targetClasses.length > 0
      ? exam.config.targetClasses.join(", ")
      : "Semua Kelas";

  return (
    <div className={`mb-3 ${pageBreakBefore ? "break-before-page pt-3" : ""}`}>
      {showConfigSummary && (
        <div className="mb-4 p-3 rounded-lg border border-slate-300 bg-slate-50/70 avoid-break-inside">
          <h3 className="font-bold text-xs uppercase tracking-wider mb-2 text-slate-800 border-b border-slate-200 pb-1">
            Detail Konfigurasi Ujian
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[8.5pt]">
            <div>
              <p className="text-slate-500 font-semibold uppercase text-[7.5pt]">Mata Pelajaran</p>
              <p className="font-bold text-slate-900">{exam.config.subject}</p>
            </div>
            <div>
              <p className="text-slate-500 font-semibold uppercase text-[7.5pt]">Jenjang / Jenis</p>
              <p className="font-bold text-slate-900">
                {exam.config.classLevel || "-"} • {exam.config.examType || "-"}
              </p>
            </div>
            <div>
              <p className="text-slate-500 font-semibold uppercase text-[7.5pt]">
                {Number(exam.config.kkm) > 0 ? "KKM / Durasi" : "Durasi Ujian"}
              </p>
              <p className="font-bold text-slate-900 tabular-nums">
                {Number(exam.config.kkm) > 0 ? `KKM ${exam.config.kkm} • ` : ""}
                {exam.config.timeLimit || "-"} Menit
              </p>
            </div>
            <div>
              <p className="text-slate-500 font-semibold uppercase text-[7.5pt]">Komposisi Soal</p>
              <p className="font-bold text-slate-900 tabular-nums">
                {activeQuestionCount} Butir Soal
                {infoStimulusCount > 0 ? ` + ${infoStimulusCount} Stimulus` : ""}
              </p>
            </div>
          </div>
          <div className="mt-1.5 pt-1.5 border-t border-slate-200 text-[8pt] text-slate-700">
            <span className="font-bold text-slate-800">Target Kelas:</span> {targetClassesText}
          </div>
          {results && results.length > 0 && (() => {
            const breakdown = resolveClassSessionBreakdown(results);
            const multiSchool = new Set(breakdown.map((b) => b.schoolName)).size > 1;
            return (
              <div className="mt-1 pt-1 border-t border-slate-200 text-[8pt] text-slate-700">
                <span className="font-bold text-slate-800">Peserta per Kelas/Sesi:</span>{" "}
                {breakdown
                  .map(
                    (b) =>
                      `${multiSchool ? `${b.schoolName} - ` : ""}${b.className} (${b.studentCount} Siswa)`,
                  )
                  .join(", ")}{" "}
                • <span className="font-semibold text-slate-900">Total {results.length} Siswa</span>
              </div>
            );
          })()}
        </div>
      )}

      <h3 className="font-bold text-xs uppercase tracking-wider mb-2.5 border-l-4 border-slate-800 pl-2 break-after-avoid">
        Naskah Soal, Kunci Jawaban &amp; Pembahasan
      </h3>
      {questions.length === 0 ? (
        <div className="p-4 border border-slate-300 rounded-lg bg-slate-50 text-xs text-slate-700">
          Naskah soal tidak tersedia pada arsip ini. Gunakan fitur pemulihan soal pada Pratinjau Arsip sebelum mencetak bank soal.
        </div>
      ) : (
        <div className="space-y-2.5">
        {questions.map((q, rawIdx) => {
          const isInfo = q.questionType === "INFO" || (q as { type?: string }).type === "INFO";
          const questionNumber =
            questions
              .slice(0, rawIdx)
              .filter(
                (item) =>
                  item.questionType !== "INFO" &&
                  (item as { type?: string }).type !== "INFO",
              ).length + 1;
          const safeImageUrl = getSafeImageUrl(q.imageUrl);
          const useTwoColOptions =
            (q.questionType === "MULTIPLE_CHOICE" ||
              q.questionType === "COMPLEX_MULTIPLE_CHOICE") &&
            Array.isArray(q.options) &&
            shouldUseTwoColumnOptions(q.options, q.optionImages);

          return (
          <div
            key={q.id}
            className={`print-soal-card avoid-break-inside mb-2.5 p-2.5 border rounded-lg ${
              isInfo
                ? "border-blue-300 border-l-4 border-l-blue-600 bg-blue-50/40"
                : "border-slate-200 bg-white"
            }`}
          >
            <div data-question-meta="single-row" className="flex items-center gap-2 mb-1.5">
              {isInfo ? (
                <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded text-[9px] font-black uppercase border border-blue-200">
                  INFO / STIMULUS
                </span>
              ) : (
                <>
                  <span className="w-5 h-5 shrink-0 flex items-center justify-center bg-slate-100 rounded text-[10px] font-bold text-slate-700 border border-slate-200 tabular-nums">
                    {questionNumber}
                  </span>
                  <div className="min-w-0 flex-1 text-[8pt] leading-tight text-slate-600">
                    {q.category && (
                      <span className="font-semibold text-slate-700">
                        Kategori: {q.category}
                      </span>
                    )}
                    {q.category && q.level && (
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">
                        &bull;
                      </span>
                    )}
                    {q.level && (
                      <span className="font-semibold text-indigo-700">
                        Level: {q.level}
                      </span>
                    )}
                    {(q.category || q.level) && (
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">
                        &bull;
                      </span>
                    )}
                    <span className="font-semibold text-purple-700 tabular-nums">
                      Bobot: {q.scoreWeight || 1}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div
              dangerouslySetInnerHTML={{
                __html: renderPrintHtml(q.questionText).replace(
                  /(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,
                  "",
                ),
              }}
              className="print-soal-content max-w-none text-[9pt] leading-[1.45] text-slate-800 mb-2 [&_p]:mb-1.5 [&_p:last-child]:mb-0"
            />
            {safeImageUrl && (
              <div className="my-1.5 text-center">
                <img
                  src={safeImageUrl}
                  alt={`Stimulus Soal ${isInfo ? rawIdx + 1 : questionNumber}`}
                  className="mx-auto max-h-56 max-w-full object-contain rounded border border-slate-200"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}
            {q.chartData && (
              <div className="my-1.5 w-full max-w-sm mx-auto">
                <ChartRenderer data={q.chartData} />
              </div>
            )}
            {q.scene3d && <Scene3DViewer scene={q.scene3d} forPrint={true} />}

            {(q.questionType === "MULTIPLE_CHOICE" || q.questionType === "COMPLEX_MULTIPLE_CHOICE") && q.options && (
              <div
                data-option-layout={useTwoColOptions ? "2-col" : "1-col"}
                className={
                  useTwoColOptions
                    ? "grid grid-cols-2 gap-1.5"
                    : "space-y-1.5"
                }
              >
                {q.options.map((opt, i) => {
                  const letter = String.fromCharCode(65 + i);
                  const safeOptImg = getSafeImageUrl(q.optionImages?.[i]);
                  let isCorrect = false;
                  if (q.questionType === "MULTIPLE_CHOICE") {
                    const ans = String(q.correctAnswer || "").trim();
                    isCorrect =
                      ans.toUpperCase() === letter ||
                      ans.toUpperCase().startsWith(`${letter}.`) ||
                      ans === String(i) ||
                      isAnswerMatch(ans, opt, q.questionType, q.options);
                  } else {
                    const answers = parseList(q.correctAnswer, q.options);
                    isCorrect = answers.some((a) => {
                      const cleanA = String(a).trim().toUpperCase();
                      return cleanA === letter || cleanA === String(i) || isAnswerMatch(a, opt, q.questionType, q.options);
                    });
                  }
                  return (
                    <div
                      key={i}
                      className={`px-2.5 py-1.5 rounded-md border text-[8.5pt] flex items-center justify-between gap-2 ${
                        isCorrect
                          ? "print-bg-green border-emerald-300 bg-emerald-50 text-emerald-900 font-bold"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className={`font-bold shrink-0 leading-none ${isCorrect ? "text-emerald-700" : "text-slate-500"}`}>
                          {letter}.
                        </span>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="option-content leading-snug" dangerouslySetInnerHTML={{ __html: renderPrintHtml(opt) }} />
                          {safeOptImg && (
                            <img
                              src={safeOptImg}
                              alt={`Opsi ${letter}`}
                              className="max-h-24 max-w-full object-contain rounded border border-slate-200 bg-white p-0.5"
                              referrerPolicy="no-referrer"
                            />
                          )}
                        </div>
                      </div>
                      {isCorrect && (
                        <span className="shrink-0 text-[7.5pt] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-200 whitespace-nowrap">
                          Kunci Benar
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {q.questionType === "TRUE_FALSE" && (q.trueFalseRows || (q as any).true_false_rows) && (
              <table className="w-full text-[8.5pt] mt-1.5 border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-200 px-2 py-1 text-left font-bold">Pernyataan</th>
                    <th className="border border-slate-200 px-2 py-1 text-center font-bold w-24">Jawaban</th>
                  </tr>
                </thead>
                <tbody>
                  {(q.trueFalseRows || (q as any).true_false_rows || []).map((row: any, i: number) => {
                    const isTrue = row.answer === true || String(row.answer).toLowerCase() === "true" || String(row.answer).toLowerCase() === "benar" || String(row.answer) === "1";
                    return (
                      <tr key={i}>
                        <td className="border border-slate-200 px-2 py-1 option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(row.text) }} />
                        <td className={`border border-slate-200 px-2 py-1 text-center font-bold ${isTrue ? "print-bg-green text-emerald-700 bg-emerald-50" : "print-bg-red text-rose-700 bg-rose-50"}`}>
                          {isTrue
                            ? (q.categoryLabels && q.categoryLabels[0]) || "Benar"
                            : (q.categoryLabels && q.categoryLabels[1]) || "Salah"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {q.questionType === "MATCHING" && (q.matchingPairs || (q as any).matching_pairs) && (
              <table className="w-full text-[8.5pt] mt-1.5 border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-200 px-2 py-1 text-left font-bold w-1/2">Kiri</th>
                    <th className="border border-slate-200 px-2 py-1 text-left font-bold w-1/2">Kanan (Pasangan)</th>
                  </tr>
                </thead>
                <tbody>
                  {(q.matchingPairs || (q as any).matching_pairs || []).map((pair: any, i: number) => (
                    <tr key={i}>
                      <td className="border border-slate-200 px-2 py-1 option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(pair.left) }} />
                      <td className="border border-slate-200 px-2 py-1 font-bold print-bg-green text-emerald-700 bg-emerald-50 option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(pair.right) }} />
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {(q.questionType === "FILL_IN_THE_BLANK" || q.questionType === "ESSAY") && (
              <div className="mt-2 p-2.5 bg-emerald-50 border border-emerald-100 rounded-md">
                <p className="text-[8pt] font-bold text-emerald-700 uppercase mb-1">Kunci Jawaban</p>
                {q.questionType === "FILL_IN_THE_BLANK" ? (
                   <div className="flex flex-wrap gap-1.5 mt-1">
                     {parseList(q.correctAnswer || (q as any).correct_answer || "Tidak ada").map((ans, i) => (
                       <span key={i} className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded border border-emerald-200 text-[8.5pt] font-bold option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(ans) }} />
                     ))}
                   </div>
                ) : (
                  <div className="text-emerald-900 text-[8.5pt] font-medium max-w-none" dangerouslySetInnerHTML={{ __html: renderPrintHtml(q.correctAnswer || (q as any).correct_answer || "Tidak ada") }} />
                )}
              </div>
            )}

            {(q.explanation || (q as any).solution || (q as any).pembahasan) && (
              <div className="mt-2 px-2.5 py-1.5 bg-blue-50/50 border border-blue-100 rounded-md">
                <p className="text-[7.5pt] font-bold text-blue-700 uppercase mb-0.5">Pembahasan Soal:</p>
                <div className="print-soal-content text-slate-700 text-[8pt] leading-[1.4] max-w-none [&_p]:mb-1 [&_p:last-child]:mb-0" dangerouslySetInnerHTML={{ __html: renderPrintHtml(q.explanation || (q as any).solution || (q as any).pembahasan) }} />
              </div>
            )}
          </div>
          );
        })}
        </div>
      )}
    </div>
  );
};
