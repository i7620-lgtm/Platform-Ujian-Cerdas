import type { ArchiveTab, Result } from "../../../types";
import { hydrateMathInContainer } from "../../../utils/mathRenderer";

export interface ArchivePrintTabMeta {
  tab: ArchiveTab;
  title: string;
  subtitle: string;
}

export function resolveArchivePrintTabMeta(tab: ArchiveTab): ArchivePrintTabMeta {
  switch (tab) {
    case "DETAIL":
      return {
        tab,
        title: "Detail Ujian & Bank Soal",
        subtitle: "Naskah Soal, Kunci Jawaban, dan Pembahasan",
      };
    case "STUDENTS":
      return {
        tab,
        title: "Rekap Hasil Siswa",
        subtitle: "Daftar Lengkap Nilai, Ketepatan Jawaban, dan Durasi Pengerjaan",
      };
    case "ANALYSIS":
      return {
        tab,
        title: "Analisis Soal & Butir Soal",
        subtitle: "Ringkasan Statistik, Penguasaan Materi, dan Tingkat Kesukaran",
      };
    case "CLASS_ANALYSIS":
      return {
        tab,
        title: "Analisis Perbandingan Kelas",
        subtitle: "Ringkasan Performa dan Ketuntasan Siswa per Sekolah & Kelas",
      };
    case "AI_ANALYSIS":
    default:
      return {
        tab: "AI_ANALYSIS",
        title: "Laporan Analisis Lanjutan AI",
        subtitle: "Sebaran Nilai, Diagnosis Pembelajaran, dan Rencana Tindak Lanjut",
      };
  }
}

export interface ActiveAiSubTabContext {
  hasAnalysis: boolean;
  subTabKey: string;
  title: string;
  badge: string;
  content: string;
  scopedResults: Result[];
}

export function resolveActiveAiSubTabContext(params: {
  aiAnalyses?: Record<string, string>;
  aiAnalysisResult?: string | null;
  activeAiSubTab?: string;
  selectedSchool: string;
  selectedClass: string;
  allResults: Result[];
  filteredResults: Result[];
  authorSchool?: string;
  uniqueSchoolsCount: number;
}): ActiveAiSubTabContext {
  const {
    aiAnalyses,
    aiAnalysisResult,
    activeAiSubTab,
    selectedSchool,
    selectedClass,
    allResults,
    filteredResults,
    authorSchool,
    uniqueSchoolsCount,
  } = params;

  const availableKeys =
    aiAnalyses && Object.keys(aiAnalyses).length > 0
      ? Object.keys(aiAnalyses).sort((a, b) => {
          if (a === "OVERALL") return -1;
          if (b === "OVERALL") return 1;
          return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
        })
      : aiAnalysisResult
        ? ["OVERALL"]
        : [];

  const displayedKeys = availableKeys.filter((key) => {
    if (key === "OVERALL") return true;
    const match = key.match(/school_(.*)_class_(.*)/);
    if (match) {
      const schoolName = match[1];
      const className = match[2];
      const matchSchool =
        selectedSchool === "ALL" || schoolName === "ALL" || schoolName === selectedSchool;
      const matchClass = selectedClass === "ALL" || className === selectedClass;
      return matchSchool && matchClass;
    }
    const legacyClass = key.replace("class_", "").trim();
    return selectedClass === "ALL" || legacyClass === selectedClass;
  });

  if (displayedKeys.length === 0) {
    return {
      hasAnalysis: false,
      subTabKey: "OVERALL",
      title: "Analisis Umum (Semua Kelas)",
      badge: "Umum / Makro",
      content: "",
      scopedResults: filteredResults,
    };
  }

  const subTabKey =
    activeAiSubTab && displayedKeys.includes(activeAiSubTab)
      ? activeAiSubTab
      : displayedKeys[0];

  const content =
    (aiAnalyses && aiAnalyses[subTabKey]) || aiAnalysisResult || "";

  if (subTabKey === "OVERALL") {
    return {
      hasAnalysis: Boolean(content.trim()),
      subTabKey,
      title: "Analisis Umum (Semua Kelas)",
      badge: "Umum / Makro",
      content,
      scopedResults: filteredResults,
    };
  }

  const match = subTabKey.match(/school_(.*)_class_(.*)/);
  if (match) {
    const schoolName = match[1];
    const className = match[2];
    const scopedResults = allResults.filter((r) => {
      const rSchool = r.student.schoolName || authorSchool || "ALL";
      const rClass = String(r.student.class || r.student.className || "").trim();
      const matchSchool = schoolName === "ALL" || rSchool === schoolName;
      return matchSchool && rClass === className;
    });
    const isMultiSchool = uniqueSchoolsCount > 1;
    return {
      hasAnalysis: Boolean(content.trim()),
      subTabKey,
      title: isMultiSchool
        ? `Analisis Khusus Kelas ${className} (${schoolName})`
        : `Analisis Khusus Kelas ${className}`,
      badge: isMultiSchool ? `Kelas ${className} (${schoolName})` : `Khusus Kelas ${className}`,
      content,
      scopedResults,
    };
  }

  return {
    hasAnalysis: Boolean(content.trim()),
    subTabKey,
    title: `Analisis: ${subTabKey}`,
    badge: "Khusus",
    content,
    scopedResults: filteredResults,
  };
}

