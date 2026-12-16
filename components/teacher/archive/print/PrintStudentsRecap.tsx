import React from "react";
import type { Exam, Result } from "../../../../types";
import { formatDuration, getCalculatedStats } from "../archiveUtils";

interface PrintStudentsRecapProps {
  exam: Exam;
  results: Result[];
  uniqueSchools: string[];
  selectedSchool: string;
  studentStatsMap?: Map<
    string,
    { correct: number; wrong: number; empty: number; score: number; duration: number }
  >;
}

export const PrintStudentsRecap: React.FC<PrintStudentsRecapProps> = ({
  exam,
  results,
  uniqueSchools,
  selectedSchool,
  studentStatsMap,
}) => {
  const groupedSchools = React.useMemo(() => {
    const presentSchools = new Set(
      results.map((r) => r.student.schoolName || "Tanpa Sekolah"),
    );
    const ordered = uniqueSchools.filter((s) => presentSchools.has(s));
    presentSchools.forEach((s) => {
      if (!ordered.includes(s)) ordered.push(s);
    });

    const groups: Array<{
      school: string;
      rows: Array<{ rowNo: number; result: Result }>;
    }> = [];
    let seq = 0;

    for (const school of ordered) {
      const schoolResults = results.filter(
        (r) => (r.student.schoolName || "Tanpa Sekolah") === school,
      );
      if (schoolResults.length === 0) continue;
      const rows: Array<{ rowNo: number; result: Result }> = [];
      for (const result of schoolResults) {
        seq += 1;
        rows.push({ rowNo: seq, result });
      }
      groups.push({ school, rows });
    }

    return groups;
  }, [results, uniqueSchools]);

  if (results.length === 0) {
    return (
      <div className="p-6 border border-slate-300 rounded-lg text-center text-xs text-slate-500">
        Tidak ada data siswa yang cocok dengan filter aktif.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h3 className="font-bold text-sm uppercase tracking-wider mb-3 border-l-4 border-slate-800 pl-2 break-after-avoid">
        Rekap Nilai &amp; Hasil Pengerjaan Siswa ({results.length} Siswa)
      </h3>

      <table className="w-full text-[9.5pt] border-collapse border border-slate-400">
        <thead className="bg-slate-100">
          <tr>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-9">No</th>
            <th className="border border-slate-400 px-2 py-1.5 text-left">Nama Siswa</th>
            <th className="border border-slate-400 px-2 py-1.5 text-left">Sekolah / Kelas</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-14">Nilai</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-20">B / S / K</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-16">Waktu</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center w-20">Aktivitas</th>
          </tr>
        </thead>
        <tbody>
          {groupedSchools.map(({ school, rows }) => (
            <React.Fragment key={school}>
              {selectedSchool === "ALL" && groupedSchools.length > 1 && (
                <tr className="bg-slate-100 avoid-break">
                  <td
                    colSpan={7}
                    className="border border-slate-400 px-2 py-1 text-[9pt] font-bold uppercase text-slate-800"
                  >
                    Sekolah: {school} ({rows.length} Siswa)
                  </td>
                </tr>
              )}
              {rows.map(({ rowNo, result: r }, idx) => {
                const stats =
                  studentStatsMap?.get(r.student.studentId) ||
                  getCalculatedStats(r, exam);
                const correct = Math.round(Number(stats.correct ?? 0)) || 0;
                const wrong = Math.max(0, Math.round(Number(stats.wrong ?? 0)) || 0);
                const empty = Math.max(0, Math.round(Number(stats.empty ?? 0)) || 0);
                const score = Math.round(Number(stats.score ?? 0)) || 0;
                const scoreClass =
                  score >= 75
                    ? "print-bg-green"
                    : score >= 50
                      ? "print-bg-orange"
                      : "print-bg-red";
                const logCount = r.activityLog?.length || 0;

                return (
                  <tr
                    key={`${r.student.studentId}-${idx}`}
                    className="avoid-break"
                  >
                    <td className="border border-slate-400 px-2 py-1 text-center font-mono">
                      {rowNo}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 font-semibold text-slate-900">
                      <div>{r.student.fullName}</div>
                      {r.student.absentNumber && (
                        <div className="text-[8pt] text-slate-500">
                          No. Absen: {r.student.absentNumber}
                        </div>
                      )}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 text-slate-700">
                      <div className="font-medium">
                        {r.student.schoolName || "Tanpa Sekolah"}
                      </div>
                      <div className="text-[8pt] text-slate-500">
                        Kelas {r.student.class || "-"}
                      </div>
                    </td>
                    <td
                      className={`border border-slate-400 px-2 py-1 text-center font-black ${scoreClass}`}
                    >
                      {score}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 text-center font-mono">
                      {correct} / {wrong} / {empty}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 text-center font-mono">
                      {r.completionTime ? formatDuration(r.completionTime) : "-"}
                    </td>
                    <td className="border border-slate-400 px-2 py-1 text-center">
                      {logCount > 0 ? (
                        <span className="font-bold text-amber-800">
                          {logCount} Log
                        </span>
                      ) : (
                        <span className="font-semibold text-emerald-800">
                          Aman
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
};
