import React, { useRef, useState } from "react";
import {
  ArrowPathIcon,
  CloudArrowUpIcon,
  DocumentDuplicateIcon,
  ExclamationTriangleIcon,
} from "../../Icons";

export interface OtherCloudArchiveOption {
  name: string;
  label: string;
}

interface ArchiveMissingQuestionsCardProps {
  examCode: string;
  participantCount: number;
  isRecovering?: boolean;
  otherCloudArchives?: OtherCloudArchiveOption[];
  onAutoRetryRecover?: () => void;
  onRecoverFromFile?: (file: File) => void;
  onRecoverFromCloudArchive?: (filename: string) => void;
}

export const ArchiveMissingQuestionsCard: React.FC<
  ArchiveMissingQuestionsCardProps
> = ({
  examCode,
  participantCount,
  isRecovering = false,
  otherCloudArchives = [],
  onAutoRetryRecover,
  onRecoverFromFile,
  onRecoverFromCloudArchive,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedCloudFile, setSelectedCloudFile] = useState<string>(
    otherCloudArchives[0]?.name || "",
  );

  const effectiveSelectedCloud =
    otherCloudArchives.some((item) => item.name === selectedCloudFile)
      ? selectedCloudFile
      : otherCloudArchives[0]?.name || "";

  return (
    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/60 shrink-0">
            <ExclamationTriangleIcon className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Naskah Soal Tidak Tersedia pada Arsip{" "}
              <span className="font-code slashed-zero">{examCode}</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
              Data butir soal pada arsip ini kosong sehingga rincian pertanyaan dan analisis per butir soal belum dapat ditampilkan.{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                Seluruh nilai {participantCount} siswa tetap aman dan tidak diubah.
              </span>
            </p>
          </div>
        </div>

        {onAutoRetryRecover && (
          <button
            type="button"
            onClick={onAutoRetryRecover}
            disabled={isRecovering}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-700 hover:bg-slate-100 dark:hover:bg-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <ArrowPathIcon
              className={`w-4 h-4 ${isRecovering ? "animate-spin" : ""}`}
            />
            <span>{isRecovering ? "Memeriksa..." : "Cek Ulang Otomatis"}</span>
          </button>
        )}
      </div>

      <div className="pt-4 border-t border-slate-100 dark:border-slate-700/80 grid grid-cols-1 lg:grid-cols-2 gap-4">
        {onRecoverFromFile && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Pulihkan dari Berkas JSON / Arsip Sumber
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Unggah file arsip JSON asli atau file arsip sumber yang pernah diduplikasi untuk menyambungkan kembali butir soal.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onRecoverFromFile(file);
                  }
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecovering}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <DocumentDuplicateIcon className="w-4 h-4" />
                <span>Pilih File JSON Sumber</span>
              </button>
            </div>
          </div>
        )}

        {onRecoverFromCloudArchive && otherCloudArchives.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Pulihkan dari Arsip Cloud Sumber
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Pilih arsip lama di Cloud Storage yang digunakan sebagai sumber duplikasi soal ini.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                value={effectiveSelectedCloud}
                onChange={(e) => setSelectedCloudFile(e.target.value)}
                disabled={isRecovering}
                aria-label="Pilih arsip cloud sumber"
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {otherCloudArchives.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (effectiveSelectedCloud) {
                    onRecoverFromCloudArchive(effectiveSelectedCloud);
                  }
                }}
                disabled={isRecovering || !effectiveSelectedCloud}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <CloudArrowUpIcon className="w-4 h-4" />
                <span>Pulihkan</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
