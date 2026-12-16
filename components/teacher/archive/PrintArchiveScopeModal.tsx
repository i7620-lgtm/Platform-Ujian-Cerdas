import React, { useMemo, useState } from "react";
import type { ArchiveTab, Exam, Result } from "../../../types";
import { PrinterIcon } from "../../Icons";
import { X } from "lucide-react";
import {
  ALL_ARCHIVE_PRINT_SECTIONS,
  countEnabledPrintSections,
  createDefaultArchivePrintConfig,
  extractArchiveClassOptions,
  extractArchiveSchoolOptions,
  getSectionsForArchiveTab,
  resolveArchivePrintTabMeta,
  resolveEffectivePrintSections,
  type ArchivePrintConfig,
  type ArchivePrintContentMode,
  type ArchivePrintDataScope,
  type ArchivePrintSections,
} from "./archivePrintUtils";

interface PrintArchiveScopeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmPrint: (config: ArchivePrintConfig) => void;
  exam: Exam;
  allResults: Result[];
  filteredResults: Result[];
  activeTab: ArchiveTab;
  selectedSchool: string;
  selectedClass: string;
  hasAiAnalysis: boolean;
  aiReportCount: number;
}

const SECTION_ITEMS: Array<{
  key: keyof ArchivePrintSections;
  orderLabel: string;
  title: string;
  description: string;
}> = [
  {
    key: "analysis",
    orderLabel: "1",
    title: "Analisis Soal & Statistik Ujian",
    description:
      "Ringkasan nilai, penguasaan materi/level/tipe soal, serta tingkat kesukaran butir soal.",
  },
  {
    key: "classAnalysis",
    orderLabel: "2",
    title: "Analisis Perbandingan Kelas",
    description: "Tabel performa, rerata waktu, min/maks, dan ketuntasan KKM per sekolah/kelas.",
  },
  {
    key: "aiAnalysis",
    orderLabel: "3",
    title: "Analisis Lanjutan AI",
    description:
      "Narasi diagnosis, grafik Histogram & Box Plot sebaran nilai, serta rencana tindak lanjut.",
  },
  {
    key: "students",
    orderLabel: "4",
    title: "Rekap Nilai & Hasil Siswa",
    description:
      "Daftar lengkap nilai seluruh peserta terurut rapi tanpa pemotongan halaman layar.",
  },
  {
    key: "detail",
    orderLabel: "5",
    title: "Lampiran: Detail Ujian & Bank Soal",
    description:
      "Konfigurasi ujian, naskah soal, stimulus, kunci jawaban, dan pembahasan (dicetak 1x di akhir).",
  },
];

