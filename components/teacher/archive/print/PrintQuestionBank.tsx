import React from "react";
import type { Exam } from "../../../../types";
import { parseList, isAnswerMatch, sanitizeHtml } from "../../examUtils";
import { Scene3DViewer } from "../../../Scene3DViewer";
import { ChartRenderer } from "../../../ChartRenderer";
import { renderMathInHtml } from "../../../../utils/mathRenderer";
import { getSafeImageUrl } from "../../../../utils/mediaWhitelist";

interface PrintQuestionBankProps {
  exam: Exam;
  pageBreakBefore?: boolean;
  showConfigSummary?: boolean;
}

const renderPrintHtml = (raw?: string): string =>
  renderMathInHtml(sanitizeHtml(raw || "", { forPrint: true }));

export const PrintQuestionBank: React.FC<PrintQuestionBankProps> = ({
  exam,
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
    <div className={`mb-4 ${pageBreakBefore ? "break-before-page pt-4" : ""}`}>
      {showConfigSummary && (
        <div className="mb-5 p-3.5 rounded-lg border border-slate-300 bg-slate-50/70 avoid-break-inside">
          <h3 className="font-bold text-xs uppercase tracking-wider mb-2.5 text-slate-800 border-b border-slate-200 pb-1.5">
            Detail Konfigurasi Ujian
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[8.5pt]">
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
              <p className="text-slate-500 font-semibold uppercase text-[7.5pt]">KKM / Durasi</p>
              <p className="font-bold text-slate-900">
                KKM {exam.config.kkm ?? "-"} • {exam.config.timeLimit || "-"} Menit
              </p>
            </div>
            <div>
              <p className="text-slate-500 font-semibold uppercase text-[7.5pt]">Komposisi Soal</p>
              <p className="font-bold text-slate-900">
                {activeQuestionCount} Butir Soal
                {infoStimulusCount > 0 ? ` + ${infoStimulusCount} Stimulus` : ""}
              </p>
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 text-[8pt] text-slate-700">
            <span className="font-bold text-slate-800">Target Kelas:</span> {targetClassesText}
          </div>
        </div>
      )}

      <h3 className="font-bold text-sm uppercase tracking-wider mb-3 border-l-4 border-slate-800 pl-2 break-after-avoid">
        Naskah Soal, Kunci Jawaban &amp; Pembahasan
      </h3>
      {questions.length === 0 ? (
        <div className="p-4 border border-slate-300 rounded-lg bg-slate-50 text-xs text-slate-700">
          Naskah soal tidak tersedia pada arsip ini. Gunakan fitur pemulihan soal pada Pratinjau Arsip sebelum mencetak bank soal.
        </div>
      ) : (
        <div className="space-y-4">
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
          return (
          <div
            key={q.id}
            className={`avoid-break-inside mb-4 p-4 border rounded-lg ${
              isInfo
                ? "border-blue-300 border-l-4 border-l-blue-600 bg-blue-50/40"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 mb-3">
              {isInfo ? (
                <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded text-[10px] font-black uppercase border border-blue-200">
                  INFO / STIMULUS
                </span>
              ) : (
                <>
                  <span className="w-6 h-6 flex items-center justify-center bg-slate-100 rounded text-xs font-bold text-slate-700 border border-slate-200">
                    {questionNumber}
                  </span>
                  {q.category && (
                    <span className="text-[9px] font-bold text-slate-600">
                      Kategori: {q.category}
                    </span>
                  )}
                  {q.level && (
                    <span className="text-[9px] font-bold text-indigo-700">
                      • Level: {q.level}
                    </span>
                  )}
                  <span className="text-[9px] font-bold bg-purple-50 text-purple-700 px-2 py-0.5 rounded border border-purple-200 uppercase">
                    Bobot: {q.scoreWeight || 1}
                  </span>
                </>
              )}
            </div>
            
            <div dangerouslySetInnerHTML={{ __html: renderPrintHtml(q.questionText).replace(/(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi, "") }} className="print-soal-content prose prose-sm max-w-none text-slate-800 mb-3" />
            {safeImageUrl && (
              <div className="my-2 text-center">
                <img
                  src={safeImageUrl}
                  alt={`Stimulus Soal ${isInfo ? rawIdx + 1 : questionNumber}`}
                  className="mx-auto max-h-56 max-w-full object-contain rounded border border-slate-200"
                  referrerPolicy="no-referrer"
                />
              </div>
            )}
            {q.chartData && (
              <div className="my-3 w-full max-w-md mx-auto">
                <ChartRenderer data={q.chartData} />
              </div>
            )}
            {q.scene3d && <Scene3DViewer scene={q.scene3d} forPrint={true} />}
            
            {(q.questionType === "MULTIPLE_CHOICE" || q.questionType === "COMPLEX_MULTIPLE_CHOICE") && q.options && (
              <div className="space-y-2">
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
                      className={`p-3 rounded-lg border text-sm flex items-baseline justify-between gap-2 ${
                        isCorrect 
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900 font-bold" 
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      <div className="flex items-baseline gap-3 flex-1 min-w-0">
                        <span className={`font-bold shrink-0 ${isCorrect ? "text-emerald-700" : "text-slate-500"}`}>
                          {letter}.
                        </span>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(opt) }} />
                          {safeOptImg && (
                            <img
                              src={safeOptImg}
                              alt={`Opsi ${letter}`}
                              className="max-h-28 max-w-full object-contain rounded border border-slate-200 bg-white p-0.5"
                              referrerPolicy="no-referrer"
                            />
                          )}
                        </div>
                      </div>
                      {isCorrect && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-200">
                          Kunci Benar
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            
            {q.questionType === "TRUE_FALSE" && (q.trueFalseRows || (q as any).true_false_rows) && (
              <table className="w-full text-xs mt-2 border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-200 p-2 text-left font-bold">Pernyataan</th>
                    <th className="border border-slate-200 p-2 text-center font-bold w-24">Jawaban</th>
                  </tr>
                </thead>
                <tbody>
                  {(q.trueFalseRows || (q as any).true_false_rows || []).map((row: any, i: number) => {
                    const isTrue = row.answer === true || String(row.answer).toLowerCase() === "true" || String(row.answer).toLowerCase() === "benar" || String(row.answer) === "1";
                    return (
                      <tr key={i}>
                        <td className="border border-slate-200 p-2 option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(row.text) }} />
                        <td className={`border border-slate-200 p-2 text-center font-bold ${isTrue ? "text-emerald-600 bg-emerald-50" : "text-red-500 bg-red-50"}`}>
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
              <table className="w-full text-xs mt-2 border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-200 p-2 text-left font-bold w-1/2">Kiri</th>
                    <th className="border border-slate-200 p-2 text-left font-bold w-1/2">Kanan (Pasangan)</th>
                  </tr>
                </thead>
                <tbody>
                  {(q.matchingPairs || (q as any).matching_pairs || []).map((pair: any, i: number) => (
                    <tr key={i}>
                      <td className="border border-slate-200 p-2 option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(pair.left) }} />
                      <td className="border border-slate-200 p-2 font-bold text-emerald-600 bg-emerald-50 option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(pair.right) }} />
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            
            {(q.questionType === "FILL_IN_THE_BLANK" || q.questionType === "ESSAY") && (
              <div className="mt-4 p-3 bg-emerald-50 border border-emerald-100 rounded-lg">
                <p className="text-[10px] font-bold text-emerald-600 uppercase mb-1">Kunci Jawaban</p>
                {q.questionType === "FILL_IN_THE_BLANK" ? (
                   <div className="flex flex-wrap gap-2 mt-1">
                     {parseList(q.correctAnswer || (q as any).correct_answer || "Tidak ada").map((ans, i) => (
                       <span key={i} className="px-2 py-1 bg-emerald-100 text-emerald-800 rounded border border-emerald-200 text-sm font-bold option-content" dangerouslySetInnerHTML={{ __html: renderPrintHtml(ans) }} />
                     ))}
                   </div>
                ) : (
                  <div className="text-emerald-900 text-sm font-medium prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: renderPrintHtml(q.correctAnswer || (q as any).correct_answer || "Tidak ada") }} />
                )}
              </div>
            )}

            {(q.explanation || (q as any).solution || (q as any).pembahasan) && (
              <div className="mt-3 p-3 bg-blue-50/50 border border-blue-100 rounded-lg">
                <p className="text-[10px] font-bold text-blue-700 uppercase mb-1">Pembahasan Soal:</p>
                <div className="text-slate-700 text-xs prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: renderPrintHtml(q.explanation || (q as any).solution || (q as any).pembahasan) }} />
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
