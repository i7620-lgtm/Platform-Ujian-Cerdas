import { useState } from "react";
import type { Exam, TeacherProfile } from "../../types";
import { storageService } from "../../services/storage";
import { showAlertModal, showConfirmModal, showToast } from "../../stores/feedbackStore";
import {
  analyzeExamSubmissionDrainState,
  formatCountdownIndonesia,
} from "../../utils/syncQueueUtils";
import { hasValidExamQuestions } from "../../utils/questionValidation";

export const useArchiveExam = (
  teacherProfile: TeacherProfile,
  deleteExam: (code: string) => Promise<void>,
  onRefreshExams: (force?: boolean) => Promise<void>,
  setIsLoadingArchive: (loading: boolean) => void,
) => {
  const handleArchiveExam = async (exam: Exam) => {
    const isAuthor = !exam.authorId || exam.authorId === teacherProfile.id;
    const isCollaborator =
      exam.config.collaborators?.some(
        (c) => c.role === "editor" || c.role === "viewer",
      ) || false;
    const isAdmin =
      teacherProfile.accountType === "super_admin" ||
      teacherProfile.accountType === "admin_sekolah";

    if (!isAuthor && !isCollaborator && !isAdmin) {
      await showAlertModal({
        title: "Akses Ditolak",
        message: "Hanya guru pembuat soal asli atau kolaborator yang dapat melakukan finalisasi dan arsip ke penyimpanan cloud.",
        tone: "danger",
      });
      return;
    }

    setIsLoadingArchive(true);
    try {
      const fullExam = await storageService.ensureExamQuestions(exam);
      if (!hasValidExamQuestions(fullExam.questions)) {
        await showAlertModal({
          title: "Arsip Dibatalkan",
          message:
            "Data butir soal kosong atau gagal dimuat lengkap. Proses arsip dibatalkan agar data ujian dan hasil siswa di database SQL tetap dipertahankan.",
          tone: "danger",
        });
        return;
      }

      const currentResults = await storageService.getResults(
        fullExam.code,
        undefined,
      );

      // --- VALIDATION FOR ESSAY GRADING ---
      const essayQuestions = fullExam.questions.filter(
        (q) => q.questionType === "ESSAY",
      );
      if (essayQuestions.length > 0) {
        let ungradedCount = 0;
        for (const r of currentResults) {
          for (const q of essayQuestions) {
            const answer = r.answers[q.id];
            if (answer && !r.answers[`_grade_${q.id}`]) {
              ungradedCount++;
            }
          }
        }

        if (ungradedCount > 0) {
          await showAlertModal({
            title: "Koreksi Esai Belum Selesai",
            message: `Ditemukan ${ungradedCount} jawaban esai yang belum diperiksa.\n\nSilakan buka menu 'Lihat Hasil' dan berikan penilaian manual (Benar/Salah) untuk setiap jawaban esai siswa terlebih dahulu.`,
            tone: "warning",
          });
          setIsLoadingArchive(false);
          return;
        }
      }

      // --- POST-EXAM COOLING-DOWN / QUEUE DRAIN GUARD ---
      const drainState = analyzeExamSubmissionDrainState(fullExam, currentResults);
      if (drainState.shouldWarnBeforeExportOrArchive) {
        const countdown = drainState.coolingDownRemainingSec > 0
          ? formatCountdownIndonesia(Date.now() + drainState.coolingDownRemainingSec * 1000)
          : null;
        const pendingDesc =
          drainState.pendingCount > 0
            ? `Masih tercatat ${drainState.pendingCount} siswa berstatus belum final (perangkat mungkin masih mengirim jawaban akhir).`
            : "Ujian baru saja selesai sehingga perangkat siswa yang sempat antre mungkin masih mengirimkan jawaban terakhir ke server.";
        const waitHint = countdown
          ? `\n\nDisarankan menunggu sekitar ${countdown} lagi (masa jeda 1–3 menit) sebelum mengarsipkan dan menghapus data SQL aktif.`
          : "\n\nDisarankan menunggu 1–3 menit agar seluruh antrean perangkat tuntas dinilai sebelum diarsipkan.";

        const proceedDuringDrain = await showConfirmModal({
          title: "Antrean Pengumpulan Akhir Masih Aktif",
          message: `${pendingDesc}${waitHint}`,
          tone: "warning",
          confirmLabel: "Lanjutkan Arsip",
          cancelLabel: "Tunggu Sebentar",
        });
        if (!proceedDuringDrain) {
          setIsLoadingArchive(false);
          return;
        }
      }

      const confirmed = await showConfirmModal({
        title: "Konfirmasi Finalisasi & Arsip?",
        message: `Sistem akan:\n1. Menghitung & menyimpan statistik ke Database Pusat (Untuk Analisis).\n2. Memindahkan data detail ke Cloud Storage (Cold Data).\n3. Menghapus data detail dari Database SQL (Optimasi).\n\nPastikan proses selesai 100%.`,
        tone: "warning",
        confirmLabel: "Finalisasi & Arsip",
      });
      if (!confirmed) {
        setIsLoadingArchive(false);
        return;
      }

      const { backupUrl, sqlDeleted } = await storageService.performFullArchive(fullExam);

      if (!sqlDeleted) {
        await deleteExam(fullExam.code);
      } else {
        await onRefreshExams(true);
      }

      if (backupUrl) {
        const link = document.createElement("a");
        link.href = backupUrl;
        link.download = `BACKUP_LOCAL_${exam.config.subject.replace(/[^a-zA-Z0-9]/g, "_")}_${exam.code}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(backupUrl);
        await showAlertModal({
          title: "Arsip Cloud Gagal (Backup Lokal Tersimpan)",
          message: "Arsip Cloud gagal, namun Statistik telah tersimpan dan Backup Lokal telah diunduh.",
          tone: "warning",
        });
      } else {
        showToast("Ujian berhasil diarsipkan dan statistik tersimpan.", "success");
      }
    } catch (e: unknown) {
      console.error(e);
      await onRefreshExams(true).catch(() => {});
      await showAlertModal({
        title: "Gagal Memproses Arsip",
        message: "Gagal memproses arsip: " + (e instanceof Error ? e.message : String(e)),
        tone: "danger",
      });
    } finally {
      setIsLoadingArchive(false);
    }
  };

  return { handleArchiveExam };
};
