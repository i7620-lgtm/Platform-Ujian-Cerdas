import React from "react";
import type { Exam, Result } from "../../../../types";
import { formatDuration, getCalculatedStats } from "../archiveUtils";
import { isStudentSubmissionBlank } from "../archivePrintUtils";
import { parseValidKkmValue } from "../../examUtils";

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
  const scorableQuestions = React.useMemo(
    () => (exam.questions || []).filter((q) => q.questionType !== "INFO"),
    [exam.questions],
  );
  const totalScorable = scorableQuestions.length;

  const kkmVal = parseValidKkmValue(exam.config?.kkm);

  const activeCount = React.useMemo(
    () => results.filter((r) => !isStudentSubmissionBlank(r, exam.questions)).length,
    [results, exam.questions],
  );
  const unattemptedCount = results.length - activeCount;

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
    <div className="space-y-3">
      <h3 className="font-bold text-xs uppercase tracking-wider mb-2 border-l-4 border-slate-800 pl-2 break-after-avoid">
        Rekap Nilai &amp; Hasil Pengerjaan Siswa ({results.length} Siswa
        {unattemptedCount > 0 ? ` • ${activeCount} Mengerjakan, ${unattemptedCount} Tidak Mengerjakan` : ""})
      </h3>

      <table className="print-students-table w-full text-[8.5pt] border-collapse border border-slate-400">
        <thead className="bg-slate-100">
          <tr>
            <th className="border border-slate-400 px-1.5 py-1 text-center w-8 whitespace-nowrap">No</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Nama Siswa</th>
            <th className="border border-slate-400 px-2 py-1 text-left w-36">Sekolah / Kelas</th>
            <th className="border border-slate-400 px-1.5 py-1 text-center w-11 whitespace-nowrap">Nilai</th>
            <th className="border border-slate-400 px-1.5 py-1 text-center w-24 whitespace-nowrap">B / S / K</th>
            <th className="border border-slate-400 px-1.5 py-1 text-center w-16 whitespace-nowrap">Waktu</th>
            <th className="border border-slate-400 px-1.5 py-1 text-center w-16 whitespace-nowrap">Aktivitas</th>
          </tr>
        </thead>
        <tbody>
          {groupedSchools.map(({ school, rows }) => (
            <React.Fragment key={school}>
              {selectedSchool === "ALL" && groupedSchools.length > 1 && (
                <tr className="bg-slate-100 avoid-break">
                  <td
                    colSpan={7}
                    className="border border-slate-400 px-2 py-1 text-[8.5pt] font-bold uppercase text-slate-800"
                  >
                    Sekolah: {school} ({rows.length} Siswa)
                  </td>
                </tr>
              )}
              {rows.map(({ rowNo, result: r }, idx) => {
                const unattempted = isStudentSubmissionBlank(r, exam.questions);
                const stats =
                  studentStatsMap?.get(r.student.studentId) ||
                  getCalculatedStats(r, exam);
                const correct = Math.round(Number(stats.correct ?? 0)) || 0;
                const wrong = Math.max(0, Math.round(Number(stats.wrong ?? 0)) || 0);
                const empty = Math.max(0, Math.round(Number(stats.empty ?? 0)) || 0);
                const score = Math.round(Number(stats.score ?? 0)) || 0;

                const scoreClass = unattempted
                  ? "bg-slate-50 text-slate-600"
                  : kkmVal !== undefined
                    ? score >= kkmVal
                      ? "print-bg-green"
                      : "print-bg-red"
                    : "text-slate-900 bg-white";

                const logCount = r.activityLog?.length || 0;
                const rawClass = String(r.student.class || "-").trim();
                const classLabel =
                  rawClass === "-" || /^kelas\b/i.test(rawClass)
                    ? rawClass
                    : `Kelas ${rawClass}`;

                return (
                  <tr
                    key={`${r.student.studentId}-${idx}`}
                    className="avoid-break"
                  >
                    <td className="border border-slate-400 px-1.5 py-0.5 text-center font-mono tabular-nums whitespace-nowrap">
                      {rowNo}
                    </td>
                    <td className="border border-slate-400 px-2 py-0.5 font-semibold text-slate-900">
                      <div className="leading-tight">{r.student.fullName}</div>
                      {r.student.absentNumber && (
                        <div className="text-[7.5pt] font-normal text-slate-500 leading-tight tabular-nums">
                          No. Absen: {r.student.absentNumber}
                        </div>
                      )}
                    </td>
                    <td className="border border-slate-400 px-2 py-0.5 text-slate-700">
                      <div className="font-medium leading-tight">
                        {r.student.schoolName || "Tanpa Sekolah"}
                      </div>
                      <div className="text-[7.5pt] text-slate-500 leading-tight">
                        {classLabel}
                      </div>
                    </td>
                    <td
                      className={`border border-slate-400 px-1.5 py-0.5 text-center font-black tabular-nums whitespace-nowrap ${scoreClass}`}
                    >
                      {unattempted ? (
                        <span className="text-[7pt] font-bold text-slate-600 bg-slate-100 px-1 py-0.5 rounded border border-slate-300 inline-block leading-tight">
                          Tidak mengerjakan
                        </span>
                      ) : (
                        score
                      )}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-0.5 text-center font-mono tabular-nums whitespace-nowrap">
                      {unattempted ? `0 / 0 / ${totalScorable}` : `${correct} / ${wrong} / ${empty}`}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-0.5 text-center font-mono tabular-nums whitespace-nowrap">
                      {unattempted ? "-" : r.completionTime ? formatDuration(r.completionTime) : "-"}
                    </td>
                    <td className="border border-slate-400 px-1.5 py-0.5 text-center whitespace-nowrap">
                      {unattempted ? (
                        <span className="text-slate-400 text-[8pt]">-</span>
                      ) : logCount > 0 ? (
                        <span className="font-bold text-amber-800 tabular-nums">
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
