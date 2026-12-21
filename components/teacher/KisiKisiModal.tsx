import React from "react";
import { createPortal } from "react-dom";
import { PrinterIcon, XMarkIcon } from "../Icons";
import { Question, TeacherProfile, NipType } from "../../types";
import { renderMathInHtml } from "../../utils/mathRenderer";
import { sanitizeHtml } from "./examUtils";
import { FormalPrintDocHeader } from "./FormalPrintDocHeader";
import { isInfoQuestionType } from "../../utils/questionValidation";

const formatType = (type: string) => {
  switch (type) {
    case "MULTIPLE_CHOICE":
      return "Pilihan Ganda";
    case "COMPLEX_MULTIPLE_CHOICE":
      return "PG Kompleks";
    case "TRUE_FALSE":
      return "Benar/Salah";
    case "MATCHING":
      return "Menjodohkan";
    case "ESSAY":
      return "Uraian";
    case "FILL_IN_THE_BLANK":
      return "Isian Singkat";
    case "INFO":
      return "Informasi";
    default:
      return type;
  }
};

export const KisiKisiModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  questions: Question[];
  isLoading?: boolean;
  subject: string;
  examType?: string;
  classLevel?: string;
  schoolName?: string;
  teacherName?: string;
  teacherProfile?: TeacherProfile;
  teacherNip?: string;
  nipType?: NipType;
  headmasterName?: string;
  headmasterNip?: string;
  headmasterNipType?: NipType;
  regency?: string;
}> = React.memo(({
  isOpen,
  onClose,
  questions,
  isLoading = false,
  subject,
  examType,
  classLevel,
  schoolName,
  teacherName,
  teacherProfile,
  teacherNip,
  nipType,
  headmasterName,
  headmasterNip,
  headmasterNipType,
  regency,
}) => {
  const [headerMode, setHeaderMode] = React.useState<"default" | "kop">("default");
  const [isPrintMounted, setIsPrintMounted] = React.useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setHeaderMode("default");
      setIsPrintMounted(false);
    }
  }, [isOpen]);

  React.useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const handleBeforePrint = () => setIsPrintMounted(true);
    const handleAfterPrint = () => setIsPrintMounted(false);
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, [isOpen]);

  const kisiRows = React.useMemo(() => {
    if (!isOpen) return [];
    return questions
      .filter((q) => !isInfoQuestionType(q))
      .map((q, i) => ({
        id: q.id,
        index: i + 1,
        typeLabel: formatType(q.questionType),
        level: q.level || "-",
        category: q.category || "-",
        renderedKisiHtml: q.kisiKisi
          ? renderMathInHtml(sanitizeHtml(q.kisiKisi, { forPrint: true }))
          : "",
      }));
  }, [isOpen, questions]);

  const handlePrintClick = React.useCallback(() => {
    setIsPrintMounted(true);
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          window.print();
        });
      });
    }
  }, []);

  if (!isOpen) return null;

  return createPortal(
    <div
      data-math-ignore="true"
      className="kisi-kisi-modal-root fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/65"
    >
      {/* Screen UI - Hidden on Print */}
      <div className="screen-only-ui bg-white dark:bg-slate-900 w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col max-h-[90vh]">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-800/50">
          <div>
            <h3 className="font-bold text-lg text-slate-800 dark:text-white">
              Kisi-Kisi Materi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {subject}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain custom-scrollbar bg-white dark:bg-slate-900">
          {isLoading && kisiRows.length === 0 ? (
            <div className="w-full py-10 px-4 text-center">
              <div className="inline-flex items-center justify-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span className="w-4 h-4 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin shrink-0" />
                <span>Memuat kisi-kisi materi...</span>
              </div>
            </div>
          ) : kisiRows.length === 0 ? (
            <div className="w-full py-10 px-4 text-center">
              <p className="text-sm text-slate-400 italic">
                Belum ada soal yang dibuat.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile stacked card view (< sm) so all columns including Indikator Soal are readable without horizontal clipping */}
              <div className="sm:hidden space-y-2.5">
                {kisiRows.map((row) => (
                  <div
                    key={row.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1.5 rounded bg-slate-200/80 dark:bg-slate-700 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200">
                          #{row.index}
                        </span>
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          {row.typeLabel}
                        </span>
                      </div>
                      {row.level && row.level !== "-" && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800/60 text-[10px] font-bold text-indigo-600 dark:text-indigo-300 uppercase">
                          {row.level}
                        </span>
                      )}
                    </div>
                    {row.category && row.category !== "-" && (
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Materi: <span className="text-slate-700 dark:text-slate-200">{row.category}</span>
                      </p>
                    )}
                    <div className="pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                      {row.renderedKisiHtml ? (
                        <div
                          className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed break-words [&_p]:my-0.5 [&_p]:leading-relaxed"
                          dangerouslySetInnerHTML={{
                            __html: row.renderedKisiHtml,
                          }}
                        />
                      ) : (
                        <span className="text-xs text-slate-400 italic">
                          Tidak ada indikator
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tablet & Desktop table view (>= sm) */}
              <div className="hidden sm:block overflow-x-auto custom-scrollbar">
                <table className="w-full text-sm text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
                      <th className="p-3 font-bold text-slate-600 dark:text-slate-300 w-12 text-center">
                        No
                      </th>
                      <th className="p-3 font-bold text-slate-600 dark:text-slate-300 w-32">
                        Tipe Soal
                      </th>
                      <th className="p-3 font-bold text-slate-600 dark:text-slate-300 w-24">
                        Level
                      </th>
                      <th className="p-3 font-bold text-slate-600 dark:text-slate-300 w-32">
                        Materi
                      </th>
                      <th className="p-3 font-bold text-slate-600 dark:text-slate-300">
                        Indikator Soal (Kisi-Kisi)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {kisiRows.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <td className="p-3 text-center text-slate-500 dark:text-slate-400 font-mono">
                          {row.index}
                        </td>
                        <td className="p-3 text-slate-700 dark:text-slate-300 font-medium">
                          {row.typeLabel}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-400">
                          {row.level}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-400">
                          {row.category}
                        </td>
                        <td className="p-3 text-slate-800 dark:text-slate-200 leading-relaxed">
                          {row.renderedKisiHtml ? (
                            <div
                              className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed break-words [&_p]:my-0.5 [&_p]:leading-relaxed"
                              dangerouslySetInnerHTML={{
                                __html: row.renderedKisiHtml,
                              }}
                            />
                          ) : (
                            <span className="text-slate-400 italic">
                              Tidak ada indikator
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap justify-between items-center gap-2">
          {/* Tombol Pengalihan Tampilan Kop: Default vs Kop Sekolah */}
          <div className="flex items-center bg-white dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setHeaderMode("default")}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                headerMode === "default"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
              title="Tampilkan Kop Standar Bawaan"
            >
              Default
            </button>
            <button
              type="button"
              onClick={() => setHeaderMode("kop")}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                headerMode === "kop"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
              title="Tampilkan Kop Resmi Sekolah (Dwibahasa Aksara Bali / Latin)"
            >
              Kop Sekolah
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrintClick}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
            >
              <PrinterIcon className="w-4 h-4" /> Cetak (PDF)
            </button>
            <button
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>

      {/* Print Document - Mounted lazily ONLY when printing */}
      {isPrintMounted && (
      <div className="print-only-document hidden">
        {headerMode === "kop" ? (
          <div className="mb-4">
            <FormalPrintDocHeader
              profile={teacherProfile}
              overrideData={{
                school: schoolName || teacherProfile?.school,
                regency: regency || teacherProfile?.regency,
              }}
              examType={examType}
              documentTitle="KISI-KISI PENULISAN SOAL"
              identityFields={[
                { label: "MATA PELAJARAN", value: subject || "-" },
                { label: "KELAS / JENJANG", value: classLevel || "-" },
                { label: "HARI, TANGGAL", value: "" },
                { label: "WAKTU", value: "" },
                { label: "JUMLAH SOAL", value: `${kisiRows.length} Butir Soal` },
                {
                  label: "PENYUSUN",
                  value: teacherName || teacherProfile?.fullName || "-",
                },
              ]}
            />
          </div>
        ) : (
          <div className="text-center mb-6 border-b-2 border-black pb-4">
            <h2 className="text-xl font-bold uppercase tracking-wide mb-1">
              {schoolName || teacherProfile?.school || "Sekolah"}
            </h2>
            <p className="text-sm mb-4">
              {teacherName || teacherProfile?.fullName ? `Guru Pengampu: ${teacherName || teacherProfile?.fullName}` : ""}
            </p>
            <h1 className="text-2xl font-bold uppercase underline">
              KISI-KISI SOAL
            </h1>
            <p className="text-lg font-bold mt-2">{subject}</p>
          </div>
        )}

        <table className="w-full border-collapse border border-black text-sm">
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black p-2 w-12 text-center">No</th>
              <th className="border border-black p-2 w-1/4">
                Kompetensi / Materi
              </th>
              <th className="border border-black p-2">Indikator Soal</th>
              <th className="border border-black p-2 w-24 text-center">
                Level
              </th>
              <th className="border border-black p-2 w-32 text-center">
                Bentuk Soal
              </th>
            </tr>
          </thead>
          <tbody>
            {kisiRows.map((row) => (
              <tr key={row.id}>
                <td className="border border-black p-2 text-center">
                  {row.index}
                </td>
                <td className="border border-black p-2">
                  {row.category}
                </td>
                <td className="border border-black p-2">
                  {row.renderedKisiHtml ? (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: row.renderedKisiHtml,
                      }}
                    />
                  ) : (
                    "-"
                  )}
                </td>
                <td className="border border-black p-2 text-center">
                  {row.level}
                </td>
                <td className="border border-black p-2 text-center">
                  {row.typeLabel}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-8 flex justify-between items-start text-xs text-black">
          <div className="text-center w-64 max-w-[45%]">
            <p className="mb-1">Mengetahui,</p>
            <p className="mb-14 font-semibold">Kepala Sekolah</p>
            <p className="font-bold underline text-xs sm:text-sm text-black truncate mb-1">
              {headmasterName || teacherProfile?.headmasterName || "...................................................."}
            </p>
            <p className="text-[11px] text-black truncate">
              {headmasterNipType || teacherProfile?.headmasterNipType || "NIP"}. {headmasterNip || teacherProfile?.headmasterNip || "....................................."}
            </p>
          </div>

          <div className="text-center w-64 max-w-[45%]">
            <p className="mb-1 text-[11px] text-black truncate select-none">
              {(regency || teacherProfile?.regency) ? `${regency || teacherProfile?.regency}, ` : "........................, "}
              {new Date().toLocaleDateString("id-ID", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </p>
            <p className="mb-14 font-semibold">Guru Pengampu / Penyusun</p>
            <p className="font-bold underline text-xs sm:text-sm text-black truncate mb-1">
              {teacherName || teacherProfile?.fullName || "Guru Mata Pelajaran"}
            </p>
            <p className="text-[11px] text-black truncate">
              {nipType || teacherProfile?.nipType || "NIP"}. {teacherNip || teacherProfile?.nip || "....................................."}
            </p>
          </div>
        </div>
      </div>
      )}

      <style>{`
                @media print {
                    @page { 
                        size: portrait; 
                        margin: 1.5cm; 
                    }
                    
                    /* Reset everything */
                    html, body { 
                        height: auto !important; 
                        min-height: 100% !important;
                        overflow: visible !important; 
                        background: white !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        width: 100% !important;
                    }

                    /* Hide all screen UI */
                    body * { 
                        visibility: hidden; 
                    }
                    
                    /* Hide specific containers that might interfere */
                    .screen-only-ui, 
                    .invitation-modal-root,
                    .print-container, 
                    #invitation-card { 
                        display: none !important; 
                    }

                    /* Target the KisiKisiModal wrapper */
                    .kisi-kisi-modal-root {
                        visibility: visible !important;
                        position: absolute !important;
                        top: 0 !important;
                        left: 0 !important;
                        width: 100% !important;
                        height: auto !important;
                        min-height: 100% !important;
                        overflow: visible !important;
                        background: white !important;
                        z-index: 9999 !important;
                        display: block !important;
                        margin: 0 !important;
                        padding: 0 !important;
                        
                        /* Critical resets for multi-page */
                        bottom: auto !important;
                        right: auto !important;
                        transform: none !important;
                        animation: none !important;
                        opacity: 1 !important;
                    }

                    /* Show only the print document */
                    .print-only-document, 
                    .print-only-document * { 
                        visibility: visible !important; 
                    }

                    .print-only-document {
                        display: block !important;
                        position: relative !important;
                        width: 100%;
                        background: white;
                        color: black;
                        font-family: "Times New Roman", Times, serif;
                        padding: 0;
                        margin: 0;
                    }

                    /* Ensure tables break correctly with full cell borders */
                    .print-only-document .table-responsive-wrapper {
                        border: none !important;
                        border-radius: 0 !important;
                        box-shadow: none !important;
                        overflow: visible !important;
                        margin: 4pt 0 !important;
                        padding: 0 !important;
                    }
                    table { page-break-inside: auto; width: 100%; border-collapse: collapse; border: 1px solid #000000 !important; }
                    th, td { border: 1px solid #000000 !important; }
                    tr { page-break-inside: avoid; page-break-after: auto; }
                    thead { display: table-header-group; }
                    tfoot { display: table-footer-group; }
                    
                    /* Typography for print */
                    h1, h2, h3, p, td, th {
                        color: black !important;
                    }

                    /* Uniform School Letterhead Print Styling (Calibrated to match Screen Preview) */
                    .school-letterhead-root {
                        width: 100% !important;
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
                        margin-bottom: 0 !important;
                    }
                    .school-letterhead-root .school-letterhead-logo-container {
                        width: 46pt !important;
                        height: 46pt !important;
                        max-width: 46pt !important;
                        max-height: 46pt !important;
                        flex-shrink: 0 !important;
                        display: flex !important;
                        align-items: center !important;
                        justify-content: center !important;
                    }
                    .school-letterhead-root img.school-letterhead-logo,
                    .school-letterhead-root .school-letterhead-logo {
                        max-width: 45pt !important;
                        max-height: 45pt !important;
                        width: auto !important;
                        height: auto !important;
                        object-fit: contain !important;
                        margin: 0 auto !important;
                    }
                    .school-letterhead-root .kop-aksara-pemda,
                    .school-letterhead-root .kop-aksara-dinas {
                        font-size: 8pt !important;
                        line-height: 1.25 !important;
                    }
                    .school-letterhead-root .kop-text-pemda {
                        font-size: 8.5pt !important;
                        font-weight: 800 !important;
                        line-height: 1.25 !important;
                        margin-bottom: 0.5pt !important;
                    }
                    .school-letterhead-root .kop-text-dinas {
                        font-size: 9pt !important;
                        font-weight: 800 !important;
                        line-height: 1.25 !important;
                        margin-bottom: 0.5pt !important;
                    }
                    .school-letterhead-root .kop-aksara-sekolah {
                        font-size: 9.25pt !important;
                        line-height: 1.25 !important;
                    }
                    .school-letterhead-root .kop-text-sekolah {
                        font-size: 10.5pt !important;
                        font-weight: 900 !important;
                        letter-spacing: 0.4px !important;
                        line-height: 1.25 !important;
                        margin-bottom: 1.5pt !important;
                    }
                    .school-letterhead-root .kop-aksara-alamat {
                        font-size: 7.5pt !important;
                        line-height: 1.2 !important;
                    }
                    .school-letterhead-root .kop-text-alamat {
                        font-size: 7.5pt !important;
                        line-height: 1.25 !important;
                        color: #000000 !important;
                    }
                    .school-letterhead-root .kop-text-kontak {
                        font-size: 7pt !important;
                        line-height: 1.2 !important;
                        color: #1e293b !important;
                    }
                    .school-letterhead-root .letterhead-divider-double {
                        border-top: 2pt solid #000000 !important;
                        border-bottom: 0.75pt solid #000000 !important;
                        height: 2.5pt !important;
                        background: transparent !important;
                        box-sizing: content-box !important;
                        margin: 3pt 0 5pt 0 !important;
                        padding: 0 !important;
                    }

                    /* Formal Title & Identity Block in Print */
                    .formal-title-container {
                        margin: 2pt 0 4pt 0 !important;
                    }
                    .formal-title-eval {
                        font-size: 9.75pt !important;
                        font-weight: 800 !important;
                        line-height: 1.3 !important;
                    }
                    .formal-title-year {
                        font-size: 8.5pt !important;
                        font-weight: 700 !important;
                        line-height: 1.3 !important;
                    }
                    .formal-title-doc {
                        font-size: 10.25pt !important;
                        font-weight: 900 !important;
                        line-height: 1.3 !important;
                    }
                    .formal-id-block {
                        font-size: 8.5pt !important;
                        line-height: 1.35 !important;
                        max-width: 440px !important;
                        margin: 3pt auto 6pt auto !important;
                    }
                    .formal-id-row {
                        margin-bottom: 1pt !important;
                    }
                }
            `}</style>
    </div>,
    document.body,
  );
});

