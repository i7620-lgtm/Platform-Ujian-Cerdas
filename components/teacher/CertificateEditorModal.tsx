import React, { useState } from "react";
import { createPortal } from "react-dom";
import {
  XMarkIcon,
  PhotoIcon,
  DocumentArrowUpIcon,
  TrashIcon,
  ArrowPathIcon,
  PlusCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "../Icons";
import {
  useCertificateEditorModal,
  type CertificateSettings,
} from "./useCertificateEditorModal";
import { CertificateTemplateBackdrop } from "../certificate/CertificateTemplate";
import {
  CERTIFICATE_THEME_LIST,
  DEFAULT_CERTIFICATE_QUOTE,
  SIGNER_ID_OPTIONS,
  SIGNER_ROLE_PRESETS,
  getAdaptiveStudentNameFontSize,
  getCertificateVerticalLayout,
  getMaxCertificateSigners,
  syncLegacySignerFields,
} from "../certificate/certificatePresets";
import type { CertificateSignerIdType } from "../../types";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  settings?: CertificateSettings;
  onSave: (settings: CertificateSettings) => void;
  subjectPlaceholder?: string;
  examTypePlaceholder?: string;
  classLevelPlaceholder?: string;
  datePlaceholder?: string;
  schoolNamePlaceholder?: string;
}

type EditorTabId = "appearance" | "signer" | "layout";

const PREVIEW_STUDENT_NAME = "Budi Santoso";
const PREVIEW_SCORE = "96";

function getSignerSlotLabel(
  index: number,
  visibleCount: number,
  qrActive: boolean,
): string {
  if (qrActive) {
    if (visibleCount === 1) return "Kanan";
    return index === 0 ? "Tengah" : "Kanan";
  }
  if (visibleCount === 1) return "Tengah";
  if (visibleCount === 2) return index === 0 ? "Kanan" : "Kiri";
  if (index === 0) return "Tengah Bawah";
  if (index === 1) return "Kiri Atas";
  return "Kanan Atas";
}

