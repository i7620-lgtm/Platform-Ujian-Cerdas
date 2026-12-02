import React from "react";
import type { Exam, TeacherProfile } from "../../../../types";
import { FormalPrintDocHeader } from "../../FormalPrintDocHeader";
import { buildAnswerSheetData } from "../../printDocumentUtils";

interface PrintAnswerSheetProps {
  exam: Exam;
  profile?: TeacherProfile | null;
  headerMode: "default" | "kop";
  academicYear: string | null;
  formattedDayDate: string;
  formattedTimeAllocation: string;
  isCompactPaper?: boolean;
}

export const PrintAnswerSheet: React.FC<PrintAnswerSheetProps> = ({
  exam,
  profile,
  headerMode,
  academicYear,
  formattedDayDate,
  formattedTimeAllocation,
  isCompactPaper = false,
}) => {
  const answerSheet = React.useMemo(
    () => buildAnswerSheetData(exam.questions || []),
    [exam.questions],
  );

  if (answerSheet.totalQuestions === 0) {
    return null;
  }

  const fallbackYear = new Date().getFullYear();
  const displayAcademicYear =
    academicYear || `${fallbackYear}/${fallbackYear + 1}`;

  return (
    <section
      className="page-break print-answer-sheet-section mt-10 sm:mt-12 print:mt-0 text-black min-w-0 max-w-full"
      data-testid="print-answer-sheet"
    >
      {/* Screen-only page break indicator so teachers clearly see the new A4 page in modal preview */}
      <div className="no-print flex items-center gap-3 mb-6 pt-6 border-t-2 border-dashed border-slate-300 text-slate-500">
        <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700 whitespace-nowrap">
          Halaman Baru (Lampiran Akhir) • Lembar Jawaban Siswa
        </span>
        <div className="flex-1 h-px bg-slate-200" />
      </div>

      {/* Header Lembar Jawaban */}
      {headerMode === "kop" ? (
        <div className="print-lj-header mb-3 print:mb-2 pb-0.5 min-w-0 max-w-full">
          <FormalPrintDocHeader
            profile={profile}
            examType={exam.config?.examType}
            academicYear={academicYear}
            documentTitle="LEMBAR JAWABAN"
            identityFields={[
              { label: "MATA PELAJARAN", value: exam.config?.subject || "-" },
              { label: "KELAS", value: exam.config?.classLevel || "-" },
              { label: "HARI, TANGGAL", value: formattedDayDate },
              { label: "WAKTU", value: formattedTimeAllocation },
            ]}
          />
        </div>
      ) : (
        <div className="print-lj-header mb-3 sm:mb-4 print:mb-3 border-b-2 border-black pb-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-black pb-2 mb-2">
            <div className="text-left min-w-0 flex-1">
              <h2 className="text-xs sm:text-sm print:text-sm font-extrabold uppercase tracking-wide text-black leading-tight break-words">
                {exam.authorSchool ||
                  profile?.school ||
                  "UJIAN SEKOLAH / ASESMEN AKADEMIK"}
              </h2>
              <p className="text-[10px] sm:text-[11px] print:text-[11px] font-semibold text-slate-700">
                TAHUN PELAJARAN {displayAcademicYear}
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className="inline-block px-2 sm:px-2.5 print:px-2.5 py-0.5 border border-black font-bold text-[10px] sm:text-[11px] print:text-[11px] uppercase tracking-wider whitespace-nowrap">
                LEMBAR JAWABAN
              </span>
            </div>
          </div>

          <h1 className="text-sm sm:text-base print:text-base font-black uppercase tracking-wider text-black text-center my-1 break-words">
            {exam.config?.examType || "PENILAIAN AKHIR SEMESTER"} -{" "}
            {exam.config?.subject || ""}
          </h1>

          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-4 sm:gap-x-6 print:gap-x-6 gap-y-1 text-left text-[10.5px] sm:text-xs print:text-xs font-medium border-t border-slate-300 pt-2 mt-1.5">
            <div className="min-w-0 break-words">
              <span className="font-bold">Mata Pelajaran:</span>{" "}
              {exam.config?.subject || "-"}
            </div>
            <div className="min-w-0 break-words">
              <span className="font-bold">Alokasi Waktu:</span>{" "}
              {formattedTimeAllocation || "Sesuai Jadwal"}
            </div>
            <div className="min-w-0 break-words">
              <span className="font-bold">Kelas / Jenjang:</span>{" "}
              {exam.config?.classLevel || "-"}
            </div>
            <div className="min-w-0 break-words">
              <span className="font-bold">Hari, Tanggal:</span>{" "}
              {formattedDayDate || "-"}
            </div>
          </div>
        </div>
      )}

      {/* Kotak Identitas Peserta & Nilai */}
      <div
        className={`print-lj-student-box border border-black flex items-stretch text-[11px] sm:text-xs print:text-[11px] ${
          isCompactPaper ? "mb-2.5 print:mb-2" : "mb-4 print:mb-3"
        }`}
      >
        <div
          className={`print-lj-student-inner flex-1 min-w-0 ${
            isCompactPaper ? "p-2 space-y-1" : "p-2.5 sm:p-3 space-y-2"
          }`}
        >
          <div className="flex items-end gap-2">
            <span className="font-bold w-[115px] sm:w-[130px] print:w-[125px] shrink-0">
              Nama Lengkap
            </span>
            <span className="font-bold shrink-0">:</span>
            <div className="flex-1 border-b border-dotted border-black min-h-[16px]" />
          </div>
          <div className="flex items-end gap-2">
            <span className="font-bold w-[115px] sm:w-[130px] print:w-[125px] shrink-0">
              Kelas / Ruang
            </span>
            <span className="font-bold shrink-0">:</span>
            <div className="flex-1 border-b border-dotted border-black min-h-[16px]" />
          </div>
          <div className="flex items-end gap-2">
            <span className="font-bold w-[115px] sm:w-[130px] print:w-[125px] shrink-0">
              No. Peserta / Absen
            </span>
            <span className="font-bold shrink-0">:</span>
            <div className="flex-1 border-b border-dotted border-black min-h-[16px]" />
          </div>
        </div>
        <div className="w-20 sm:w-24 print:w-24 border-l border-black flex flex-col shrink-0">
          <div className="bg-slate-100 border-b border-black py-1 text-center font-extrabold text-[10px] uppercase tracking-wider">
            NILAI
          </div>
          <div className="flex-1 min-h-[48px]" />
        </div>
      </div>

      {/* Seksi Jawaban Berdasarkan Tipe Soal (Penomoran Selaras 1..N dengan Naskah Soal) */}
      <div className={isCompactPaper ? "space-y-2.5 print:space-y-2" : "space-y-5 print:space-y-3.5"}>
        {answerSheet.sections.map((section) => {
          const maxOptions = section.items.reduce(
            (max, it) => Math.max(max, it.optionLetters.length),
            0,
          );

          return (
            <div key={section.type} className="print-lj-section min-w-0 max-w-full">
              <div
                className={`border-b border-black/40 break-after-avoid ${
                  isCompactPaper ? "mb-1 print:mb-0.5 pb-0.5" : "mb-2 print:mb-1.5 pb-1"
                }`}
              >
                <h3 className="text-xs sm:text-[13px] print:text-[11.5px] font-extrabold uppercase tracking-wide text-black">
                  {section.romanNumeral}. {section.title}
                </h3>
                <p className="text-[10.5px] sm:text-[11px] print:text-[10px] italic text-slate-700 print:text-black">
                  {section.instruction}
                </p>
              </div>

              {/* 1. Pilihan Ganda */}
              {section.type === "MULTIPLE_CHOICE" && (
                <div
                  className={`grid ${
                    isCompactPaper
                      ? `gap-x-3 gap-y-1 print:gap-y-0.5 ${
                          maxOptions <= 4
                            ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 print:grid-cols-4"
                            : "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3"
                        }`
                      : `gap-x-5 gap-y-2 print:gap-y-1.5 ${
                          maxOptions <= 5
                            ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3"
                            : "grid-cols-1 sm:grid-cols-2 print:grid-cols-2"
                        }`
                  }`}
                >
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="break-inside-avoid flex items-center gap-2 py-0.5 text-xs print:text-[11px]"
                    >
                      <span className="font-bold w-6 text-right shrink-0 tabular-nums">
                        {item.questionNumber}.
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {item.optionLetters.map((letter) => (
                          <span
                            key={letter}
                            className="print-lj-bubble w-[20px] h-[20px] print:w-[18px] print:h-[18px] rounded-full border border-black inline-flex items-center justify-center text-[10px] font-bold leading-none select-none"
                          >
                            {letter}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 2. Pilihan Ganda Kompleks */}
              {section.type === "COMPLEX_MULTIPLE_CHOICE" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-2 print:gap-y-1.5">
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="break-inside-avoid flex items-center gap-2 py-0.5 text-xs print:text-[11px]"
                    >
                      <span className="font-bold w-6 text-right shrink-0 tabular-nums">
                        {item.questionNumber}.
                      </span>
                      <div className="flex items-center gap-2 flex-wrap">
                        {item.optionLetters.map((letter) => (
                          <span
                            key={letter}
                            className="print-lj-bubble w-[20px] h-[20px] print:w-[18px] print:h-[18px] rounded-[2px] border border-black inline-flex items-center justify-center text-[10px] font-bold leading-none select-none"
                          >
                            {letter}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 3. Benar / Salah (Kategori) */}
              {section.type === "TRUE_FALSE" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 print:gap-2.5">
                  {section.items.map((item) => {
                    const rowCount = Math.max(1, item.trueFalseRowCount);
                    return (
                      <div
                        key={item.id}
                        className="break-inside-avoid min-w-0 max-w-full"
                      >
                        <p className="text-[11px] font-bold mb-1 tabular-nums">
                          Soal No. {item.questionNumber}
                        </p>
                        <table className="print-lj-table w-full border-collapse border border-black text-[10.5px] print:text-[10px]">
                          <thead>
                            <tr>
                              <th className="w-10 text-center font-bold">No</th>
                              <th className="text-center font-bold">
                                {item.categoryLabels[0]}
                              </th>
                              <th className="text-center font-bold">
                                {item.categoryLabels[1]}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {Array.from({ length: rowCount }, (_, rIdx) => (
                              <tr key={rIdx}>
                                <td className="text-center font-semibold tabular-nums">
                                  {rIdx + 1}
                                </td>
                                <td className="text-center">
                                  <span className="inline-block w-3.5 h-3.5 rounded-full border border-black align-middle" />
                                </td>
                                <td className="text-center">
                                  <span className="inline-block w-3.5 h-3.5 rounded-full border border-black align-middle" />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 4. Menjodohkan */}
              {section.type === "MATCHING" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 print:gap-2.5">
                  {section.items.map((item) => {
                    const pairCount = Math.max(1, item.matchingPairCount);
                    const lastLetter = String.fromCharCode(
                      64 + Math.min(26, pairCount),
                    );
                    return (
                      <div
                        key={item.id}
                        className="print-lj-card break-inside-avoid border border-black rounded-[2px] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5 pb-1 border-b border-black/30">
                          <span className="text-[11px] font-bold tabular-nums">
                            Soal No. {item.questionNumber}
                          </span>
                          <span className="text-[10px] text-slate-700 print:text-black">
                            Isi huruf A–{lastLetter}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {Array.from({ length: pairCount }, (_, pIdx) => (
                            <div
                              key={pIdx}
                              className="inline-flex items-center gap-1 text-[11px]"
                            >
                              <span className="font-semibold tabular-nums">
                                ({pIdx + 1})
                              </span>
                              <span className="inline-block w-7 h-5 border border-black rounded-[2px]" />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 5. Isian Singkat */}
              {section.type === "FILL_IN_THE_BLANK" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-3 print:gap-y-2.5">
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="break-inside-avoid flex items-end gap-2 text-xs print:text-[11px]"
                    >
                      <span className="font-bold w-6 text-right shrink-0 tabular-nums">
                        {item.questionNumber}.
                      </span>
                      <div className="flex-1 border-b border-dotted border-black min-h-[20px]" />
                    </div>
                  ))}
                </div>
              )}

              {/* 6. Uraian / Essay */}
              {section.type === "ESSAY" && (
                <div className={isCompactPaper ? "space-y-2 print:space-y-1.5" : "space-y-3 print:space-y-2.5"}>
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="print-lj-essay-card break-inside-avoid border border-black rounded-[2px] px-3 py-2.5"
                    >
                      <p className="text-xs print:text-[11px] font-bold mb-1 tabular-nums">
                        No. {item.questionNumber}.
                      </p>
                      <div className={isCompactPaper ? "space-y-2.5 pt-0.5" : "space-y-4 print:space-y-3.5 pt-1"}>
                        <div className="border-b border-dashed border-slate-500 print:border-black/70 h-3" />
                        <div className="border-b border-dashed border-slate-500 print:border-black/70 h-3" />
                        <div className="border-b border-dashed border-slate-500 print:border-black/70 h-3" />
                        {!isCompactPaper && (
                          <div className="border-b border-dashed border-slate-500 print:border-black/70 h-3" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 7. Kuesioner / Angket */}
              {section.type === "QUESTIONNAIRE" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-2.5">
                  {section.items.map((item) => (
                    <div
                      key={item.id}
                      className="break-inside-avoid flex items-center gap-2 text-xs print:text-[11px]"
                    >
                      <span className="font-bold w-6 text-right shrink-0 tabular-nums">
                        {item.questionNumber}.
                      </span>
                      {item.optionLetters.length > 0 ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {item.optionLetters.map((letter) => (
                            <span
                              key={letter}
                              className="print-lj-bubble w-[20px] h-[20px] print:w-[18px] print:h-[18px] rounded-full border border-black inline-flex items-center justify-center text-[10px] font-bold leading-none select-none"
                            >
                              {letter}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="flex-1 border-b border-dotted border-black min-h-[20px]" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
