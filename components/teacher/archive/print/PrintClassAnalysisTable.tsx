import React from "react";
import type { Exam } from "../../../../types";
import { formatDuration } from "../archiveUtils";
import { parseValidKkmValue } from "../../examUtils";

export interface ClassAnalysisPrintItem {
  schoolName: string;
  className: string;
  studentCount: number;
  activeCount?: number;
  unattemptedCount?: number;
  averageScore: number;
  averageTime: number;
  lowestScore: number;
  highestScore: number;
  passRate?: number;
  passCount?: number;
  questionTypeStats: { type: string; typeName: string; percentage: number }[];
}

interface PrintClassAnalysisTableProps {
  exam: Exam;
  classAnalysisData: ClassAnalysisPrintItem[];
  selectedSchool: string;
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  MULTIPLE_CHOICE: "Pilihan Ganda",
  COMPLEX_MULTIPLE_CHOICE: "PG Kompleks",
  TRUE_FALSE: "Benar / Salah",
  MATCHING: "Menjodohkan",
  FILL_IN_THE_BLANK: "Isian Singkat",
  ESSAY: "Uraian",
};

const formatQuestionTypeLabel = (type: string, typeName?: string): string => {
  if (QUESTION_TYPE_LABELS[type]) return QUESTION_TYPE_LABELS[type];
  if (typeName && typeName.trim()) return typeName.trim();
  return type;
};