export const CertificateEditorModal: React.FC<Props> = ({
  isOpen,
  onClose,
  settings,
  onSave,
  subjectPlaceholder = "Matematika",
  examTypePlaceholder = "Ujian Akhir Semester",
  classLevelPlaceholder = "Kelas 6",
  datePlaceholder = new Date().toISOString(),
  schoolNamePlaceholder = "Nama Instansi / Sekolah",
}) => {
  const [activeTab, setActiveTab] = useState<EditorTabId>("appearance");

  const {
    current,
    signers,
    processedSignatures,
    processedSignatureUrl,
    activeItem,
    bgImageSize,
    scale,
    updateCurrent,
    containerRef,
    wrapperRef,
    addSigner,
    updateSigner,
    removeSigner,
    handleSignerSignatureUpload,
    clearSignerSignature,
    handleImageUpload,
    clearBackground,
    applyTheme,
    resetPositions,
    handleDragStart,
    handleDrag,
    handleDragEnd,
    updatePosition,
  } = useCertificateEditorModal({ isOpen, settings });

  const [expandedSignerId, setExpandedSignerId] = useState<string>(
    () => signers[0]?.id || "signer-1",
  );

  if (!isOpen) return null;

  const qrActive = current.showQrCode !== false;
  const maxSigners = getMaxCertificateSigners(qrActive);
  const visibleCount = Math.min(signers.length, maxSigners);
  const canAddMore = signers.length < maxSigners;
  const vLayout = getCertificateVerticalLayout(current);

  const primarySignatureSrc = signers[0]?.signatureUrl
    ? signers[0].signatureTransparent !== false
      ? processedSignatureUrl
      : signers[0].signatureUrl
    : null;

  const elementLabels = {
    studentName: "Nama Siswa",
    score: "Nilai Akhir",
    signature: "Tanda Tangan",
  } as const;

  const handleAddSignerClick = () => {
    const newId = addSigner();
    if (newId) {
      setExpandedSignerId(newId);
    }
  };

  const isCustomBg = Boolean(current.backgroundUrl);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cert-editor-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-[96vw] xl:max-w-[1380px] max-h-[95vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0 bg-white dark:bg-slate-900">
          <div className="min-w-0">
            <h2
              id="cert-editor-title"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
            >
              Pengaturan Sertifikat Ujian
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Sesuaikan tampilan, penandatangan, dan tata letak sertifikat secara langsung.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan sertifikat"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Main Workspace */}
        <div className="flex-1 min-h-0 flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden">
          {/* Controls Sidebar */}
          <aside className="w-full xl:w-[356px] shrink-0 border-b xl:border-b-0 xl:border-r border-slate-200 dark:border-slate-800 flex flex-col bg-white dark:bg-slate-900 xl:overflow-y-auto">
            <div className="p-4 space-y-4">
              {/* Master Enable Toggle */}
              <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 cursor-pointer">
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Aktifkan Sertifikat Otomatis
                </span>
                <input
                  type="checkbox"
                  checked={current.enabled}
                  onChange={(e) =>
                    updateCurrent((prev) => ({
                      ...prev,
                      enabled: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
              </label>

              {current.enabled && (
                <>
                  {/* 3-Tab Segmented Switch */}
                  <div
                    role="tablist"
                    aria-label="Bagian pengaturan sertifikat"
                    className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700"
                  >
                    {(
                      [
                        { id: "appearance", label: "Tampilan" },
                        { id: "signer", label: "Penandatangan" },
                        { id: "layout", label: "Tata Letak" },
                      ] as const
                    ).map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setActiveTab(tab.id)}
                          className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                            isActive
                              ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* TAB 1: TAMPILAN */}
                  {activeTab === "appearance" && (
                    <div className="space-y-4">
                      {/* Theme Color Presets */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Tema Template Bawaan
                          </h3>
                          {isCustomBg && (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500">
                              Latar kustom aktif
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {CERTIFICATE_THEME_LIST.map((theme) => {
                            const selected =
                              !isCustomBg && (current.theme || "navy-gold") === theme.id;
                            return (
                              <button
                                key={theme.id}
                                type="button"
                                onClick={() => {
                                  if (isCustomBg) clearBackground();
                                  applyTheme(theme.id);
                                }}
                                className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                  selected
                                    ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40"
                                    : "border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800/40"
                                }`}
                              >
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                  {theme.label}
                                </span>
                                <span className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                                  <span
                                    className="w-4 h-4 rounded-full border border-black/10"
                                    style={{ backgroundColor: theme.swatchPrimary }}
                                  />
                                  <span
                                    className="w-4 h-4 rounded-full border border-black/10"
                                    style={{ backgroundColor: theme.swatchAccent }}
                                  />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Custom Background Upload */}
                      <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Latar Belakang Kustom
                          </h3>
                          {isCustomBg && (
                            <button
                              type="button"
                              onClick={clearBackground}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                            >
                              <TrashIcon className="w-3.5 h-3.5" />
                              Hapus Latar
                            </button>
                          )}
                        </div>
                        <label className="flex flex-col items-center justify-center w-full h-24 border border-dashed border-slate-300 dark:border-slate-600 rounded-xl cursor-pointer bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors px-3 text-center">
                          <PhotoIcon className="w-6 h-6 text-slate-400 mb-1" />
                          <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                            {isCustomBg ? "Ganti gambar latar" : "Unggah desain sendiri"}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                            PNG / JPEG / WebP (Maks 2MB, rasio A4 landscape)
                          </span>
                          <input
                            type="file"
                            className="hidden"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={handleImageUpload}
                          />
                        </label>
                        {isCustomBg && bgImageSize.width > 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Resolusi gambar: {bgImageSize.width} × {bgImageSize.height} px
                          </p>
                        )}
                      </div>

                      {/* QR Toggle */}
                      {!isCustomBg && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                          <label className="flex items-center justify-between gap-3 cursor-pointer">
                            <div>
                              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 block">
                                Tampilkan QR Verifikasi
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                {qrActive
                                  ? "Aktif · Maksimal 2 penandatangan di kanan."
                                  : "Nonaktif · Mendukung hingga 3 penandatangan."}
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              checked={qrActive}
                              onChange={(e) =>
                                updateCurrent((prev) => ({
                                  ...prev,
                                  showQrCode: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: PENANDATANGAN & TEKS */}
                  {activeTab === "signer" && (
                    <div className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="cert-header-title"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1"
                        >
                          Nama Instansi / Sekolah (Header)
                        </label>
                        <input
                          id="cert-header-title"
                          type="text"
                          value={current.headerTitle || ""}
                          onChange={(e) =>
                            updateCurrent((prev) => ({ ...prev, headerTitle: e.target.value }))
                          }
                          placeholder={schoolNamePlaceholder}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="cert-city-name"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1"
                        >
                          Kota / Tempat Terbit <span className="font-normal text-slate-400">(Opsional)</span>
                        </label>
                        <input
                          id="cert-city-name"
                          type="text"
                          value={current.cityName || ""}
                          onChange={(e) =>
                            updateCurrent((prev) => ({ ...prev, cityName: e.target.value }))
                          }
                          placeholder="Contoh: Denpasar"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                        />
                      </div>

                      {/* Multi-Signer Header & List */}
                      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Daftar Penandatangan
                          </span>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                            {visibleCount}/{maxSigners} aktif ({qrActive ? "QR aktif" : "tanpa QR"})
                          </span>
                        </div>

                        {signers.length > maxSigners && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-2 leading-snug">
                            QR Verifikasi aktif, sehingga hanya 2 penandatangan pertama yang ditampilkan. Matikan QR di tab Tampilan untuk menampilkan ke-3 penandatangan.
                          </p>
                        )}

                        <div className="space-y-2">
                          {signers.map((signer, idx) => {
                            const isHiddenByQr = idx >= maxSigners;
                            const isExpanded = expandedSignerId === signer.id;
                            const idType = signer.idType || "NONE";
                            const slotLabel = isHiddenByQr
                              ? "Tersembunyi"
                              : getSignerSlotLabel(idx, visibleCount, qrActive);
                            const sigSrc = signer.signatureUrl
                              ? signer.signatureTransparent !== false
                                ? processedSignatures[signer.id] ?? null
                                : signer.signatureUrl
                              : null;

                            return (
                              <div
                                key={signer.id}
                                className={`rounded-xl border transition-colors overflow-hidden ${
                                  isHiddenByQr
                                    ? "border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 opacity-75"
                                    : isExpanded
                                      ? "border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800/50"
                                      : "border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 px-3 py-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSignerId(isExpanded ? "" : signer.id)
                                    }
                                    className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                                        <span className="truncate">
                                          {idx + 1}. {signer.role || "Penandatangan"}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {(signer.name || "").trim() || "Nama belum diisi"} · Posisi {slotLabel}
                                      </p>
                                    </div>
                                    {isExpanded ? (
                                      <ChevronUpIcon className="w-4 h-4 text-slate-400 shrink-0" />
                                    ) : (
                                      <ChevronDownIcon className="w-4 h-4 text-slate-400 shrink-0" />
                                    )}
                                  </button>

                                  {signers.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        removeSigner(signer.id);
                                        if (expandedSignerId === signer.id) {
                                          const fallback = signers.find((s) => s.id !== signer.id);
                                          setExpandedSignerId(fallback?.id || "");
                                        }
                                      }}
                                      aria-label={`Hapus penandatangan ${idx + 1}`}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                                    >
                                      <TrashIcon className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>

                                {isExpanded && (
                                  <div className="px-3 pb-3 pt-2.5 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
                                    <div>
                                      <label
                                        htmlFor={`cert-role-${signer.id}`}
                                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                                      >
                                        Jabatan
                                      </label>
                                      <div className="flex flex-wrap gap-1 mb-1.5">
                                        {SIGNER_ROLE_PRESETS.map((preset) => {
                                          const active = (signer.role || "").trim() === preset;
                                          return (
                                            <button
                                              key={preset}
                                              type="button"
                                              onClick={() => updateSigner(signer.id, { role: preset })}
                                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                                                active
                                                  ? "bg-indigo-600 text-white border-indigo-600"
                                                  : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                                              }`}
                                            >
                                              {preset}
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <input
                                        id={`cert-role-${signer.id}`}
                                        type="text"
                                        value={signer.role || ""}
                                        onChange={(e) =>
                                          updateSigner(signer.id, { role: e.target.value })
                                        }
                                        placeholder="Contoh: Kepala Sekolah"
                                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none"
                                      />
                                    </div>

                                    <div>
                                      <label
                                        htmlFor={`cert-name-${signer.id}`}
                                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                                      >
                                        Nama Lengkap
                                      </label>
                                      <input
                                        id={`cert-name-${signer.id}`}
                                        type="text"
                                        value={signer.name || ""}
                                        onChange={(e) =>
                                          updateSigner(signer.id, { name: e.target.value })
                                        }
                                        placeholder="Contoh: Dr. I Wayan Sutarma, M.Pd."
                                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none"
                                      />
                                    </div>

                                    <div className="grid grid-cols-5 gap-2">
                                      <div className="col-span-2">
                                        <label
                                          htmlFor={`cert-idtype-${signer.id}`}
                                          className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                                        >
                                          Jenis ID
                                        </label>
                                        <select
                                          id={`cert-idtype-${signer.id}`}
                                          value={idType}
                                          onChange={(e) =>
                                            updateSigner(signer.id, {
                                              idType: e.target.value as CertificateSignerIdType,
                                            })
                                          }
                                          className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none"
                                        >
                                          {SIGNER_ID_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                              {opt.label}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                      <div className="col-span-3">
                                        <label
                                          htmlFor={`cert-idnum-${signer.id}`}
                                          className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                                        >
                                          Nomor {idType === "NONE" ? "ID" : idType}
                                        </label>
                                        <input
                                          id={`cert-idnum-${signer.id}`}
                                          type="text"
                                          disabled={idType === "NONE"}
                                          value={signer.idNumber || ""}
                                          onChange={(e) =>
                                            updateSigner(signer.id, { idNumber: e.target.value })
                                          }
                                          placeholder={
                                            idType === "NONE"
                                              ? "Pilih jenis ID"
                                              : "19850101 201001 1 001"
                                          }
                                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:bg-slate-100 disabled:dark:bg-slate-800/40 disabled:text-slate-400 focus:ring-2 focus:ring-indigo-500 outline-none tabular-nums"
                                        />
                                      </div>
                                    </div>

                                    {/* Per-signer Signature Upload */}
                                    <div className="space-y-1.5 pt-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                          Gambar Tanda Tangan
                                        </span>
                                        {signer.signatureUrl && (
                                          <button
                                            type="button"
                                            onClick={() => clearSignerSignature(signer.id)}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                          >
                                            <TrashIcon className="w-3 h-3" />
                                            Hapus
                                          </button>
                                        )}
                                      </div>
                                      <label className="flex flex-col items-center justify-center w-full h-20 border border-dashed border-slate-300 dark:border-slate-600 rounded-xl cursor-pointer bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors relative overflow-hidden group">
                                        {sigSrc ? (
                                          <>
                                            <div className="absolute inset-0 flex items-center justify-center p-1.5 bg-white">
                                              <img
                                                src={sigSrc}
                                                alt={`Pratinjau tanda tangan ${idx + 1}`}
                                                className="w-full h-full object-contain"
                                              />
                                            </div>
                                            <div className="relative z-10 w-full h-full flex items-center justify-center bg-slate-900/60 text-white text-[11px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity">
                                              Ganti gambar
                                            </div>
                                          </>
                                        ) : (
                                          <div className="flex flex-col items-center justify-center px-2 text-center">
                                            <DocumentArrowUpIcon className="w-4 h-4 text-slate-400 mb-0.5" />
                                            <span className="text-[11px] text-slate-600 dark:text-slate-300 font-medium">
                                              Unggah tanda tangan
                                            </span>
                                            <span className="text-[10px] text-slate-400">
                                              PNG / JPG / WebP (Maks 1MB)
                                            </span>
                                          </div>
                                        )}
                                        <input
                                          type="file"
                                          className="hidden"
                                          accept="image/png,image/jpeg,image/webp"
                                          onChange={(e) => handleSignerSignatureUpload(signer.id, e)}
                                        />
                                      </label>
                                      {signer.signatureUrl && (
                                        <label className="flex items-center gap-2 cursor-pointer">
                                          <input
                                            type="checkbox"
                                            checked={signer.signatureTransparent !== false}
                                            onChange={(e) =>
                                              updateSigner(signer.id, {
                                                signatureTransparent: e.target.checked,
                                              })
                                            }
                                            className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                          />
                                          <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                            Hapus latar putih otomatis
                                          </span>
                                        </label>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          disabled={!canAddMore}
                          onClick={handleAddSignerClick}
                          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-700 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <PlusCircleIcon className="w-4 h-4" />
                          <span>Tambah Penandatangan</span>
                        </button>
                        {!canAddMore && qrActive && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                            Batas 2 penandatangan saat QR aktif. Nonaktifkan QR di tab Tampilan untuk menambah hingga 3 penandatangan.
                          </p>
                        )}
                        {!canAddMore && !qrActive && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                            Batas maksimal 3 penandatangan tercapai (tata letak segitiga: #1 tengah bawah, #2 kiri atas, #3 kanan atas).
                          </p>
                        )}
                      </div>

                      {/* Quote */}
                      {!isCustomBg && (
                        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="cert-quote"
                              className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                              Kalimat Apresiasi <span className="font-normal text-slate-400">(Opsional)</span>
                            </label>
                            {current.subtitleText !== DEFAULT_CERTIFICATE_QUOTE && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateCurrent((prev) => ({
                                    ...prev,
                                    subtitleText: DEFAULT_CERTIFICATE_QUOTE,
                                  }))
                                }
                                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                Kembalikan
                              </button>
                            )}
                          </div>
                          <textarea
                            id="cert-quote"
                            rows={3}
                            value={current.subtitleText ?? ""}
                            onChange={(e) =>
                              updateCurrent((prev) => ({
                                ...prev,
                                subtitleText: e.target.value,
                              }))
                            }
                            placeholder="Kosongkan jika tidak ingin menampilkan kalimat apresiasi."
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none resize-none leading-relaxed"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 3: TATA LETAK */}
                  {activeTab === "layout" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {isCustomBg
                            ? "Seret elemen langsung di kanvas atau sesuaikan di bawah."
                            : "Seret Nama atau Nilai di kanvas. Posisi tanda tangan otomatis rapi menyesuaikan QR dan jumlah penandatangan."}
                        </p>
                        <button
                          type="button"
                          onClick={resetPositions}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ArrowPathIcon className="w-3.5 h-3.5" />
                          Reset
                        </button>
                      </div>

                      {(["studentName", "score", "signature"] as const).map((key) => {
                        const item = current.positions[key];
                        return (
                          <div
                            key={key}
                            className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 space-y-2.5"
                          >
                            <label className="flex items-center justify-between gap-2 cursor-pointer">
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                {key === "signature" && !isCustomBg
                                  ? "Gambar Tanda Tangan"
                                  : elementLabels[key]}
                              </span>
                              <input
                                type="checkbox"
                                checked={item.visible}
                                onChange={(e) =>
                                  updatePosition(key, "visible", e.target.checked)
                                }
                                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                            </label>

                            {item.visible && (
                              <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                                <div className="grid grid-cols-2 gap-2">
                                  <label className="block">
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                                      Ukuran ({key === "signature" ? "skala" : "px"})
                                    </span>
                                    <input
                                      type="number"
                                      min={8}
                                      max={key === "signature" ? 24 : 120}
                                      value={item.fontSize}
                                      onChange={(e) =>
                                        updatePosition(key, "fontSize", Number(e.target.value))
                                      }
                                      className="w-full text-xs px-2.5 py-1.5 border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 rounded-lg text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none tabular-nums"
                                    />
                                  </label>

                                  {key !== "signature" && (
                                    <label className="block">
                                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-0.5">
                                        Warna
                                      </span>
                                      <div className="flex border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 rounded-lg overflow-hidden">
                                        <input
                                          type="color"
                                          value={item.color}
                                          onChange={(e) =>
                                            updatePosition(key, "color", e.target.value)
                                          }
                                          className="w-8 h-7 p-0 border-0 cursor-pointer shrink-0"
                                        />
                                        <input
                                          type="text"
                                          value={item.color}
                                          onChange={(e) =>
                                            updatePosition(key, "color", e.target.value)
                                          }
                                          className="flex-1 min-w-0 text-[11px] px-1.5 bg-transparent border-0 focus:ring-0 text-slate-800 dark:text-white font-mono uppercase outline-none"
                                        />
                                      </div>
                                    </label>
                                  )}
                                </div>

                                {(isCustomBg || key !== "signature") && (
                                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                    <span>Posisi X: {item.x.toFixed(1)}%</span>
                                    <span>Posisi Y: {item.y.toFixed(1)}%</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>

          {/* Preview Canvas Stage */}
          <main className="flex-1 min-w-0 bg-slate-100 dark:bg-slate-950 flex flex-col min-h-[340px] xl:min-h-0">
            {current.enabled ? (
              <>
                <div className="px-4 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  <span>
                    Pratinjau A4 Landscape · {visibleCount} penandatangan{qrActive ? " + QR Verifikasi" : " (tanpa QR)"}.
                  </span>
                  <span className="tabular-nums whitespace-nowrap shrink-0 font-medium">
                    {activeItem ? `Memindahkan: ${elementLabels[activeItem]}` : `${Math.round(scale * 100)}%`}
                  </span>
                </div>

                <div
                  ref={wrapperRef}
                  className="flex-1 overflow-hidden flex items-center justify-center p-3 sm:p-5"
                >
                  <div
                    className="flex items-center justify-center shrink-0"
                    style={{
                      transform: `scale(${scale})`,
                      transformOrigin: "center center",
                      width: "1000px",
                      height: "707px",
                    }}
                  >
                    <div
                      ref={containerRef}
                      className="relative w-full h-full shrink-0 shadow-2xl bg-white select-none overflow-hidden"
                      onMouseMove={activeItem ? handleDrag : undefined}
                      onMouseUp={handleDragEnd}
                      onMouseLeave={handleDragEnd}
                      onTouchMove={activeItem ? handleDrag : undefined}
                      onTouchEnd={handleDragEnd}
                      style={{
                        backgroundImage: current.backgroundUrl
                          ? `url(${current.backgroundUrl})`
                          : undefined,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                        fontFamily: '"Plus Jakarta Sans", "Segoe UI", Arial, sans-serif',
                      }}
                    >
                      <CertificateTemplateBackdrop
                        settings={current}
                        examType={examTypePlaceholder}
                        subject={subjectPlaceholder}
                        classLevel={classLevelPlaceholder}
                        date={datePlaceholder}
                        qrLink="https://exam.app/verify"
                        verifyCode="0X98A"
                        schoolName={schoolNamePlaceholder}
                        processedSignatures={processedSignatures}
                      />

                      {/* Draggable Student Name */}
                      {current.positions.studentName.visible && (
                        <div
                          onMouseDown={() => handleDragStart("studentName")}
                          onTouchStart={() => handleDragStart("studentName")}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 max-w-[82%] text-center cursor-move select-none whitespace-nowrap overflow-hidden text-ellipsis px-2 py-0.5 border-2 border-dashed rounded transition-colors touch-none leading-tight ${
                            activeItem === "studentName"
                              ? "border-indigo-500 bg-indigo-500/10"
                              : "border-transparent hover:border-indigo-300"
                          }`}
                          style={{
                            left: `${current.positions.studentName.x}%`,
                            top: `${current.positions.studentName.y + vLayout.studentNameShiftY}%`,
                            fontSize: `${getAdaptiveStudentNameFontSize(
                              current.positions.studentName.fontSize,
                              PREVIEW_STUDENT_NAME,
                            )}px`,
                            color: current.positions.studentName.color,
                            fontWeight: 700,
                            fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
                            letterSpacing: "0.02em",
                            zIndex: 10,
                          }}
                        >
                          {PREVIEW_STUDENT_NAME}
                        </div>
                      )}

                      {/* Draggable Score */}
                      {current.positions.score.visible && (
                        <div
                          onMouseDown={() => handleDragStart("score")}
                          onTouchStart={() => handleDragStart("score")}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-move select-none whitespace-nowrap px-2 py-0.5 border-2 border-dashed rounded transition-colors touch-none leading-none tabular-nums ${
                            activeItem === "score"
                              ? "border-indigo-500 bg-indigo-500/10"
                              : "border-transparent hover:border-indigo-300"
                          }`}
                          style={{
                            left: `${current.positions.score.x}%`,
                            top: `${current.positions.score.y + vLayout.scoreShiftY}%`,
                            fontSize: `${current.positions.score.fontSize * 1.12}px`,
                            color: current.positions.score.color,
                            fontWeight: 700,
                            fontFamily: '"JetBrains Mono", "Courier New", monospace',
                            letterSpacing: "0.04em",
                            zIndex: 10,
                          }}
                        >
                          {PREVIEW_SCORE}
                        </div>
                      )}

                      {/* Draggable Signature only on custom background */}
                      {isCustomBg && current.positions.signature.visible && (
                        <div
                          onMouseDown={() => handleDragStart("signature")}
                          onTouchStart={() => handleDragStart("signature")}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-move select-none px-2 py-1 border-2 border-dashed rounded transition-colors touch-none ${
                            activeItem === "signature"
                              ? "border-indigo-500 bg-indigo-500/10"
                              : primarySignatureSrc
                                ? "border-transparent hover:border-indigo-300"
                                : "border-slate-300/80 hover:border-indigo-400 bg-white/50"
                          }`}
                          style={{
                            left: `${current.positions.signature.x}%`,
                            top: `${current.positions.signature.y}%`,
                            zIndex: 10,
                          }}
                        >
                          {primarySignatureSrc ? (
                            <img
                              src={primarySignatureSrc}
                              alt="Tanda Tangan"
                              draggable={false}
                              style={{
                                height: `${current.positions.signature.fontSize * 3.8}px`,
                                maxWidth: "220px",
                                objectFit: "contain",
                              }}
                            />
                          ) : (
                            <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                              Area Tanda Tangan
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center text-slate-500 dark:text-slate-400 m-auto px-6">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  Sertifikat otomatis sedang dinonaktifkan
                </p>
                <p className="text-xs mt-1">
                  Centang “Aktifkan Sertifikat Otomatis” di panel kiri untuk mulai mengatur desain.
                </p>
              </div>
            )}
          </main>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50 dark:bg-slate-900/90 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(syncLegacySignerFields(current));
              onClose();
            }}
            className="px-5 py-2 text-xs sm:text-sm font-bold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-xs cursor-pointer whitespace-nowrap"
          >
            Simpan Pengaturan
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
