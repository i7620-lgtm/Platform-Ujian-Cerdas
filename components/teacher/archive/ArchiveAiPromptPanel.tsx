import React, { useState, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  Sparkles,
  ClipboardPaste,
  AlertCircle,
  X,
  Layers,
  CheckSquare,
  FileDown,
  Check,
  CheckCircle2,
  ExternalLink,
  Copy,
  PlusCircle,
  Trash2,
} from "lucide-react";
import type { Exam, Result } from "../../../types";
import {
  AI_ANALYSIS_BATCH_SIZE,
  buildBatchContinuationPrompt,
  chunkAnalysisTargets,
  getUniqueTargetStudentCount,
  type AnalysisTargetOption,
} from "./archivePromptBuilder";
import { parseAiBatchResponse } from "./archiveAiResponseParser";

interface ArchiveAiPromptPanelProps {
  isOpen: boolean;
  onClose: () => void;
  exam: Exam;
  results: Result[];
  targets: AnalysisTargetOption[];
  onSaveAnalysisBatch: (analysesMap: Record<string, string>, primaryTargetKey: string) => void;
}

const AI_LAUNCHERS = [
  {
    name: "Gemini",
    url: "https://gemini.google.com",
    bg: "bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600",
  },
  {
    name: "ChatGPT",
    url: "https://chatgpt.com",
    bg: "bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600",
  },
  {
    name: "Claude",
    url: "https://claude.ai",
    bg: "bg-amber-600 hover:bg-amber-700 dark:bg-amber-700 dark:hover:bg-amber-600",
  },
  {
    name: "DeepSeek",
    url: "https://chat.deepseek.com",
    bg: "bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-700 dark:hover:bg-indigo-600",
  },
];