export const PrintClassAnalysisTable: React.FC<PrintClassAnalysisTableProps> = ({
  exam,
  classAnalysisData,
  selectedSchool,
}) => {
  const analysisSchools = React.useMemo(
    () => Array.from(new Set(classAnalysisData.map((c) => c.schoolName))),
    [classAnalysisData],
  );

  if (classAnalysisData.length === 0) {
    return (
      <div className="p-6 border border-slate-300 rounded-lg text-center text-xs text-slate-500">
        Belum ada data perbandingan kelas yang sesuai dengan filter aktif.
      </div>
    );
  }

  const kkmVal = parseValidKkmValue(exam.config?.kkm);

  const renderClassComparisonChart = () => {
    const svgW = 680;
    const svgH = 248;
    const padL = 46;
    const padR = 20;
    const padT = 26;
    const padB = analysisSchools.length > 1 ? 56 : 44;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;

    const count = classAnalysisData.length;
    const slotW = plotW / Math.max(1, count);
    const barW = Math.min(34, Math.max(12, slotW * 0.28));
    const pairGap = Math.min(8, Math.max(3, barW * 0.22));
    const yTicks = [0, 25, 50, 75, 100];

    const yFor = (val: number) => {
      const clamped = Math.max(0, Math.min(100, val));
      return padT + plotH - (clamped / 100) * plotH;
    };

    return (
      <div
        data-print-chart="class-comparison"
        className="avoid-break-inside border border-slate-300 rounded-xl bg-white p-3.5 mt-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
          <div>
            <h4 className="font-bold text-xs text-slate-900 uppercase tracking-wide">
              {kkmVal !== undefined
                ? "Grafik Perbandingan Rata-Rata Nilai & Ketuntasan Antar Kelas"
                : "Grafik Perbandingan Rata-Rata Nilai Antar Kelas"}
            </h4>
            <p className="text-[8.5pt] text-slate-500">
              {kkmVal !== undefined
                ? "Skala perbandingan 0–100 untuk skor rata-rata dan persentase ketuntasan siswa"
                : "Skala perbandingan 0–100 untuk skor rata-rata nilai siswa per kelas"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[8.5pt] text-slate-700">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block"></span>
              <span>Rerata Nilai</span>
            </span>
            {kkmVal !== undefined && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block"></span>
                <span>Ketuntasan (%)</span>
              </span>
            )}
            {kkmVal !== undefined && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 border-t-2 border-dashed border-rose-600 inline-block"></span>
                <span>KKM ({kkmVal})</span>
              </span>
            )}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Grafik Perbandingan Rata-Rata Nilai dan Ketuntasan Antar Kelas"
        >
          {/* Y-Axis Grid & Ticks */}
          {yTicks.map((tick) => {
            const yPos = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={yPos}
                  x2={svgW - padR}
                  y2={yPos}
                  stroke={tick === 0 ? "#94a3b8" : "#e2e8f0"}
                  strokeWidth={tick === 0 ? "1.2" : "1"}
                  strokeDasharray={tick === 0 ? undefined : "3 3"}
                />
                <text
                  x={padL - 8}
                  y={yPos + 3.5}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="#64748b"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* KKM Threshold Line */}
          {kkmVal !== undefined && (
            <g>
              <line
                x1={padL}
                y1={yFor(kkmVal)}
                x2={svgW - padR}
                y2={yFor(kkmVal)}
                stroke="#e11d48"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
              <text
                x={svgW - padR - 2}
                y={yFor(kkmVal) - 4}
                textAnchor="end"
                fontSize="8.5"
                fontWeight="bold"
                fill="#be123c"
              >
                KKM {kkmVal}
              </text>
            </g>
          )}

          {/* Grouped Bars per Class */}
          {classAnalysisData.map((item, idx) => {
            const centerX = padL + idx * slotW + slotW / 2;
            const hasPass = kkmVal !== undefined && typeof item.passRate === "number";
            const totalGroupW = hasPass ? barW * 2 + pairGap : barW;
            const avgX = centerX - totalGroupW / 2;
            const passX = avgX + barW + pairGap;

            const avgVal = Math.max(0, Math.min(100, Number(item.averageScore) || 0));
            const passVal = Math.max(0, Math.min(100, Number(item.passRate) || 0));

            const avgY = yFor(avgVal);
            const avgH = Math.max(avgVal > 0 ? 3 : 0, padT + plotH - avgY);

            const passY = yFor(passVal);
            const passH = Math.max(passVal > 0 ? 3 : 0, padT + plotH - passY);

            const shortClassLabel =
              item.className.length > 16
                ? `${item.className.slice(0, 15)}…`
                : item.className;
            const shortSchoolLabel =
              item.schoolName.length > 22
                ? `${item.schoolName.slice(0, 21)}…`
                : item.schoolName;

            return (
              <g key={`${item.schoolName}-${item.className}-${idx}`}>
                {/* Average Score Bar */}
                {avgH > 0 && (
                  <rect
                    x={avgX}
                    y={avgY}
                    width={barW}
                    height={avgH}
                    rx="3"
                    fill="#4f46e5"
                  />
                )}
                <text
                  x={avgX + barW / 2}
                  y={Math.max(12, avgY - 4)}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="bold"
                  fill="#312e81"
                >
                  {avgVal}
                </text>

                {/* Pass Rate Bar (only if KKM is set) */}
                {hasPass && passH > 0 && (
                  <rect
                    x={passX}
                    y={passY}
                    width={barW}
                    height={passH}
                    rx="3"
                    fill="#059669"
                  />
                )}
                {hasPass && (
                  <text
                    x={passX + barW / 2}
                    y={Math.max(12, passY - 4)}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight="bold"
                    fill="#065f46"
                  >
                    {passVal}%
                  </text>
                )}

                {/* X-Axis Labels */}
                <text
                  x={centerX}
                  y={padT + plotH + 15}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="bold"
                  fill="#1e293b"
                >
                  {shortClassLabel}
                </text>
                {analysisSchools.length > 1 && (
                  <text
                    x={centerX}
                    y={padT + plotH + 27}
                    textAnchor="middle"
                    fontSize="8"
                    fill="#64748b"
                  >
                    {shortSchoolLabel}
                  </text>
                )}
                <text
                  x={centerX}
                  y={padT + plotH + (analysisSchools.length > 1 ? 39 : 28)}
                  textAnchor="middle"
                  fontSize="8"
                  fill="#64748b"
                >
                  ({item.studentCount} Siswa)
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <h3 className="font-bold text-sm uppercase tracking-wider mb-3 border-l-4 border-slate-800 pl-2 break-after-avoid">
        Analisis Perbandingan Performa Kelas
      </h3>

      <table className="w-full text-[9pt] border-collapse border border-slate-400">
        <thead className="bg-slate-100">
          <tr>
            <th className="border border-slate-400 px-2 py-1.5 text-left">Sekolah</th>
            <th className="border border-slate-400 px-2 py-1.5 text-left">Kelas</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-16">Partisipan</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-16">Rerata Nilai</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-20">Rerata Waktu</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-20">Min / Max</th>
            {kkmVal !== undefined && (
              <th className="border border-slate-400 px-2 py-1.5 text-center w-24">
                Ketuntasan (KKM {kkmVal})
              </th>
            )}
            <th className="border border-slate-400 px-2 py-1.5 text-left">Detail Performa Soal</th>
          </tr>
        </thead>
        <tbody>
          {analysisSchools.map((school) => {
            const schoolRows = classAnalysisData.filter(
              (c) => c.schoolName === school,
            );
            if (schoolRows.length === 0) return null;

            return (
              <React.Fragment key={school}>
                {selectedSchool === "ALL" && analysisSchools.length > 1 && (
                  <tr className="bg-slate-100 avoid-break">
                    <td
                      colSpan={kkmVal !== undefined ? 8 : 7}
                      className="border border-slate-400 px-2 py-1 text-[8.5pt] font-bold uppercase text-slate-800"
                    >
                      Sekolah: {school}
                    </td>
                  </tr>
                )}
                {schoolRows.map((c, idx) => (
                  <tr key={`${school}-${c.className}-${idx}`} className="avoid-break">
                    <td className="border border-slate-400 px-2 py-1.5 text-slate-700">
                      {c.schoolName}
                    </td>
                    <td className="border border-slate-400 px-2 py-1.5 font-bold text-slate-900">
                      {c.className}
                    </td>
                    <td className="border border-slate-400 px-2 py-1.5 text-center tabular-nums whitespace-nowrap">
                      <div className="font-semibold">{c.studentCount} Siswa</div>
                      {typeof c.unattemptedCount === "number" && c.unattemptedCount > 0 && (
                        <div className="text-[7.5pt] text-slate-500 whitespace-nowrap">
                          {c.activeCount} Mengerjakan • {c.unattemptedCount} Tdk Mengerjakan
                        </div>
                      )}
                    </td>
                    <td
                      className={`border border-slate-400 px-2 py-1.5 text-center font-bold tabular-nums ${
                        kkmVal !== undefined
                          ? c.averageScore >= kkmVal
                            ? "print-bg-green"
                            : "print-bg-red"
                          : "text-slate-900 bg-white"
                      }`}
                    >
                      {c.averageScore}
                    </td>
                    <td className="border border-slate-400 px-2 py-1.5 text-center font-mono tabular-nums whitespace-nowrap">
                      {formatDuration(c.averageTime)}
                    </td>
                    <td className="border border-slate-400 px-2 py-1.5 text-center font-mono tabular-nums whitespace-nowrap">
                      {c.lowestScore ?? 0} - {c.highestScore ?? 0}
                    </td>
                    {kkmVal !== undefined && (
                      <td className="border border-slate-400 px-2 py-1.5 text-center tabular-nums">
                        <span
                          className={`font-bold ${
                            (c.passRate ?? 0) >= 75 ? "text-emerald-800" : "text-rose-800"
                          }`}
                        >
                          {c.passRate ?? 0}%
                        </span>{" "}
                        <span className="text-[8pt] text-slate-600 whitespace-nowrap">
                          ({c.passCount ?? 0} Tuntas)
                        </span>
                      </td>
                    )}
                    <td className="border border-slate-400 px-2 py-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {c.questionTypeStats.map((qt, qIdx) => (
                          <span
                            key={qIdx}
                            className="inline-block px-1.5 py-0.5 bg-slate-50 border border-slate-300 rounded text-[8pt] tabular-nums whitespace-nowrap"
                          >
                            {formatQuestionTypeLabel(qt.type, qt.typeName)}:{" "}
                            <strong>{qt.percentage}%</strong>
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>

      {renderClassComparisonChart()}
    </div>
  );
};
