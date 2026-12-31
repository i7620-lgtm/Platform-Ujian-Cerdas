import React, { useState, useMemo } from "react";
import type { Question, Result } from "../../../types";
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "../../Icons";
import { parseList, isAnswerMatch, sanitizeHtml, evaluateQuestionAnswerStatus } from "../examUtils";
import { useQuestionAnalysisItemLogic } from "./useQuestionAnalysisItemLogic";
import { getSafeImageUrl } from "../../../utils/mediaWhitelist";
import { openVisualLightbox } from "../../../utils/lightboxUtils";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";

const QuestionnaireAnalysisContent: React.FC<{
  q: Question;
  distribution: { counts: Record<string, number>; totalAnswered: number; totalStudents: number };
  examResults: Result[];
}> = ({ q, distribution, examResults }) => {
  const format = q.questionnaireFormat || "scale";
  const responseRate = distribution.totalStudents > 0
    ? Math.round((distribution.totalAnswered / distribution.totalStudents) * 100)
    : 0;

  // Hitung rata-rata skor numerik jika skala atau rating
  let sumNumeric = 0;
  let countNumeric = 0;
  Object.entries(distribution.counts).forEach(([ans, count]) => {
    const num = parseFloat(ans);
    if (!isNaN(num)) {
      sumNumeric += num * count;
      countNumeric += count;
    }
  });
  const avg = countNumeric > 0 ? String(Math.round(sumNumeric / countNumeric)) : null;

  const scaleMin = q.scaleMin ?? 1;
  const scaleMax = q.scaleMax ?? 5;
  const scaleLabels = q.scaleLabels || ["Sangat Tidak Setuju", "Sangat Setuju"];
  const options = q.options && q.options.length > 0
    ? q.options
    : ["Sangat Tidak Setuju", "Tidak Setuju", "Netral", "Setuju", "Sangat Setuju"];

  const textResponses = useMemo(() => {
    return examResults
      .map((r) => ({
        studentName: r.student.fullName,
        className: r.student.class,
        text: (r.answers[q.id] || "").trim(),
      }))
      .filter((item) => item.text.length > 0);
  }, [examResults, q.id]);

  return (
    <div className="space-y-4">
      {/* Header Metric */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50">
        <div>
          <span className="text-[10px] font-black uppercase text-indigo-700 dark:text-indigo-300 tracking-wider block">
            Tingkat Partisipasi Respon:
          </span>
          <p className="text-sm font-black text-indigo-950 dark:text-indigo-100 mt-0.5">
            {distribution.totalAnswered} / {distribution.totalStudents} Siswa ({responseRate}%)
          </p>
        </div>
        {avg && (
          <div>
            <span className="text-[10px] font-black uppercase text-indigo-700 dark:text-indigo-300 tracking-wider block">
              Rata-rata Skor Penilaian:
            </span>
            <p className="text-sm font-black text-amber-600 dark:text-amber-400 mt-0.5">
              ★ {avg} <span className="text-xs font-normal text-slate-500">/ {format === "rating" ? "5" : `${Math.round(scaleMax)}`}</span>
            </p>
          </div>
        )}
      </div>

      {/* Skala Likert Distribution */}
      {format === "scale" && (
        <div className="space-y-2">
          <div className="flex justify-between items-center text-[11px] font-bold text-slate-500 mb-1">
            <span>{scaleLabels[0] || `Nilai ${scaleMin}`}</span>
            <span>{scaleLabels[1] || `Nilai ${scaleMax}`}</span>
          </div>
          {Array.from({ length: scaleMax - scaleMin + 1 }, (_, i) => scaleMin + i).map((val) => {
            const count = distribution.counts[String(val)] || 0;
            const pct = distribution.totalAnswered > 0 ? Math.round((count / distribution.totalAnswered) * 100) : 0;
            return (
              <div key={val} className="relative flex items-center justify-between p-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-700/40">
                <div className="flex items-center gap-2.5 z-10 w-full">
                  <span className="w-6 h-6 flex shrink-0 items-center justify-center rounded-lg font-black bg-indigo-600 text-white text-xs">
                    {val}
                  </span>
                  <span className="flex-1 font-semibold text-slate-700 dark:text-slate-300">
                    Nilai {val}
                  </span>
                  <span className="font-bold text-slate-700 dark:text-slate-200 shrink-0">
                    {count} Siswa ({pct}%)
                  </span>
                </div>
                <div
                  className="absolute top-0 left-0 h-full rounded-lg bg-indigo-400/20 dark:bg-indigo-500/20"
                  style={{ width: `${pct}%` }}
                ></div>
              </div>
            );
          })}
        </div>
      )}

      {/* Rating Bintang Distribution */}
      {format === "rating" && (
        <div className="space-y-2">
          {[5, 4, 3, 2, 1].map((star) => {
            const count = distribution.counts[String(star)] || 0;
            const pct = distribution.totalAnswered > 0 ? Math.round((count / distribution.totalAnswered) * 100) : 0;
            return (
              <div key={star} className="relative flex items-center justify-between p-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-700/40">
                <div className="flex items-center gap-2.5 z-10 w-full">
                  <span className="w-16 flex shrink-0 items-center font-bold text-amber-500 text-xs">
                    {"★".repeat(star)}
                  </span>
                  <span className="flex-1 font-semibold text-slate-700 dark:text-slate-300">
                    {star} Bintang
                  </span>
                  <span className="font-bold text-slate-700 dark:text-slate-200 shrink-0">
                    {count} Siswa ({pct}%)
                  </span>
                </div>
                <div
                  className="absolute top-0 left-0 h-full rounded-lg bg-amber-400/20 dark:bg-amber-500/20"
                  style={{ width: `${pct}%` }}
                ></div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pilihan Opini (Radio) Distribution */}
      {format === "choice" && (
        <div className="space-y-2">
          {options.map((opt, i) => {
            const count = distribution.counts[opt] || 0;
            const pct = distribution.totalAnswered > 0 ? Math.round((count / distribution.totalAnswered) * 100) : 0;
            return (
              <div key={i} className="relative flex items-center justify-between p-2.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-700/40">
                <div className="flex items-center gap-2.5 z-10 w-full">
                  <span className="w-5 h-5 flex shrink-0 items-center justify-center rounded font-bold bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs">
                    {String.fromCharCode(65 + i)}
                  </span>
                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div
                      className="font-medium text-slate-800 dark:text-slate-200 [&_p]:inline"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt || "") }}
                    ></div>
                    {(() => {
                      const safeOptImg = getSafeImageUrl(q.optionImages?.[i]);
                      if (!safeOptImg) return null;
                      return (
                        <img
                          src={safeOptImg}
                          alt={`Gambar Opsi ${String.fromCharCode(65 + i)}`}
                          className="max-h-16 max-w-full object-contain rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 mt-0.5"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      );
                    })()}
                  </div>
                  <span className="font-bold text-slate-700 dark:text-slate-200 shrink-0 ml-2">
                    {count} Siswa ({pct}%)
                  </span>
                </div>
                <div
                  className="absolute top-0 left-0 h-full rounded-lg bg-indigo-400/20 dark:bg-indigo-500/20"
                  style={{ width: `${pct}%` }}
                ></div>
              </div>
            );
          })}
        </div>
      )}

      {/* Respon Teks Terbuka */}
      {format === "text" && (
        <div className="space-y-2.5">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
            Tanggapan & Refleksi Siswa ({textResponses.length} Tanggapan):
          </p>
          {textResponses.length > 0 ? (
            <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar">
              {textResponses.map((item, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs shadow-2xs"
                >
                  <div className="flex items-center justify-between text-[10px] font-bold text-indigo-600 dark:text-indigo-400 mb-1">
                    <span>{item.studentName}</span>
                    {item.className && <span>Kelas {item.className}</span>}
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 italic leading-relaxed">
                    "{item.text}"
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 italic p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
              Belum ada respon teks yang dihimpun dari siswa.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export const QuestionAnalysisItem: React.FC<{
  q: Question;
  index: number;
  stats: { correctRate: number };
  examResults: Result[];
  onUpdateKey?: (qId: string, newKey: string) => Promise<void>;
}> = ({ q, index, stats, examResults, onUpdateKey }) => {
  const {
    isExpanded,
    setIsExpanded,
    isEditingKey,
    setIsEditingKey,
    tempKey,
    setTempKey,
    isSaving,
    handleSaveKey,
    difficultyColor,
    difficultyLabel,
    distribution,
    isCorrectAnswer,
    getInitialKey,
  } = useQuestionAnalysisItemLogic({ q, stats, examResults, onUpdateKey });
  const hasVisualStimulus = Boolean(
    (q.imageUrl && q.imageUrl.trim() !== "") ||
    (q.questionText && (q.questionText.includes("<img") || q.questionText.includes("<svg"))) ||
    (q.optionImages && q.optionImages.some((img) => !!img && img.trim() !== "")) ||
    q.chartData ||
    q.scene3d
  );

  return (
    <div
      className={`border rounded-2xl bg-white dark:bg-slate-800 transition-all duration-300 overflow-hidden ${isExpanded ? "shadow-md ring-1 ring-indigo-50 border-indigo-100 dark:border-indigo-900 dark:ring-indigo-900" : "border-slate-100 dark:border-slate-700 hover:border-indigo-100 dark:hover:border-indigo-900"}`}
    >
      <div
        className="p-5 cursor-pointer flex flex-col gap-3"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="flex justify-between items-start">
          <span className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
            Soal {index + 1}
          </span>
          {q.questionType === "QUESTIONNAIRE" ? (
            <span className="text-[10px] font-black px-2.5 py-1 rounded-lg uppercase border bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800">
              Kuisioner • Non-Skor
            </span>
          ) : (
            <span
              className={`text-[10px] font-black px-2.5 py-1 rounded-lg uppercase border ${difficultyColor}`}
            >
              {stats.correctRate}% Benar • {difficultyLabel}
            </span>
          )}
        </div>

        {(q.category || q.level || q.scoreWeight !== undefined || q.questionType === "QUESTIONNAIRE" || hasVisualStimulus) && (
          <div className="flex flex-wrap gap-2 mb-2">
            {q.category && (
              <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                {q.category}
              </span>
            )}
            {q.level && (
              <span className="text-[10px] font-bold bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300 px-2 py-0.5 rounded border border-blue-100 dark:border-blue-800">
                {q.level}
              </span>
            )}
            {hasVisualStimulus && (
              <span className="text-[10px] font-bold bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800 flex items-center gap-1">
                <span>🖼️</span> Stimulus Visual
              </span>
            )}
            {q.questionType === "QUESTIONNAIRE" ? (
              <span className="text-[10px] font-bold bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                Non-Skor (0 Poin)
              </span>
            ) : (
              <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                Bobot: {q.scoreWeight || 1}
              </span>
            )}
          </div>
        )}

        {!isExpanded ? (
          <div
            className="text-sm text-slate-700 dark:text-slate-300 line-clamp-2 font-medium option-content [&_img]:hidden [&_svg]:hidden"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.questionText || "-") }}
          ></div>
        ) : (
          <div className="space-y-3" onClick={(e) => e.stopPropagation()}>
            <SafeHtmlStimulus
              html={sanitizeHtml(q.questionText || "-")}
              scene3d={q.scene3d}
              compact3d={true}
              className="text-sm text-slate-800 dark:text-slate-200 font-medium option-content leading-relaxed [&_img]:max-w-full [&_img]:max-h-72 [&_img]:object-contain [&_img]:rounded-xl [&_img]:border [&_img]:border-slate-200 dark:[&_img]:border-slate-600 [&_img]:bg-white [&_img]:p-1 [&_img]:mx-auto [&_img]:my-2 [&_svg]:max-w-full [&_svg]:max-h-72 [&_svg]:mx-auto [&_svg]:my-2 [&_table]:max-w-full [&_table]:overflow-x-auto"
            />

            {/* Dedicated Stimulus Image (q.imageUrl) */}
            {(() => {
              const safeImageUrl = getSafeImageUrl(q.imageUrl);
              if (!safeImageUrl) return null;
              return (
                <div
                  style={{ colorScheme: "light", forcedColorAdjust: "none" }}
                  className="my-3 flex flex-col items-center justify-center p-3 rounded-xl bg-white text-slate-900 border border-slate-200 dark:border-slate-600"
                  onClick={(e) => e.stopPropagation()}
                >
                  <img
                    src={safeImageUrl}
                    alt={`Stimulus Soal ${index + 1}`}
                    className="max-w-full max-h-64 sm:max-h-72 object-contain rounded-lg shadow-xs hover:opacity-95 transition-opacity cursor-pointer border border-slate-200 bg-white"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onClick={() =>
                      openVisualLightbox({
                        src: safeImageUrl,
                        alt: `Stimulus Soal ${index + 1}`,
                        title: `Gambar Stimulus Soal #${index + 1}`,
                      })
                    }
                  />
                  <span className="text-[10px] text-slate-400 mt-1.5 flex items-center gap-1">
                    🔍 Klik gambar untuk memperbesar
                  </span>
                </div>
              );
            })()}
          </div>
        )}

        <div className="w-full bg-slate-100 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden mt-1">
          {q.questionType === "QUESTIONNAIRE" ? (
            <div
              className="h-full transition-all duration-1000 bg-indigo-500"
              style={{
                width: `${distribution.totalStudents > 0 ? Math.round((distribution.totalAnswered / distribution.totalStudents) * 100) : 0}%`,
              }}
            ></div>
          ) : (
            <div
              className={`h-full transition-all duration-1000 ${stats.correctRate >= 80 ? "bg-emerald-500" : stats.correctRate >= 50 ? "bg-orange-500" : "bg-rose-500"}`}
              style={{ width: `${stats.correctRate}%` }}
            ></div>
          )}
        </div>

        {isExpanded && (
          <div className="mt-4 pt-4 border-t border-slate-50 dark:border-slate-700 animate-fade-in">
            {q.questionType === "QUESTIONNAIRE" ? (
              <QuestionnaireAnalysisContent
                q={q}
                distribution={distribution}
                examResults={examResults}
              />
            ) : (
              <>
            {/* NEW: Edit Key Section */}
            {onUpdateKey && (
              <div className="mb-4 p-3 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg border border-indigo-100 dark:border-indigo-800">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase flex items-center gap-2">
                    <CheckCircleIcon className="w-4 h-4" /> Kunci Jawaban
                  </span>
                  {!isEditingKey ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setTempKey(getInitialKey());
                        setIsEditingKey(true);
                      }}
                      className="text-[10px] font-bold bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 px-2 py-1 rounded text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900 transition-colors"
                    >
                      Ubah Kunci
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsEditingKey(false);
                        }}
                        className="text-[10px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                        disabled={isSaving}
                      >
                        Batal
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSaveKey();
                        }}
                        className="text-[10px] font-bold bg-indigo-600 text-white px-3 py-1 rounded hover:bg-indigo-700 disabled:opacity-50 flex items-center gap-1"
                        disabled={isSaving}
                      >
                        {isSaving ? "Menyimpan..." : "Simpan"}
                      </button>
                    </div>
                  )}
                </div>

                {isEditingKey ? (
                  <div
                    className="mt-2 animate-fade-in"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {q.questionType === "MULTIPLE_CHOICE" && q.options ? (
                      <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto custom-scrollbar">
                        {q.options.map((opt, i) => {
                          const isChecked = isAnswerMatch(
                            tempKey,
                            opt,
                            q.questionType,
                            q.options,
                          );
                          return (
                            <label
                              key={i}
                              className={`flex items-center gap-3 p-2 rounded border cursor-pointer transition-colors ${isChecked ? "bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500 dark:bg-emerald-900/30 dark:border-emerald-500" : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700"}`}
                            >
                              <input
                                type="radio"
                                name={`key-${q.id}`}
                                value={opt}
                                checked={isChecked}
                                onChange={(e) => setTempKey(e.target.value)}
                                className="text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                              />
                              <div className="flex-1 min-w-0 flex flex-col gap-1 text-xs text-slate-700 dark:text-slate-300">
                                <div
                                  className="option-content [&_p]:inline [&_img]:max-h-16 [&_img]:max-w-full [&_img]:object-contain [&_img]:inline-block"
                                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt || "") }}
                                ></div>
                                {(() => {
                                  const safeOptImg = getSafeImageUrl(q.optionImages?.[i]);
                                  if (!safeOptImg) return null;
                                  return (
                                    <img
                                      src={safeOptImg}
                                      alt={`Gambar Opsi ${String.fromCharCode(65 + i)}`}
                                      className="max-h-16 max-w-full object-contain rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 mt-0.5"
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                    />
                                  );
                                })()}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    ) : q.questionType === "COMPLEX_MULTIPLE_CHOICE" &&
                      q.options ? (
                      <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto custom-scrollbar">
                        {q.options.map((opt, i) => {
                          const currentKeys = parseList(tempKey, q.options);
                          const isChecked = currentKeys.some((k) =>
                            isAnswerMatch(k, opt, q.questionType, q.options),
                          );
                          return (
                            <label
                              key={i}
                              className={`flex items-center gap-3 p-2 rounded border cursor-pointer transition-colors ${isChecked ? "bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500 dark:bg-emerald-900/30 dark:border-emerald-500" : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700"}`}
                            >
                              <input
                                type="checkbox"
                                value={opt}
                                checked={isChecked}
                                onChange={(e) => {
                                  const currentlyCheckedOptions = (
                                    q.options || []
                                  ).filter((o) =>
                                    currentKeys.some((k) =>
                                      isAnswerMatch(k, o, q.questionType, q.options),
                                    ),
                                  );
                                  let newKeys;
                                  if (e.target.checked) {
                                    newKeys = currentlyCheckedOptions.includes(
                                      opt,
                                    )
                                      ? currentlyCheckedOptions
                                      : [...currentlyCheckedOptions, opt];
                                  } else {
                                    newKeys = currentlyCheckedOptions.filter(
                                      (o) => o !== opt,
                                    );
                                  }
                                  newKeys.sort(
                                    (a, b) =>
                                      (q.options || []).indexOf(a) -
                                      (q.options || []).indexOf(b),
                                  );
                                  setTempKey(JSON.stringify(newKeys));
                                }}
                                className="text-emerald-600 focus:ring-emerald-500 w-4 h-4 rounded"
                              />
                              <div className="flex-1 min-w-0 flex flex-col gap-1 text-xs text-slate-700 dark:text-slate-300">
                                <div
                                  className="option-content [&_p]:inline [&_img]:max-h-16 [&_img]:max-w-full [&_img]:object-contain [&_img]:inline-block"
                                  dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt || "") }}
                                ></div>
                                {(() => {
                                  const safeOptImg = getSafeImageUrl(q.optionImages?.[i]);
                                  if (!safeOptImg) return null;
                                  return (
                                    <img
                                      src={safeOptImg}
                                      alt={`Gambar Opsi ${String.fromCharCode(65 + i)}`}
                                      className="max-h-16 max-w-full object-contain rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 mt-0.5"
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                    />
                                  );
                                })()}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    ) : q.questionType === "TRUE_FALSE" ? (
                      <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar">
                        {(() => {
                          try {
                            const rows = JSON.parse(tempKey);
                            return rows.map(
                              (
                                row: { text: string; answer: boolean },
                                i: number,
                              ) => (
                                <div
                                  key={i}
                                  className="flex items-center justify-between p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                                >
                                  <div
                                    className="text-xs flex-1 mr-4 text-slate-700 dark:text-slate-300 option-content [&_p]:inline [&_img]:max-h-10 [&_img]:inline-block"
                                    dangerouslySetInnerHTML={{
                                      __html: sanitizeHtml(row.text || ""),
                                    }}
                                  ></div>
                                  <div className="flex gap-2 shrink-0">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const newRows = [...rows];
                                        newRows[i].answer = true;
                                        setTempKey(JSON.stringify(newRows));
                                      }}
                                      className={`px-3 py-1.5 text-[10px] font-bold rounded-lg border transition-colors ${row.answer ? "bg-emerald-500 text-white border-emerald-600 shadow-sm" : "bg-slate-50 dark:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600"}`}
                                    >
                                      Benar
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const newRows = [...rows];
                                        newRows[i].answer = false;
                                        setTempKey(JSON.stringify(newRows));
                                      }}
                                      className={`px-3 py-1.5 text-[10px] font-bold rounded-lg border transition-colors ${!row.answer ? "bg-rose-500 text-white border-rose-600 shadow-sm" : "bg-slate-50 dark:bg-slate-700 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-600"}`}
                                    >
                                      Salah
                                    </button>
                                  </div>
                                </div>
                              ),
                            );
                          } catch {
                            return (
                              <p className="text-rose-500 text-xs italic">
                                Gagal memuat data (format tidak valid)
                              </p>
                            );
                          }
                        })()}
                      </div>
                    ) : q.questionType === "MATCHING" ? (
                      <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar">
                        {(() => {
                          try {
                            const pairs = JSON.parse(tempKey);
                            return pairs.map(
                              (
                                pair: { left: string; right: string },
                                i: number,
                              ) => (
                                <div
                                  key={i}
                                  className="flex flex-col gap-1 p-3 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-lg"
                                >
                                  <div className="text-[10px] font-bold text-slate-500 uppercase mb-1">
                                    Pasangan {i + 1}
                                  </div>
                                  <div
                                    className="text-xs text-slate-700 dark:text-slate-300 mb-2 p-2 bg-white dark:bg-slate-800 rounded border border-slate-100 dark:border-slate-700 option-content"
                                    dangerouslySetInnerHTML={{
                                      __html: sanitizeHtml(pair.left || ""),
                                    }}
                                  ></div>
                                  <input
                                    type="text"
                                    value={pair.right}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      const newPairs = [...pairs];
                                      newPairs[i].right = e.target.value;
                                      setTempKey(JSON.stringify(newPairs));
                                    }}
                                    className="w-full text-xs p-2 border rounded bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none"
                                    placeholder="Jawaban Pasangan..."
                                  />
                                </div>
                              ),
                            );
                          } catch {
                            return (
                              <p className="text-rose-500 text-xs italic">
                                Gagal memuat data (format tidak valid)
                              </p>
                            );
                          }
                        })()}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[10px] text-slate-500 italic">
                          Masukkan kunci jawaban baru (teks persis):
                        </p>
                        <input
                          type="text"
                          value={tempKey}
                          onChange={(e) => setTempKey(e.target.value)}
                          className="w-full text-xs p-2 border rounded bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500 outline-none"
                          placeholder="Contoh: Jawaban Benar"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 p-2 rounded border border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400 text-[10px] uppercase font-bold">
                        Saat ini:
                      </span>
                      {q.questionType === "MULTIPLE_CHOICE" ||
                      q.questionType === "FILL_IN_THE_BLANK" ? (
                        q.correctAnswer ? (
                          (() => {
                            const cleanKey = String(q.correctAnswer)
                              .replace(/<[^>]*>/g, "")
                              .replace(/&nbsp;|\u00A0/gi, " ")
                              .trim();
                            const matchedIdx =
                              q.questionType === "MULTIPLE_CHOICE" && q.options
                                ? q.options.findIndex((opt) =>
                                    isAnswerMatch(
                                      q.correctAnswer,
                                      opt,
                                      "MULTIPLE_CHOICE",
                                      q.options,
                                    ),
                                  )
                                : -1;
                            const isLetterOrIdxKey =
                              matchedIdx !== -1 && /^[A-E0-4][.)]?$/i.test(cleanKey);
                            if (isLetterOrIdxKey && q.options) {
                              const letter = String.fromCharCode(65 + matchedIdx);
                              return (
                                <div className="flex items-center gap-1.5 flex-wrap option-content">
                                  <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                    {letter}.
                                  </span>
                                  <div
                                    className="[&_p]:inline [&_img]:max-h-8 [&_img]:inline-block"
                                    dangerouslySetInnerHTML={{
                                      __html: sanitizeHtml(q.options[matchedIdx] || ""),
                                    }}
                                  ></div>
                                </div>
                              );
                            }
                            return (
                              <div
                                className="[&_p]:inline [&_img]:max-h-8 [&_img]:inline-block option-content"
                                dangerouslySetInnerHTML={{
                                  __html: sanitizeHtml(q.correctAnswer),
                                }}
                              ></div>
                            );
                          })()
                        ) : (
                          <span className="text-rose-500 italic">Belum diset</span>
                        )
                      ) : q.questionType === "COMPLEX_MULTIPLE_CHOICE" ? (
                        (() => {
                          const keyList = parseList(q.correctAnswer || "", q.options);
                          return keyList.length > 0 ? (
                            <div
                              className="[&_p]:inline [&_img]:max-h-8 [&_img]:inline-block option-content"
                              dangerouslySetInnerHTML={{
                                __html: sanitizeHtml(keyList.join(" &bull; ")),
                              }}
                            ></div>
                          ) : (
                            <span className="text-rose-500 italic">Belum diset</span>
                          );
                        })()
                      ) : q.questionType === "TRUE_FALSE" && q.trueFalseRows ? (
                        <span className="option-content [&_p]:inline">
                          {q.trueFalseRows.map((r, rIdx) => (
                            <React.Fragment key={rIdx}>
                              {rIdx > 0 && ", "}
                              <span
                                className="inline [&_p]:inline"
                                dangerouslySetInnerHTML={{
                                  __html: sanitizeHtml(r.text || ""),
                                }}
                              />
                              : {r.answer ? "Benar" : "Salah"}
                            </React.Fragment>
                          ))}
                        </span>
                      ) : q.questionType === "MATCHING" && q.matchingPairs ? (
                        <span className="option-content [&_p]:inline">
                          {q.matchingPairs.map((p, pIdx) => (
                            <React.Fragment key={pIdx}>
                              {pIdx > 0 && ", "}
                              <span
                                className="inline [&_p]:inline"
                                dangerouslySetInnerHTML={{
                                  __html: sanitizeHtml(p.left || ""),
                                }}
                              />
                              {" → "}
                              <span
                                className="inline [&_p]:inline"
                                dangerouslySetInnerHTML={{
                                  __html: sanitizeHtml(p.right || ""),
                                }}
                              />
                            </React.Fragment>
                          ))}
                        </span>
                      ) : (
                        <span className="italic text-slate-500">
                          Edit kunci untuk tipe soal ini belum didukung penuh di
                          tampilan ini.
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-3">
              Distribusi Jawaban Siswa
            </p>

            {["MULTIPLE_CHOICE", "COMPLEX_MULTIPLE_CHOICE"].includes(
              q.questionType,
            ) && q.options ? (
              <div className="space-y-2">
                {q.options.map((opt, i) => {
                  // FIX: Sum counts of all answers that match this option (normalized)
                  const count = Object.entries(distribution.counts).reduce(
                    (acc, [ans, c]) => {
                      if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
                        const sList = parseList(ans, q.options);
                        return sList.some((a) =>
                          isAnswerMatch(a, opt, q.questionType, q.options),
                        )
                          ? acc + c
                          : acc;
                      }
                      return isAnswerMatch(ans, opt, q.questionType, q.options)
                        ? acc + c
                        : acc;
                    },
                    0,
                  );

                  const percentage =
                    distribution.totalStudents > 0
                      ? Math.round((count / distribution.totalStudents) * 100)
                      : 0;
                  const isCorrect =
                    q.questionType === "COMPLEX_MULTIPLE_CHOICE"
                      ? q.useCustomWeights &&
                        q.optionWeights &&
                        q.optionWeights.length > 0
                        ? (q.optionWeights[i] || 0) > 0
                        : parseList(q.correctAnswer || "", q.options).some((a) =>
                            isAnswerMatch(a, opt, q.questionType, q.options),
                          )
                      : evaluateQuestionAnswerStatus(q, { [q.id]: opt }) ===
                        "CORRECT";

                  return (
                    <div
                      key={i}
                      className={`relative flex items-center justify-between p-2 rounded-lg text-xs ${isCorrect ? "bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800" : count > 0 ? "bg-slate-50 dark:bg-slate-700/50" : ""}`}
                    >
                      <div className="flex items-baseline gap-2.5 z-10 w-full overflow-hidden">
                        <span
                          className={`w-5 h-5 inline-flex shrink-0 items-center justify-center rounded font-bold ${isCorrect ? "bg-emerald-500 text-white" : "bg-slate-200 dark:bg-slate-600 text-slate-500 dark:text-slate-300"}`}
                        >
                          {String.fromCharCode(65 + i)}
                        </span>
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <div
                            className="[&_p]:inline [&_br]:hidden dark:text-slate-300 option-content [&_img]:max-h-24 [&_img]:max-w-full [&_img]:object-contain [&_img]:rounded [&_img]:inline-block"
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt || "") }}
                          ></div>
                          {(() => {
                            const safeOptionImg = q.optionImages?.[i]
                              ? getSafeImageUrl(q.optionImages[i]!)
                              : null;
                            if (!safeOptionImg) return null;
                            return (
                              <div className="mt-1">
                                <img
                                  src={safeOptionImg}
                                  alt={`Gambar Opsi ${String.fromCharCode(65 + i)}`}
                                  className="max-h-20 sm:max-h-24 max-w-full object-contain rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 cursor-pointer hover:opacity-95"
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    window.open(safeOptionImg, "_blank", "noopener,noreferrer");
                                  }}
                                />
                              </div>
                            );
                          })()}
                        </div>
                        <span className="font-bold text-slate-600 dark:text-slate-300 shrink-0 ml-2">
                          {count} Siswa ({percentage}%)
                        </span>
                      </div>
                      <div
                        className={`absolute top-0 left-0 h-full rounded-lg opacity-10 ${isCorrect ? "bg-emerald-500" : "bg-slate-500"}`}
                        style={{ width: `${percentage}%` }}
                      ></div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto custom-scrollbar bg-slate-50 dark:bg-slate-700/30 p-3 rounded-xl">
                {q.correctAnswer ||
                q.questionType === "TRUE_FALSE" ||
                q.questionType === "MATCHING" ? (
                  <div className="mb-2 p-2 bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-100 dark:border-indigo-800 rounded text-xs text-indigo-700 dark:text-indigo-300">
                    <span className="font-bold">Kunci Jawaban: </span>
                    {q.questionType === "TRUE_FALSE" && q.trueFalseRows ? (
                      <div className="inline">
                        {q.trueFalseRows.map((r, i) => (
                          <span key={i}>
                            <span
                              dangerouslySetInnerHTML={{ __html: sanitizeHtml(r.text || "") }}
                              className="inline answer-key-reset [&_p]:inline [&_span]:inline"
                            />
                            <span className="font-bold">
                              {" "}
                              ({r.answer ? "Benar" : "Salah"})
                            </span>
                            {i < q.trueFalseRows!.length - 1 && ", "}
                          </span>
                        ))}
                      </div>
                    ) : q.questionType === "MATCHING" && q.matchingPairs ? (
                      <span className="inline option-content [&_p]:inline">
                        {q.matchingPairs.map((p, i) => (
                          <React.Fragment key={i}>
                            {i > 0 && ", "}
                            <span
                              className="inline [&_p]:inline"
                              dangerouslySetInnerHTML={{ __html: sanitizeHtml(p.left || "") }}
                            />
                            {" → "}
                            <span
                              className="inline [&_p]:inline"
                              dangerouslySetInnerHTML={{ __html: sanitizeHtml(p.right || "") }}
                            />
                          </React.Fragment>
                        ))}
                      </span>
                    ) : q.questionType === "COMPLEX_MULTIPLE_CHOICE" ? (
                      (() => {
                        const parsed = parseList(q.correctAnswer || "", q.options);
                        if (q.options && q.options.length > 0) {
                          parsed.sort(
                            (a: string, b: string) =>
                              (q.options || []).indexOf(a) -
                              (q.options || []).indexOf(b),
                          );
                        }
                        return parsed.length > 0 ? (
                          <span
                            className="option-content [&_p]:inline"
                            dangerouslySetInnerHTML={{
                              __html: sanitizeHtml(parsed.join(", ")),
                            }}
                          ></span>
                        ) : (
                          <span
                            className="option-content [&_p]:inline"
                            dangerouslySetInnerHTML={{
                              __html: sanitizeHtml(q.correctAnswer || ""),
                            }}
                          ></span>
                        );
                      })()
                    ) : (
                      <span
                        className="option-content [&_p]:inline"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeHtml(q.correctAnswer || ""),
                        }}
                      ></span>
                    )}
                  </div>
                ) : null}
                <ul className="space-y-2">
                  {Object.entries(distribution.counts).map(
                    ([ans, count], idx) => {
                      const isCorrect = isCorrectAnswer(ans);
                      let displayAns = ans;
                      let parsedTrueFalse: any[] | null = null;
                      let parsedMatching: any[] | null = null;

                      try {
                        if (
                          q.questionType === "TRUE_FALSE" &&
                          q.trueFalseRows
                        ) {
                          const parsed = JSON.parse(ans);
                          if (Array.isArray(parsed)) {
                            parsedTrueFalse = parsed;
                          } else if (parsed && typeof parsed === "object") {
                            parsedTrueFalse = q.trueFalseRows.map(
                              (_, rowIdx) => parsed[rowIdx],
                            );
                          }
                        } else if (
                          q.questionType === "MATCHING" &&
                          q.matchingPairs
                        ) {
                          const parsed = JSON.parse(ans);
                          if (Array.isArray(parsed) || (parsed && typeof parsed === "object")) {
                            parsedMatching = q.matchingPairs.map((p, i) => ({
                              left: p.left || "",
                              selected: String(parsed[i] || "-"),
                            }));
                          }
                        } else if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
                          const parsed = parseList(ans, q.options);
                          if (q.options && q.options.length > 0) {
                            parsed.sort(
                              (a: string, b: string) =>
                                (q.options || []).indexOf(a) -
                                (q.options || []).indexOf(b),
                            );
                          }
                          displayAns = parsed
                            .map((p: string) => p.replace(/<[^>]*>?/gm, ""))
                            .join(", ");
                        } else if (ans.startsWith("{")) {
                          const parsed = JSON.parse(ans);
                          displayAns = Object.entries(parsed)
                            .map(([, v]) => `${v}`)
                            .join(", ");
                        } else if (ans.startsWith("[")) {
                          const parsed = JSON.parse(ans);
                          displayAns = parsed
                            .map((p: string) => p.replace(/<[^>]*>?/gm, ""))
                            .join(", ");
                        }
                      } catch {
                        /* ignore */
                      }

                      const knownMatchingRights = new Set<string>(
                        (q.matchingPairs || []).map((p) => p.right),
                      );

                      return (
                        <li
                          key={idx}
                          className={`text-xs flex justify-between border-b border-slate-100 dark:border-slate-700 pb-1 last:border-0 items-center ${isCorrect ? "bg-emerald-50 dark:bg-emerald-900/20 p-1 rounded -mx-1 border-emerald-100 dark:border-emerald-800" : "text-slate-600 dark:text-slate-300"}`}
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
                            {isCorrect && (
                              <CheckCircleIcon className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            )}
                            {parsedTrueFalse && q.trueFalseRows ? (
                              <div className={`italic ${isCorrect ? "text-emerald-700 dark:text-emerald-400 font-medium" : ""} [&_p]:inline option-content`}>
                                {q.trueFalseRows.map((r, rIdx) => (
                                  <React.Fragment key={rIdx}>
                                    {rIdx > 0 && ", "}
                                    <span
                                      className="inline [&_p]:inline"
                                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(r.text || "") }}
                                    />
                                    :{" "}
                                    {(() => {
                                      const rawVal = parsedTrueFalse![rIdx];
                                      const strVal = String(rawVal ?? "")
                                        .trim()
                                        .toLowerCase();
                                      const trueLabel =
                                        q.categoryLabels?.[0] || "Benar";
                                      const falseLabel =
                                        q.categoryLabels?.[1] || "Salah";
                                      if (
                                        rawVal === true ||
                                        strVal === "true" ||
                                        strVal === "1" ||
                                        strVal === "benar"
                                      ) {
                                        return trueLabel;
                                      }
                                      if (
                                        rawVal === false ||
                                        strVal === "false" ||
                                        strVal === "0" ||
                                        strVal === "salah"
                                      ) {
                                        return falseLabel;
                                      }
                                      return "—";
                                    })()}
                                  </React.Fragment>
                                ))}
                              </div>
                            ) : parsedMatching ? (
                              <div className={`italic ${isCorrect ? "text-emerald-700 dark:text-emerald-400 font-medium" : ""} [&_p]:inline option-content`}>
                                {parsedMatching.map((pair, pIdx) => (
                                  <React.Fragment key={pIdx}>
                                    {pIdx > 0 && ", "}
                                    <span
                                      className="inline [&_p]:inline"
                                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(pair.left) }}
                                    />
                                    {" → "}
                                    {knownMatchingRights.has(pair.selected) ? (
                                      <span
                                        className="inline [&_p]:inline"
                                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(pair.selected) }}
                                      />
                                    ) : (
                                      <span>{pair.selected}</span>
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            ) : (
                              <div
                                className={`italic ${isCorrect ? "text-emerald-700 dark:text-emerald-400 font-medium" : ""} whitespace-pre-wrap break-words`}
                              >
                                {displayAns}
                              </div>
                            )}
                          </div>
                          <span
                            className={`font-bold ml-2 shrink-0 ${isCorrect ? "text-emerald-700 dark:text-emerald-400" : ""}`}
                          >
                            {count} Siswa
                          </span>
                        </li>
                      );
                    },
                  )}
                </ul>
              </div>
            )}
            </>
            )}
          </div>
        )}

        <div className="flex justify-center mt-1">
          {isExpanded ? (
            <ChevronUpIcon className="w-4 h-4 text-slate-300 dark:text-slate-600" />
          ) : (
            <ChevronDownIcon className="w-4 h-4 text-slate-300 dark:text-slate-600" />
          )}
        </div>
      </div>
    </div>
  );
};

