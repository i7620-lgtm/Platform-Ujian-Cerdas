import { useState } from "react";
import { storageService } from "../../services/storage";
import { compressImage } from "./examUtils";
import {
  fixArchiveDataSorting,
  getCalculatedStats,
} from "./archive/archiveUtils";
import type {
  ArchiveData,
  ArchiveMetadata,
  Exam,
  Result,
  TeacherProfile,
  ArchiveTab,
} from "../../types";
import { showAlertModal, showConfirmModal, showToast } from "../../stores/feedbackStore";
import { hasScorableExamQuestions } from "../../utils/questionValidation";

interface UseArchiveViewerParams {
  teacherProfile: TeacherProfile;
}

export const useArchiveViewer = ({
  teacherProfile,
}: UseArchiveViewerParams) => {
  const [cloudArchives, setCloudArchives] = useState<
    {
      name: string;
      created_at: string;
      size: number;
      metadata?: ArchiveMetadata;
    }[]
  >([]);
  const [archiveData, setArchiveData] = useState<ArchiveData | null>(null);
  const [sourceType, setSourceType] = useState<"LOCAL" | "CLOUD" | null>(null);
  const [currentCloudFilename, setCurrentCloudFilename] = useState<
    string | null
  >(null);
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [selectedClass, setSelectedClass] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<ArchiveTab>("DETAIL");
  const [error, setError] = useState("");
  const [fixMessage, setFixMessage] = useState("");

  const [selectedSchool, setSelectedSchool] = useState<string>("ALL");
  const [expandedStudent, setExpandedStudent] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [showEditMetadata, setShowEditMetadata] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  const loadCloudList = async () => {
    try {
      const list = await storageService.getArchivedList();
      setCloudArchives(
        list as {
          name: string;
          created_at: string;
          size: number;
          metadata?: ArchiveMetadata;
        }[],
      );
    } catch {
      console.warn("Cloud archives list unavailable");
    }
  };

  const loadFromCloud = async (filename: string) => {
    setIsLoadingCloud(true);
    setLoadingMessage("Mengunduh dari Cloud...");
    setError("");
    try {
      const data = (await storageService.downloadArchive(
        filename,
      )) as unknown as ArchiveData | null;
      if (data && data.exam && data.exam.config) {
        const safeArchive: ArchiveData = {
          ...data,
          exam: {
            ...data.exam,
            questions: Array.isArray(data.exam.questions) ? data.exam.questions : [],
          },
          results: Array.isArray(data.results) ? data.results : [],
        };
        setArchiveData(fixArchiveDataSorting(safeArchive, teacherProfile));
        setActiveTab("DETAIL");
        setSourceType("CLOUD");
        setCurrentCloudFilename(filename);
        setSelectedClass("ALL");
      } else {
        setError("Data arsip cloud rusak.");
      }
    } catch {
      setError("Gagal mengunduh arsip dari cloud.");
    } finally {
      setIsLoadingCloud(false);
    }
  };

  const handleDeleteArchive = async (filename: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmed = await showConfirmModal({
      title: "Hapus Arsip Cloud?",
      message: `Apakah Anda yakin ingin menghapus arsip "${filename}" secara permanen dari Cloud Storage?`,
      tone: "danger",
      confirmLabel: "Hapus Arsip",
    });
    if (!confirmed) return;

    setIsLoadingCloud(true);
    setLoadingMessage("Menghapus arsip...");

    try {
      await storageService.deleteArchive(filename);
      const list = await storageService.getArchivedList();
      setCloudArchives(
        list as {
          name: string;
          created_at: string;
          size: number;
          metadata?: ArchiveMetadata;
        }[],
      );

      if (
        archiveData &&
        sourceType === "CLOUD" &&
        archiveData.exam.code === filename.split("_")[0]
      ) {
        resetView();
      }
      showToast(`Arsip "${filename}" berhasil dihapus.`, "success");
    } catch (err) {
      console.error(err);
      await showAlertModal({
        title: "Gagal Menghapus Arsip",
        message: "Gagal menghapus arsip dari Cloud Storage.",
        tone: "danger",
      });
    } finally {
      setIsLoadingCloud(false);
    }
  };

  const handleUploadToCloud = async (dataToUpload?: ArchiveData) => {
    const currentData = dataToUpload || archiveData;
    if (!currentData) return;

    const confirmed = await showConfirmModal({
      title: "Unggah Arsip ke Cloud?",
      message: "Arsip ini akan diunggah ke Cloud Storage. Sistem akan mengoptimalkan ukuran gambar secara otomatis (Resize + WebP) agar hemat kuota.\n\nLanjutkan?",
      tone: "info",
      confirmLabel: "Unggah Sekarang",
    });
    if (!confirmed) return;

    setIsLoadingCloud(true);
    setLoadingMessage("Mengoptimalkan gambar...");

    try {
      const processHtmlString = async (html: string) => {
        if (!html || !html.includes("data:image")) return html;
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");
        const images = doc.getElementsByTagName("img");

        for (let i = 0; i < images.length; i++) {
          const img = images[i];
          const src = img.getAttribute("src");

          if (src && src.startsWith("data:image")) {
            try {
              const final = await compressImage(src, 0.7, 800);
              img.setAttribute("src", final);
            } catch (e) {
              console.warn("Image opt failed, using original", e);
            }
          }
        }
        return doc.body.innerHTML;
      };

      const optimizedExam = JSON.parse(
        JSON.stringify(currentData.exam),
      ) as Exam;
      const optQuestions = Array.isArray(optimizedExam.questions)
        ? optimizedExam.questions
        : [];
      for (let i = 0; i < optQuestions.length; i++) {
        const q = optQuestions[i];
        q.questionText = await processHtmlString(q.questionText);
        if (q.options) {
          for (let j = 0; j < q.options.length; j++) {
            q.options[j] = await processHtmlString(q.options[j]);
          }
        }
      }

      setLoadingMessage("Mengunggah ke Cloud...");
      const finalPayload = { ...currentData, exam: optimizedExam };
      const jsonString = JSON.stringify(finalPayload);
      const newFilename = await storageService.uploadArchive(
        optimizedExam.code,
        jsonString,
        {
          school: optimizedExam.authorSchool,
          subject: optimizedExam.config.subject,
          classLevel: optimizedExam.config.classLevel,
          examType: optimizedExam.config.examType,
          targetClasses: optimizedExam.config.targetClasses,
          date: optimizedExam.config.date,
          participantCount: currentData.results.length,
          authorId: optimizedExam.authorId,
        },
      );

      if (
        sourceType === "CLOUD" &&
        currentCloudFilename &&
        currentCloudFilename !== newFilename
      ) {
        try {
          await storageService.deleteArchive(currentCloudFilename);
        } catch (delErr) {
          console.warn("Failed to delete legacy archive on update", delErr);
        }
      }

      const list = await storageService.getArchivedList();
      setCloudArchives(
        list as {
          name: string;
          created_at: string;
          size: number;
          metadata?: ArchiveMetadata;
        }[],
      );

      setSourceType("CLOUD");
      setArchiveData(fixArchiveDataSorting(finalPayload, teacherProfile));
      setCurrentCloudFilename(newFilename);
      showToast(
        "Arsip lokal berhasil dioptimalkan dan disimpan ke Cloud Storage.",
        "success",
      );
    } catch (e) {
      console.error(e);
      await showAlertModal({
        title: "Gagal Mengunggah ke Cloud",
        message: "Gagal mengunggah arsip ke Cloud Storage.",
        tone: "danger",
      });
    } finally {
      setIsLoadingCloud(false);
    }
  };

  const handleReclaimArchive = async () => {
    if (!archiveData) return;
    const confirmed = await showConfirmModal({
      title: "Ambil Alih Arsip?",
      message: "Ambil alih arsip ini? Anda akan ditetapkan sebagai pemilik arsip ini dan statistik akan dicatat atas nama Anda.",
      tone: "warning",
      confirmLabel: "Ambil Alih",
    });
    if (!confirmed) return;

    setIsLoadingCloud(true);
    setLoadingMessage("Menyimpan ulang arsip...");

    try {
      const updatedExam: Exam = {
        ...archiveData.exam,
        authorId: teacherProfile.id,
        authorName: teacherProfile.fullName,
        authorSchool: teacherProfile.school || archiveData.exam.authorSchool,
      };

      const finalPayload = { ...archiveData, exam: updatedExam };
      const jsonString = JSON.stringify(finalPayload);

      const newFilename = await storageService.uploadArchive(
        updatedExam.code,
        jsonString,
        {
          school: updatedExam.authorSchool,
          subject: updatedExam.config.subject,
          classLevel: updatedExam.config.classLevel,
          examType: updatedExam.config.examType,
          targetClasses: updatedExam.config.targetClasses,
          date: updatedExam.config.date,
          participantCount: finalPayload.results.length,
          authorId: updatedExam.authorId,
        },
      );

      if (currentCloudFilename && currentCloudFilename !== newFilename) {
        try {
          await storageService.deleteArchive(currentCloudFilename);
        } catch (delErr) {
          console.warn(
            "Failed to delete legacy archive during reclaim",
            delErr,
          );
        }
      }

      try {
        await storageService.registerLegacyArchive(
          updatedExam,
          finalPayload.results,
        );
      } catch (err) {
        console.warn("Gagal mencatat statistik ulang:", err);
      }

      const list = await storageService.getArchivedList();
      setCloudArchives(
        list as {
          name: string;
          created_at: string;
          size: number;
          metadata?: ArchiveMetadata;
        }[],
      );

      setSourceType("CLOUD");
      setArchiveData(fixArchiveDataSorting(finalPayload, teacherProfile));
      setCurrentCloudFilename(newFilename);
      showToast("Arsip berhasil diperbarui dan kini menjadi milik Anda.", "success");
    } catch (e) {
      console.error(e);
      await showAlertModal({
        title: "Gagal Mengambil Alih Arsip",
        message: "Gagal mengambil alih arsip.",
        tone: "danger",
      });
    } finally {
      setIsLoadingCloud(false);
    }
  };

  const resetView = () => {
    setArchiveData(null);
    setError("");
    setFixMessage("");
    setSourceType(null);
    storageService
      .getArchivedList()
      .then(setCloudArchives)
      .catch(() => {});
  };

  const handlePrint = () => {
    const isDark = document.documentElement.classList.contains("dark");
    if (isDark) {
      document.documentElement.classList.remove("dark");
      document.documentElement.style.colorScheme = "light";
    }
    setTimeout(() => {
      window.print();
      if (isDark) {
        document.documentElement.classList.add("dark");
        document.documentElement.style.colorScheme = "dark";
      }
    }, 100);
  };

  const handleDownloadQuestionsPDF = () => {
    if (!archiveData) return;
    setIsPrintModalOpen(true);
  };

  const handleDownloadExcel = async () => {
    if (!archiveData) return;
    const { downloadArchiveExcel } = await import("./archive/archiveExcelExporter");
    downloadArchiveExcel(archiveData.exam, archiveData.results);
  };

  const handleUpdateKey = async (qId: string, newKey: string) => {
    if (!archiveData) return;

    const confirmed = await showConfirmModal({
      title: "Ganti Kunci Jawaban?",
      message: "Apakah Anda yakin ingin mengganti kunci jawaban soal ini?\n\nSemua jawaban siswa akan diperiksa ulang dan nilai rapor siswa akan di-recalculasi secara real-time.",
      tone: "warning",
      confirmLabel: "Ganti Kunci",
    });
    if (!confirmed) return;

    const updatedQuestions = archiveData.exam.questions.map((q) => {
      if (q.id === qId) {
        if (q.questionType === "TRUE_FALSE") {
          try {
            return {
              ...q,
              trueFalseRows: JSON.parse(newKey),
              correctAnswer: newKey,
            };
          } catch {
            return { ...q, correctAnswer: newKey };
          }
        } else if (q.questionType === "MATCHING") {
          try {
            return {
              ...q,
              matchingPairs: JSON.parse(newKey),
              correctAnswer: newKey,
            };
          } catch {
            return { ...q, correctAnswer: newKey };
          }
        } else {
          return { ...q, correctAnswer: newKey };
        }
      }
      return q;
    });

    const updatedExam: Exam = {
      ...archiveData.exam,
      questions: updatedQuestions,
    };

    const updatedResults = archiveData.results.map((r) => {
      const stats = getCalculatedStats(r, updatedExam);
      return {
        ...r,
        score: stats.score,
        correctAnswers: stats.correct,
        totalQuestions:
          (stats.empty || 0) + (stats.wrong || 0) + (stats.correct || 0),
      };
    });

    const finalArchiveData: ArchiveData = {
      ...archiveData,
      exam: updatedExam,
      results: updatedResults,
    };

    setArchiveData(finalArchiveData);
    showToast(
      "Kunci jawaban berhasil diubah dan nilai siswa otomatis terkalibrasi ulang.",
      "success",
    );

    if (sourceType === "CLOUD" && currentCloudFilename) {
      setIsLoadingCloud(true);
      setLoadingMessage("Menyinkronkan perbaikan kunci ke Cloud...");
      try {
        const jsonString = JSON.stringify(finalArchiveData);
        const newFilename = await storageService.uploadArchive(
          updatedExam.code,
          jsonString,
          {
            school: updatedExam.authorSchool,
            subject: updatedExam.config.subject,
            classLevel: updatedExam.config.classLevel,
            examType: updatedExam.config.examType,
            targetClasses: updatedExam.config.targetClasses,
            date: updatedExam.config.date,
            participantCount: updatedResults.length,
            authorId: updatedExam.authorId,
          },
        );

        if (currentCloudFilename && currentCloudFilename !== newFilename) {
          try {
            await storageService.deleteArchive(currentCloudFilename);
          } catch (delErr) {
            console.warn(
              "Failed to delete old archive during update key",
              delErr,
            );
          }
        }
        setCurrentCloudFilename(newFilename);

        try {
          await storageService.registerLegacyArchive(
            updatedExam,
            updatedResults,
          );
        } catch (err) {
          console.warn("Gagal mencatat statistik ulang:", err);
        }

        const list = await storageService.getArchivedList();
        setCloudArchives(
          list as {
            name: string;
            created_at: string;
            size: number;
            metadata?: ArchiveMetadata;
          }[],
        );
      } catch (err) {
        console.warn("Cloud sync error during key modification", err);
      } finally {
        setIsLoadingCloud(false);
      }
    }
  };

  const checkIsNoAuthor = () => {
    if (!archiveData) return false;
    const fileHasNoAuthor =
      !archiveData.exam.authorId ||
      String(archiveData.exam.authorId).trim() === "" ||
      String(archiveData.exam.authorId) === "undefined" ||
      String(archiveData.exam.authorId) === "null";
    if (fileHasNoAuthor) return true;

    if (sourceType === "CLOUD" && currentCloudFilename) {
      const match = cloudArchives.find((f) => f.name === currentCloudFilename);
      if (match && match.metadata) {
        const mdId = match.metadata.authorId;
        const metadataHasNoAuthor =
          !mdId ||
          String(mdId).trim() === "" ||
          String(mdId) === "undefined" ||
          String(mdId) === "null";
        if (metadataHasNoAuthor) return true;
      }
    }
    return false;
  };

  const syncArchiveToCloud = async (
    updatedArchive: ArchiveData,
    options?: { registerStats?: boolean },
  ): Promise<boolean> => {
    if (!updatedArchive?.exam) return false;
    setIsLoadingCloud(true);
    setLoadingMessage("Menyimpan perbaikan arsip ke Cloud...");
    try {
      const normalized = fixArchiveDataSorting(updatedArchive, teacherProfile);
      const jsonString = JSON.stringify(normalized);
      const newFilename = await storageService.uploadArchive(
        normalized.exam.code,
        jsonString,
        {
          school: normalized.exam.authorSchool,
          subject: normalized.exam.config.subject,
          classLevel: normalized.exam.config.classLevel,
          examType: normalized.exam.config.examType,
          targetClasses: normalized.exam.config.targetClasses,
          date: normalized.exam.config.date,
          participantCount: normalized.results.length,
          authorId: normalized.exam.authorId,
          hasAiAnalysis: Boolean(
            normalized.ai_analyses && Object.keys(normalized.ai_analyses).length > 0,
          ),
        },
      );

      if (currentCloudFilename && currentCloudFilename !== newFilename) {
        try {
          await storageService.deleteArchive(currentCloudFilename);
        } catch (delErr) {
          console.warn("Failed to delete previous archive on sync", delErr);
        }
      }

      if (options?.registerStats && hasScorableExamQuestions(normalized.exam.questions)) {
        try {
          await storageService.registerLegacyArchive(
            normalized.exam,
            normalized.results,
          );
        } catch (regErr) {
          console.warn("Failed to update archive summary statistics:", regErr);
        }
      }

      const list = await storageService.getArchivedList();
      setCloudArchives(
        list as {
          name: string;
          created_at: string;
          size: number;
          metadata?: ArchiveMetadata;
        }[],
      );
      setSourceType("CLOUD");
      setCurrentCloudFilename(newFilename);
      setArchiveData(normalized);
      showToast("Perbaikan arsip berhasil disimpan ke Cloud Storage.", "success");
      return true;
    } catch (err) {
      console.error("Failed to sync recovered archive to cloud:", err);
      await showAlertModal({
        title: "Gagal Menyimpan ke Cloud",
        message: "Terjadi kesalahan saat menyimpan perbaikan arsip ke Cloud Storage.",
        tone: "danger",
      });
      return false;
    } finally {
      setIsLoadingCloud(false);
    }
  };

  return {
    cloudArchives,
    archiveData,
    sourceType,
    currentCloudFilename,
    isLoadingCloud,
    loadingMessage,
    selectedClass,
    activeTab,
    error,
    fixMessage,
    selectedSchool,
    expandedStudent,
    userRole,
    showEditMetadata,
    setCloudArchives,
    setArchiveData,
    setSourceType,
    setCurrentCloudFilename,
    setIsLoadingCloud,
    setLoadingMessage,
    setSelectedClass,
    setActiveTab,
    setError,
    setFixMessage,
    setSelectedSchool,
    setExpandedStudent,
    setUserRole,
    setShowEditMetadata,
    loadCloudList,
    loadFromCloud,
    handleDeleteArchive,
    handleUploadToCloud,
    handleReclaimArchive,
    syncArchiveToCloud,
    resetView,
    handlePrint,
    handleDownloadQuestionsPDF,
    isPrintModalOpen,
    setIsPrintModalOpen,
    handleDownloadExcel,
    handleUpdateKey,
    checkIsNoAuthor,
  };
};