export const ArchiveAiPromptPanel: React.FC<ArchiveAiPromptPanelProps> = ({
  isOpen,
  onClose,
  exam,
  results,
  targets,
  onSaveAnalysisBatch,
}) => {
  const [selectedPromptMode, setSelectedPromptMode] = useState<string>("ALL_TARGETS");
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [downloadedFilename, setDownloadedFilename] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [stagedAnalyses, setStagedAnalyses] = useState<Record<string, string>>({});
  const [manualTargetKey, setManualTargetKey] = useState<string>(() => targets[0]?.key || "OVERALL");
  const [errorMsg, setErrorMsg] = useState("");
  const [launchNotice, setLaunchNotice] = useState<string | null>(null);
  const [copiedContinuationMsg, setCopiedContinuationMsg] = useState<string | null>(null);

  const effectivePromptMode =
    selectedPromptMode === "ALL_TARGETS" || targets.some((t) => t.key === selectedPromptMode)
      ? selectedPromptMode
      : "ALL_TARGETS";

  const effectiveManualTargetKey = targets.some((t) => t.key === manualTargetKey)
    ? manualTargetKey
    : targets[0]?.key || "OVERALL";

  // Determine which targets to include in the prompt
  const promptTargetsToInclude = useMemo(() => {
    if (effectivePromptMode === "ALL_TARGETS") {
      return targets;
    }
    const single = targets.find((t) => t.key === effectivePromptMode);
    return single ? [single] : targets;
  }, [targets, effectivePromptMode]);

  const targetBatches = useMemo(
    () => chunkAnalysisTargets(promptTargetsToInclude, AI_ANALYSIS_BATCH_SIZE),
    [promptTargetsToInclude],
  );
  const isMultiTurnBatch = targetBatches.length > 1;

  // Total unique student count across selected targets (deduplicated)
  const totalStudentsSelected = useMemo(() => {
    return getUniqueTargetStudentCount(exam, results, promptTargetsToInclude);
  }, [exam, results, promptTargetsToInclude]);

  // Handle Download PDF Prompt (full scope or custom subset)
  const handleDownloadPdfPrompt = async (
    customTargets?: AnalysisTargetOption[],
  ): Promise<boolean> => {
    const scope = customTargets && customTargets.length > 0 ? customTargets : promptTargetsToInclude;
    if (!exam || !results || scope.length === 0) return false;
    setIsGeneratingPdf(true);
    setErrorMsg("");
    try {
      const { generateArchivePromptPdf } = await import("./archivePdfGenerator");
      const fileName = await generateArchivePromptPdf(exam, results, scope);
      setDownloadedFilename(fileName);
      setDownloadSuccess(true);
      setTimeout(() => setDownloadSuccess(false), 5000);
      return true;
    } catch (err) {
      console.error("Gagal mengunduh berkas PDF prompt:", err);
      setErrorMsg("Gagal membuat berkas PDF. Silakan coba kembali.");
      return false;
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Handle Launch AI Web (Triggers PDF Download & Opens Tab)
  const handleLaunchAi = async (aiName: string, url: string) => {
    setLaunchNotice(`Mengunduh PDF & Membuka ${aiName}...`);
    await handleDownloadPdfPrompt();
    setTimeout(() => setLaunchNotice(null), 4000);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  // Handle Paste from Clipboard
  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setPastedText(text);
        setErrorMsg("");
      }
    } catch (e) {
      console.error("Gagal membaca clipboard:", e);
    }
  };

  // Resilient Multi-Stage Parser for Pasted Output
  const parsedBatch = useMemo(() => {
    if (!pastedText.trim()) return null;
    return parseAiBatchResponse(
      pastedText,
      targets,
      exam,
      results,
      effectiveManualTargetKey,
    );
  }, [pastedText, targets, effectiveManualTargetKey, exam, results]);

  // Combined accumulated + active paste analyses
  const combinedAnalyses = useMemo(() => {
    return {
      ...stagedAnalyses,
      ...(parsedBatch?.isValid ? parsedBatch.detectedAnalyses : {}),
    };
  }, [stagedAnalyses, parsedBatch]);

  const combinedKeys = useMemo(() => Object.keys(combinedAnalyses), [combinedAnalyses]);
  const stagedCount = Object.keys(stagedAnalyses).length;

  const pendingTargets = useMemo(
    () => promptTargetsToInclude.filter((t) => !combinedAnalyses[t.key]),
    [promptTargetsToInclude, combinedAnalyses],
  );
  const completedCountInScope = promptTargetsToInclude.length - pendingTargets.length;
  const nextBatchTargets = useMemo(
    () => pendingTargets.slice(0, AI_ANALYSIS_BATCH_SIZE),
    [pendingTargets],
  );
  const nextBatchNumber = Math.min(
    Math.max(1, targetBatches.length),
    Math.floor(completedCountInScope / AI_ANALYSIS_BATCH_SIZE) + 1,
  );

  // Stage parsed targets and clear textarea for sequential next paste
  const handleStageCurrentPaste = () => {
    if (!parsedBatch || !parsedBatch.isValid || parsedBatch.count === 0) return;
    setStagedAnalyses((prev) => ({
      ...prev,
      ...parsedBatch.detectedAnalyses,
    }));
    setPastedText("");
    setErrorMsg("");
  };

  // Copy continuation prompt for next batch (no need to re-upload PDF)
  const handleCopyContinuationPrompt = async () => {
    if (nextBatchTargets.length === 0) return;
    const continuationPrompt = buildBatchContinuationPrompt(
      nextBatchTargets,
      nextBatchNumber,
      Math.max(1, targetBatches.length),
      exam.config.subject,
    );
    try {
      await navigator.clipboard.writeText(continuationPrompt);
      setCopiedContinuationMsg(
        `Prompt lanjutan Batch ${nextBatchNumber} (${nextBatchTargets.length} target) disalin! Tempel ke chat AI Anda.`,
      );
      setTimeout(() => setCopiedContinuationMsg(null), 5000);
    } catch (err) {
      console.error("Gagal menyalin prompt lanjutan:", err);
      setErrorMsg("Gagal menyalin ke clipboard. Pastikan izin clipboard browser aktif.");
    }
  };

  const handleClosePanel = () => {
    setPastedText("");
    setStagedAnalyses({});
    setErrorMsg("");
    onClose();
  };

  // Handle Save and Deploy Batch (merges staged queue + active valid paste)
  const handleSaveAndDeploy = () => {
    if (parsedBatch?.hasMalformedJsonError && stagedCount === 0) {
      setErrorMsg(
        parsedBatch.malformedErrorMessage ||
          "Teks JSON dari AI tidak valid atau terpotong. Periksa kembali hasil salinan.",
      );
      return;
    }

    if (combinedKeys.length === 0) {
      setErrorMsg("Belum ada laporan analisis valid untuk disimpan.");
      return;
    }

    const primaryKey = combinedKeys[0] || effectiveManualTargetKey;
    onSaveAnalysisBatch(combinedAnalyses, primaryKey);
    setPastedText("");
    setStagedAnalyses({});
    setErrorMsg("");
    onClose();
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[170] flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in font-sans">
      <div className="bg-white dark:bg-slate-900 w-full max-w-5xl rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[92vh]">

        {/* Header Modal Kompak */}
        <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700 px-5 py-3.5 text-white shrink-0 relative">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="bg-white/20 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase flex items-center gap-1 text-white">
                  <Sparkles className="w-3 h-3 text-yellow-300 fill-yellow-300" />
                  Prompt &amp; Impor Analisis AI
                </span>
                <span className="text-[11px] text-indigo-100 font-medium hidden sm:inline">
                  {exam.config.subject || "Hasil Ujian"} ({totalStudentsSelected} Siswa Unik)
                </span>
              </div>
              <h3 className="text-lg font-black text-white tracking-tight">
                Analisis Hasil Ujian dari AI Luar
              </h3>
            </div>

            <button
              type="button"
              onClick={handleClosePanel}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition-colors shrink-0"
              aria-label="Tutup"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body: ALL-IN-ONE 2-COLUMN GRID */}
        <div className="p-4 sm:p-5 overflow-y-auto custom-scrollbar flex-1 space-y-3">

          {/* Launch Toast Notification */}
          {launchNotice && (
            <div className="p-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 animate-fade-in shadow-sm">
              <CheckCircle2 className="w-4 h-4" />
              <span>{launchNotice}</span>
            </div>
          )}

          {/* ALL-IN-ONE 2-COLUMN GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

            {/* KOLOM KIRI: UNDUH PDF & PELUNCUR AI */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3.5 flex flex-col justify-between">
              <div className="space-y-3">

                {/* 1. Target Scope Selection */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                    1. Pilih Cakupan Target Analisis:
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                    <button
                      type="button"
                      onClick={() => setSelectedPromptMode("ALL_TARGETS")}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border ${
                        effectivePromptMode === "ALL_TARGETS"
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                          : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
                      }`}
                    >
                      <Sparkles className="w-3 h-3 text-yellow-300" />
                      <span>Semua Target ({targets.length})</span>
                    </button>

                    {targets.map((target) => (
                      <button
                        key={target.key}
                        type="button"
                        onClick={() => setSelectedPromptMode(target.key)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border ${
                          effectivePromptMode === target.key
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                            : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400"
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        <span>{target.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. PDF Download Action Card */}
                <div className="p-3 bg-white dark:bg-slate-800/90 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <FileDown className="w-4 h-4 text-rose-500" />
                      Dokumen PDF Prompt Analisis
                    </span>
                    <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {totalStudentsSelected} Siswa
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDownloadPdfPrompt()}
                    disabled={isGeneratingPdf}
                    className="w-full py-2 px-3 bg-gradient-to-r from-rose-600 to-indigo-600 hover:from-rose-700 hover:to-indigo-700 text-white font-extrabold rounded-lg text-xs shadow-sm transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-75"
                  >
                    {isGeneratingPdf ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>Menyiapkan Berkas PDF...</span>
                      </>
                    ) : (
                      <>
                        <FileDown className="w-4 h-4" />
                        <span>Unduh Berkas PDF Prompt Analisis</span>
                      </>
                    )}
                  </button>

                  {downloadSuccess && (
                    <div className="flex items-center justify-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{downloadedFilename ? `"${downloadedFilename}" Terunduh!` : "PDF Berhasil Diunduh!"}</span>
                    </div>
                  )}

                  {isMultiTurnBatch && (
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-[10.5px] text-amber-800 dark:text-amber-300 leading-snug">
                      <strong>Mode Bertahap ({targetBatches.length} Batch):</strong> PDF ini berisi seluruh {promptTargetsToInclude.length} target yang dibagi {AI_ANALYSIS_BATCH_SIZE} target per batch agar balasan AI tidak berhenti di target pertama.
                    </div>
                  )}
                </div>

                {/* 3. AI Launchers Grid */}
                <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-700/60">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                    2. Pilih AI &amp; Langsung Buka Web:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {AI_LAUNCHERS.map((ai) => (
                      <button
                        key={ai.name}
                        type="button"
                        onClick={() => handleLaunchAi(ai.name, ai.url)}
                        className={`${ai.bg} text-white p-2.5 rounded-xl transition-all shadow-sm flex flex-col items-center justify-center gap-0.5 group active:scale-95`}
                      >
                        <div className="flex items-center gap-1 font-bold text-xs">
                          <span>{ai.name}</span>
                          <ExternalLink className="w-3 h-3 opacity-80 group-hover:opacity-100" />
                        </div>
                        <span className="text-[9px] text-white/80 font-normal">
                          Unduh PDF &amp; Buka
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

              </div>

              {/* Step Guidance Note */}
              <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/40 rounded-xl border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-700 dark:text-indigo-300 leading-tight">
                💡 <strong>Petunjuk:</strong> Unggah PDF ke chat AI lalu minta AI membalas sesuai instruksi di PDF. Jika target banyak, tempel hasil per batch secara bersambung di kolom sebelah kanan.
              </div>
            </div>

            {/* KOLOM KANAN: TEMPEL BERSAMBUNG & SIMPAN ANALISIS */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3 flex flex-col justify-between">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    3. Tempel Balasan Teks AI (JSON / Markdown):
                  </label>
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    className="bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs shrink-0"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Tempel dari Clipboard
                  </button>
                </div>

                {/* Textarea Input Receiver */}
                <textarea
                  rows={7}
                  placeholder={`Tempelkan balasan JSON atau Markdown dari Gemini / ChatGPT / Claude / DeepSeek di sini...

Untuk banyak kelas, tempel Batch 1 lalu klik "+ Tambah ke Antrean", salin prompt lanjutan, dan lanjutkan Batch 2 hingga selesai!`}
                  value={pastedText}
                  onChange={(e) => {
                    setPastedText(e.target.value);
                    setErrorMsg("");
                  }}
                  className="w-full bg-slate-900 text-slate-100 text-[11px] font-mono p-3 rounded-xl border border-slate-700 placeholder:text-slate-500 focus:ring-2 focus:ring-indigo-500 outline-none leading-relaxed h-[155px]"
                />

                {/* Optional Manual Target Selector Fallback (only if genuine single Markdown text) */}
                {parsedBatch?.usedManualFallback && targets.length > 1 && (
                  <div className="pt-0.5">
                    <label className="text-[10px] text-slate-500 dark:text-slate-400 block mb-1">
                      Teks Markdown Tunggal Terdeteksi — Pilih Target Tujuan:
                    </label>
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                      {targets.map((target) => (
                        <button
                          key={target.key}
                          type="button"
                          onClick={() => setManualTargetKey(target.key)}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all border ${
                            effectiveManualTargetKey === target.key
                              ? "bg-emerald-600 text-white border-emerald-600"
                              : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {target.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Malformed JSON Warning or General Error */}
                {(errorMsg || parsedBatch?.hasMalformedJsonError) && (
                  <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs rounded-xl flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <span className="leading-snug">
                      {errorMsg || parsedBatch?.malformedErrorMessage}
                    </span>
                  </div>
                )}

                {/* Preview of Active Paste + Queue Action */}
                {parsedBatch && parsedBatch.isValid && (
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-800 dark:text-emerald-300 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span>
                          {parsedBatch.count > 1
                            ? `Terdeteksi ${parsedBatch.count} Laporan pada Tempelan Ini`
                            : `1 Laporan Siap Digabung`}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                      {parsedBatch.targetLabels.map((lbl, idx) => (
                        <span
                          key={idx}
                          className="bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 px-2 py-0.5 rounded text-[10px] font-bold"
                        >
                          ✓ {lbl}
                        </span>
                      ))}
                    </div>

                    {promptTargetsToInclude.length > 1 && pendingTargets.length > 0 && (
                      <button
                        type="button"
                        onClick={handleStageCurrentPaste}
                        className="w-full py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>Simpan ke Antrean &amp; Bersihkan Kotak untuk Batch Berikutnya</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Cumulative Batch Progress & Continuation Prompt Panel */}
                {(isMultiTurnBatch || stagedCount > 0) && (
                  <div className="p-2.5 bg-white dark:bg-slate-900/70 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                        Progres Terkumpul: {completedCountInScope} / {promptTargetsToInclude.length} Target
                      </span>
                      {stagedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setStagedAnalyses({})}
                          className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          Reset Antrean
                        </button>
                      )}
                    </div>

                    {/* Progress bar */}
                    <progress
                      value={completedCountInScope}
                      max={Math.max(1, promptTargetsToInclude.length)}
                      className="w-full h-1.5 rounded-full overflow-hidden accent-indigo-600 [&::-webkit-progress-bar]:bg-slate-200 dark:[&::-webkit-progress-bar]:bg-slate-700 [&::-webkit-progress-value]:bg-indigo-600"
                    />

                    {/* Compact status list */}
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pr-1">
                      {promptTargetsToInclude.map((t) => {
                        const isDone = Boolean(combinedAnalyses[t.key]);
                        return (
                          <span
                            key={t.key}
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold border ${
                              isDone
                                ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {isDone ? "✓" : "○"} {t.label}
                          </span>
                        );
                      })}
                    </div>

                    {/* Continuation Prompt & Remaining PDF Actions */}
                    {pendingTargets.length > 0 && (
                      <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={handleCopyContinuationPrompt}
                            className="flex-1 min-w-[180px] py-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors shadow-xs"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>
                              Salin Prompt Lanjutan (Batch {nextBatchNumber}/{targetBatches.length}: {nextBatchTargets.length} Target)
                            </span>
                          </button>

                          {completedCountInScope > 0 && (
                            <button
                              type="button"
                              onClick={() => handleDownloadPdfPrompt(pendingTargets)}
                              disabled={isGeneratingPdf}
                              title="Unduh PDF khusus sisa target yang belum terisi"
                              className="py-1.5 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold flex items-center gap-1 transition-colors"
                            >
                              <FileDown className="w-3.5 h-3.5 text-rose-500" />
                              <span>PDF Sisa ({pendingTargets.length})</span>
                            </button>
                          )}
                        </div>

                        {copiedContinuationMsg && (
                          <div className="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>{copiedContinuationMsg}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Action Buttons Footer */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleClosePanel}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-xs"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndDeploy}
                  disabled={combinedKeys.length === 0 || (Boolean(parsedBatch?.hasMalformedJsonError) && stagedCount === 0)}
                  className={`px-5 py-2 rounded-xl font-bold text-xs text-white shadow-md flex items-center gap-1.5 transition-all active:scale-95 ${
                    combinedKeys.length === 0 || (Boolean(parsedBatch?.hasMalformedJsonError) && stagedCount === 0)
                      ? "bg-slate-300 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed"
                      : "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20"
                  }`}
                >
                  <CheckSquare className="w-4 h-4" />
                  <span>
                    {combinedKeys.length > 1
                      ? `Simpan ${combinedKeys.length} Laporan Analisis`
                      : "Simpan & Tampilkan Laporan"}
                  </span>
                </button>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>,
    document.body
  );
};

export default ArchiveAiPromptPanel;
