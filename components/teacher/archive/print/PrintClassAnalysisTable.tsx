import React from "react";
import type { Exam } from "../../../../types";
import { formatDuration } from "../archiveUtils";

export interface ClassAnalysisPrintItem {
  schoolName: string;
  className: string;
  studentCount: number;
  averageScore: number;
  averageTime: number;
  lowestScore: number;
  highestScore: number;
  passRate: number;
  passCount: number;
  questionTypeStats: { type: string; typeName: string; percentage: number }[];
}

interface PrintClassAnalysisTableProps {
  exam: Exam;
  classAnalysisData: ClassAnalysisPrintItem[];
  selectedSchool: string;
}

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
            {exam.config.kkm && (
              <th className="border border-slate-400 px-2 py-1.5 text-center w-24">
                Ketuntasan (KKM {exam.config.kkm})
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
                      colSpan={exam.config.kkm ? 8 : 7}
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
                    <td className="border border-slate-400 px-2 py-1.5 text-center">
                      {c.studentCount} Siswa
                    </td>
                    <td
                      className={`border border-slate-400 px-2 py-1.5 text-center font-bold ${
                        c.averageScore >= 75 ? "print-bg-green" : "print-bg-red"
                      }`}
                    >
                      {c.averageScore}
                    </td>
                    <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">
                      {formatDuration(c.averageTime)}
                    </td>
                    <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">
                      {c.lowestScore ?? 0} - {c.highestScore ?? 0}
                    </td>
                    {exam.config.kkm && (
                      <td className="border border-slate-400 px-2 py-1.5 text-center">
                        <span
                          className={`font-bold ${
                            c.passRate >= 75 ? "text-emerald-800" : "text-rose-800"
                          }`}
                        >
                          {c.passRate}%
                        </span>{" "}
                        <span className="text-[8pt] text-slate-600">
                          ({c.passCount} Tuntas)
                        </span>
                      </td>
                    )}
                    <td className="border border-slate-400 px-2 py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {c.questionTypeStats.map((qt, qIdx) => (
                          <span
                            key={qIdx}
                            className="inline-block px-1.5 py-0.5 border border-slate-300 rounded text-[8pt]"
                          >
                            {qt.type.substring(0, 3)}: <strong>{qt.percentage}%</strong>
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
    </div>
  );
};