export const PrintArchiveScopeModal: React.FC<PrintArchiveScopeModalProps> = ({
  isOpen,
  onClose,
  onConfirmPrint,
  exam,
  allResults,
  filteredResults,
  activeTab,
  selectedSchool,
  selectedClass,
  hasAiAnalysis,
  aiReportCount,
}) => {
  const [config, setConfig] = useState<ArchivePrintConfig>(() =>
    createDefaultArchivePrintConfig({
      activeTab,
      allResults,
      selectedSchool,
      selectedClass,
    }),
  );

  const schoolOptions = useMemo(
    () => extractArchiveSchoolOptions(allResults),
    [allResults],
  );
  const classOptions = useMemo(
    () => extractArchiveClassOptions(allResults),
    [allResults],
  );

  const activeTabMeta = useMemo(
    () => resolveArchivePrintTabMeta(activeTab),
    [activeTab],
  );

  const effectiveSections = useMemo(
    () => resolveEffectivePrintSections(config, activeTab),
    [config, activeTab],
  );
  const enabledSectionCount = countEnabledPrintSections(effectiveSections);

  const currentViewFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (selectedSchool !== "ALL") parts.push(selectedSchool);
    if (selectedClass !== "ALL") parts.push(`Kelas ${selectedClass}`);
    return parts.length > 0 ? parts.join(" · ") : "Semua Sekolah & Kelas";
  }, [selectedSchool, selectedClass]);

  const targetSummary = useMemo(() => {
    if (config.dataScope === "CURRENT_VIEW") {
      return {
        label: `Tampilan Saat Ini (${currentViewFilterLabel})`,
        studentCount: filteredResults.length,
        bundleCount: 1,
      };
    }
    if (config.dataScope === "ALL_OVERALL") {
      return {
        label: "Keseluruhan Secara Umum (Semua Sekolah & Kelas)",
        studentCount: allResults.length,
        bundleCount: 1,
      };
    }
    if (config.dataScope === "PER_SCHOOL") {
      if (config.schoolTarget === "ALL_SPLIT") {
        return {
          label: `Semua Sekolah Dipisah Halaman (${schoolOptions.length} sekolah)`,
          studentCount: allResults.length,
          bundleCount: Math.max(1, schoolOptions.length),
        };
      }
      const matched = schoolOptions.find((s) => s.schoolName === config.schoolTarget);
      return {
        label: `Sekolah: ${matched?.schoolName || config.schoolTarget}`,
        studentCount: matched?.studentCount ?? 0,
        bundleCount: 1,
      };
    }
    // PER_CLASS
    if (config.classTarget === "ALL_SPLIT") {
      return {
        label: `Semua Kelas Dipisah Halaman (${classOptions.length} kelas)`,
        studentCount: allResults.length,
        bundleCount: Math.max(1, classOptions.length),
      };
    }
    const matchedClass = classOptions.find((c) => c.key === config.classTarget);
    return {
      label: matchedClass ? matchedClass.label : "Kelas Terpilih",
      studentCount: matchedClass?.studentCount ?? 0,
      bundleCount: 1,
    };
  }, [
    config,
    currentViewFilterLabel,
    filteredResults.length,
    allResults.length,
    schoolOptions,
    classOptions,
  ]);

  if (!isOpen) return null;

  const handleDataScopeChange = (scope: ArchivePrintDataScope) => {
    setConfig((prev) => {
      let nextSchoolTarget = prev.schoolTarget;
      let nextClassTarget = prev.classTarget;
      if (scope === "PER_SCHOOL" && schoolOptions.length > 0) {
        if (
          nextSchoolTarget !== "ALL_SPLIT" &&
          !schoolOptions.some((s) => s.schoolName === nextSchoolTarget)
        ) {
          nextSchoolTarget =
            schoolOptions.length === 1 ? schoolOptions[0].schoolName : "ALL_SPLIT";
        }
      }
      if (scope === "PER_CLASS" && classOptions.length > 0) {
        if (
          nextClassTarget !== "ALL_SPLIT" &&
          !classOptions.some((c) => c.key === nextClassTarget)
        ) {
          nextClassTarget = classOptions.length === 1 ? classOptions[0].key : "ALL_SPLIT";
        }
      }
      return {
        ...prev,
        dataScope: scope,
        schoolTarget: nextSchoolTarget,
        classTarget: nextClassTarget,
      };
    });
  };

  const handleContentModeChange = (mode: ArchivePrintContentMode) => {
    setConfig((prev) => ({
      ...prev,
      contentMode: mode,
      sections:
        mode === "ACTIVE_TAB"
          ? getSectionsForArchiveTab(activeTab)
          : mode === "FULL_ARCHIVE"
            ? { ...ALL_ARCHIVE_PRINT_SECTIONS }
            : prev.sections,
    }));
  };

  const handleToggleSection = (key: keyof ArchivePrintSections) => {
    setConfig((prev) => {
      const base = resolveEffectivePrintSections(prev, activeTab);
      const nextSections: ArchivePrintSections = {
        ...base,
        [key]: !base[key],
      };
      const nextCount = countEnabledPrintSections(nextSections);
      return {
        ...prev,
        contentMode: nextCount === 5 ? "FULL_ARCHIVE" : "CUSTOM_SECTIONS",
        sections: nextSections,
      };
    });
  };

  const canPrint = enabledSectionCount > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-scope-modal-title"
      className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 print:hidden no-print animate-fade-in"
    >
      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3
              id="print-scope-modal-title"
              className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2"
            >
              <PrinterIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Pengaturan Cetak Arsip</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              {exam.config.subject} · {exam.code} ·{" "}
              <span className="tabular-nums font-semibold">
                {allResults.length} siswa total
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog pengaturan cetak"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-6 custom-scrollbar">
          {/* Step 1: Data Scope */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                1. Pilih Cakupan Data
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {schoolOptions.length} sekolah · {classOptions.length} kelas
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* CURRENT_VIEW */}
              <button
                type="button"
                onClick={() => handleDataScopeChange("CURRENT_VIEW")}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  config.dataScope === "CURRENT_VIEW"
                    ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-600/30"
                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Sesuai Tampilan Saat Ini
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                    {filteredResults.length} siswa
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                  {currentViewFilterLabel}
                </p>
              </button>

              {/* ALL_OVERALL */}
              <button
                type="button"
                onClick={() => handleDataScopeChange("ALL_OVERALL")}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  config.dataScope === "ALL_OVERALL"
                    ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-600/30"
                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Keseluruhan Secara Umum
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                    {allResults.length} siswa
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Gabungan seluruh sekolah &amp; kelas
                </p>
              </button>

              {/* PER_SCHOOL */}
              <button
                type="button"
                onClick={() => handleDataScopeChange("PER_SCHOOL")}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  config.dataScope === "PER_SCHOOL"
                    ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-600/30"
                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Per Sekolah
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                    {schoolOptions.length} sekolah
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Satu sekolah atau semua dipisah halaman
                </p>
              </button>

              {/* PER_CLASS */}
              <button
                type="button"
                onClick={() => handleDataScopeChange("PER_CLASS")}
                className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                  config.dataScope === "PER_CLASS"
                    ? "border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-600/30"
                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    Per Kelas yang Dipilih
                  </span>
                  <span className="text-xs font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400">
                    {classOptions.length} kelas
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Satu kelas atau semua dipisah halaman
                </p>
              </button>
            </div>

            {/* Sub-selector for PER_SCHOOL */}
            {config.dataScope === "PER_SCHOOL" && schoolOptions.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Target Sekolah yang Dicetak:
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  {schoolOptions.length > 1 && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                      <input
                        type="radio"
                        name="print-school-mode"
                        checked={config.schoolTarget === "ALL_SPLIT"}
                        onChange={() =>
                          setConfig((prev) => ({ ...prev, schoolTarget: "ALL_SPLIT" }))
                        }
                        className="accent-indigo-600"
                      />
                      <span>Semua Sekolah (Dipisah Halaman)</span>
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex-1">
                    <input
                      type="radio"
                      name="print-school-mode"
                      checked={config.schoolTarget !== "ALL_SPLIT"}
                      onChange={() =>
                        setConfig((prev) => ({
                          ...prev,
                          schoolTarget: schoolOptions[0]?.schoolName || "ALL_SPLIT",
                        }))
                      }
                      className="accent-indigo-600"
                    />
                    <span>Satu Sekolah:</span>
                    <select
                      aria-label="Pilih sekolah untuk dicetak"
                      value={
                        config.schoolTarget === "ALL_SPLIT"
                          ? schoolOptions[0]?.schoolName || ""
                          : config.schoolTarget
                      }
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, schoolTarget: e.target.value }))
                      }
                      className="flex-1 min-w-0 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-md px-2 py-1 text-slate-800 dark:text-slate-100"
                    >
                      {schoolOptions.map((s) => (
                        <option key={s.schoolName} value={s.schoolName}>
                          {s.schoolName} ({s.studentCount} siswa)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {/* Sub-selector for PER_CLASS */}
            {config.dataScope === "PER_CLASS" && classOptions.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Target Kelas yang Dicetak:
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  {classOptions.length > 1 && (
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                      <input
                        type="radio"
                        name="print-class-mode"
                        checked={config.classTarget === "ALL_SPLIT"}
                        onChange={() =>
                          setConfig((prev) => ({ ...prev, classTarget: "ALL_SPLIT" }))
                        }
                        className="accent-indigo-600"
                      />
                      <span>Semua Kelas (Dipisah Halaman)</span>
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex-1">
                    <input
                      type="radio"
                      name="print-class-mode"
                      checked={config.classTarget !== "ALL_SPLIT"}
                      onChange={() =>
                        setConfig((prev) => ({
                          ...prev,
                          classTarget: classOptions[0]?.key || "ALL_SPLIT",
                        }))
                      }
                      className="accent-indigo-600"
                    />
                    <span>Satu Kelas:</span>
                    <select
                      aria-label="Pilih kelas untuk dicetak"
                      value={
                        config.classTarget === "ALL_SPLIT"
                          ? classOptions[0]?.key || ""
                          : config.classTarget
                      }
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, classTarget: e.target.value }))
                      }
                      className="flex-1 min-w-0 text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-md px-2 py-1 text-slate-800 dark:text-slate-100"
                    >
                      {classOptions.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label} ({c.studentCount} siswa)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}
          </section>

          {/* Step 2: Content Mode & Comprehensive Order */}
          <section className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                2. Isi Laporan &amp; Urutan Cetak
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {enabledSectionCount} dari 5 bagian aktif
              </span>
            </div>

            {/* Mode Presets */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1 bg-slate-100 dark:bg-slate-900/70 rounded-xl">
              <button
                type="button"
                onClick={() => handleContentModeChange("ACTIVE_TAB")}
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap truncate ${
                  config.contentMode === "ACTIVE_TAB"
                    ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
                title={`Cetak hanya ${activeTabMeta.title}`}
              >
                Hanya Tab Aktif ({activeTabMeta.title.split("&")[0].trim()})
              </button>
              <button
                type="button"
                onClick={() => handleContentModeChange("FULL_ARCHIVE")}
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  config.contentMode === "FULL_ARCHIVE"
                    ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Seluruh Data (Semua 5 Bagian)
              </button>
              <button
                type="button"
                onClick={() => handleContentModeChange("CUSTOM_SECTIONS")}
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  config.contentMode === "CUSTOM_SECTIONS"
                    ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Pilih Bagian Sendiri
              </button>
            </div>

            {/* Interactive 5-Section List */}
            <div className="divide-y divide-slate-100 dark:divide-slate-700/70 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900/40">
              {SECTION_ITEMS.map((item) => {
                const checked = effectiveSections[item.key];
                const isAiRow = item.key === "aiAnalysis";
                return (
                  <label
                    key={item.key}
                    className={`flex items-start gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
                      checked
                        ? "bg-indigo-50/40 dark:bg-indigo-950/20"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleSection(item.key)}
                      className="mt-1 accent-indigo-600 w-4 h-4 shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                          {item.orderLabel}. {item.title}
                        </span>
                        {isAiRow && (
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {hasAiAnalysis ? `${aiReportCount} laporan AI` : "Belum ada AI"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-300 min-w-0">
            {canPrint ? (
              <p className="truncate">
                <span className="font-bold text-slate-900 dark:text-white">
                  {targetSummary.label}
                </span>{" "}
                ·{" "}
                <span className="tabular-nums font-semibold">
                  {enabledSectionCount} bagian
                </span>{" "}
                ·{" "}
                <span className="tabular-nums">
                  {targetSummary.studentCount} siswa
                </span>
                {targetSummary.bundleCount > 1 && (
                  <span className="tabular-nums">
                    {" "}
                    ({targetSummary.bundleCount} paket terpisah)
                  </span>
                )}
              </p>
            ) : (
              <p className="text-rose-600 dark:text-rose-400 font-semibold">
                Pilih minimal 1 bagian laporan untuk dicetak.
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={!canPrint}
              onClick={() =>
                onConfirmPrint({
                  ...config,
                  sections: effectiveSections,
                })
              }
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
                canPrint
                  ? "bg-indigo-600 hover:bg-indigo-700 shadow-sm cursor-pointer active:scale-95"
                  : "bg-slate-400 cursor-not-allowed opacity-70"
              }`}
            >
              <PrinterIcon className="w-4 h-4" />
              <span>Cetak Sekarang</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