function waitAnimationFrames(count = 2): Promise<void> {
  if (typeof requestAnimationFrame === "undefined") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const step = (remaining: number) => {
      if (remaining <= 0) {
        resolve();
        return;
      }
      requestAnimationFrame(() => step(remaining - 1));
    };
    step(count);
  });
}

function waitDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForPrintContainerReady(
  container: HTMLElement,
  options?: {
    imageTimeoutMs?: number;
    fontTimeoutMs?: number;
    isCancelled?: () => boolean;
    onProgress?: (message: string) => void;
  },
): Promise<void> {
  const imageTimeoutMs = options?.imageTimeoutMs ?? 3000;
  const fontTimeoutMs = options?.fontTimeoutMs ?? 1500;
  const isCancelled = options?.isCancelled ?? (() => false);

  if (isCancelled()) return;

  // 1. Pastikan seluruh rumus KaTeX di dalam kontainer cetak terhidrasi
  options?.onProgress?.("Merender rumus matematika dan tabel laporan...");
  try {
    hydrateMathInContainer(container);
  } catch {
    // Abaikan kesalahan non-kritis agar cetak tetap berjalan
  }

  // 2. Tunggu font dokumen (termasuk KaTeX) siap
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await Promise.race([document.fonts.ready, waitDelay(fontTimeoutMs)]);
    } catch {
      // Abaikan
    }
  }
  if (isCancelled()) return;

  // 3. Tunggu seluruh gambar di kontainer selesai dimuat / di-decode
  const images = Array.from(container.querySelectorAll("img"));
  if (images.length > 0) {
    options?.onProgress?.(`Memuat ${images.length} gambar stimulus & diagram...`);
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              if (typeof img.decode === "function") {
                Promise.race([img.decode().catch(() => {}), waitDelay(600)]).then(() => resolve());
              } else {
                resolve();
              }
              return;
            }
            const timer = setTimeout(() => {
              cleanup();
              resolve();
            }, imageTimeoutMs);
            const cleanup = () => {
              clearTimeout(timer);
              img.removeEventListener("load", onDone);
              img.removeEventListener("error", onDone);
            };
            const onDone = () => {
              cleanup();
              if (typeof img.decode === "function") {
                Promise.race([img.decode().catch(() => {}), waitDelay(600)]).then(() => resolve());
              } else {
                resolve();
              }
            };
            img.addEventListener("load", onDone, { once: true });
            img.addEventListener("error", onDone, { once: true });
          }),
      ),
    );
  }
  if (isCancelled()) return;

  // 4. Beri waktu jika ada grafik Recharts ResponsiveContainer (debounce ~120ms)
  if (container.querySelector(".recharts-responsive-container")) {
    options?.onProgress?.("Mengukur dimensi grafik dan diagram soal...");
    await waitDelay(200);
  }
  if (isCancelled()) return;

  // 5. Tunggu dua frame render agar SVG & tata letak cetak terlukis sempurna
  await waitAnimationFrames(2);
}
