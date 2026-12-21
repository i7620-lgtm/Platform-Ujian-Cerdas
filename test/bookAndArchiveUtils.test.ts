import { describe, expect, it, beforeEach } from "vitest";
import {
  getFormattedAnswerText,
  isLongQuestion,
  normalizeQuestion,
} from "../components/teacher/bookHelpers";
import {
  sanitizeAiReportContent,
  stripHtmlToPlainText,
} from "../components/teacher/archive/archivePromptBuilder";
import {
  buildMediaUsageKey,
  clearExamMediaPlayCounts,
  commitMediaPlayCompleted,
  initMediaPlayUsage,
  markMediaSessionStarted,
  readSettledMediaPlayUsage,
} from "../utils/mediaPlayLimit";
import { detectInAppBrowser } from "../utils/platformUtils";
import { webglContextCoordinator } from "../utils/webglContextCoordinator";
import { generateDeterministicDiagnosticReport } from "../services/diagnosticReportGenerator";

describe("Book Helpers, Archive Text Cleaners, Media Limit & WebGL Coordinator", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("normalizes questions, validates scene3d, and detects long questions", () => {
    const normalized = normalizeQuestion({
      id: 123,
      question_text: "<p>Hitung volume kubus berikut</p>",
      question_type: "multiple-choice",
      options: ["8", "27", "64", "125"],
      correct_answer: "1",
      image_url: "https://evil.example.com/blocked.png",
      scene_3d: {
        title: "Kubus Satuan",
        objects: [{ type: "box", dimensions: { width: 3, height: 3, depth: 3 } }],
      },
    });

    expect(normalized.id).toBe("123");
    expect(normalized.questionType).toBe("MULTIPLE_CHOICE");
    expect(normalized.imageUrl).toBe("");
    expect(normalized.scene3d?.objects).toHaveLength(1);
    expect(getFormattedAnswerText(normalized)).toBe("B");

    expect(
      isLongQuestion({
        questionText: "a".repeat(260),
        scene3d: normalized.scene3d,
        chartData: { type: "bar" },
      }),
    ).toBe(true);
    expect(isLongQuestion({ questionText: "Singkat?", options: ["A", "B"] })).toBe(false);
  });

  it("cleans HTML/SVG and JSON arrays cleanly for prompts and AI reports", () => {
    const rawPromptHtml =
      '["<p>Perhatikan gambar:<svg viewBox=\\"0 0 10 10\\"><circle cx=\\"5\\" cy=\\"5\\" r=\\"2\\"/></svg>&amp; pilih jawaban!</p>"]';
    const plain = stripHtmlToPlainText(rawPromptHtml);
    expect(plain).toContain("[Diagram Visual 2D]");
    expect(plain).toContain("& pilih jawaban!");
    expect(plain).not.toContain("<svg");

    const report = sanitizeAiReportContent("<p>Skor &lt; 60% butuh remedial</p><div>[\"Perlu Bimbingan\"]</div>");
    expect(report).toContain("Skor < 60% butuh remedial");
    expect(report).toContain("Perlu Bimbingan");
  });

  it("tracks media play quota across interruptions and clears per student", () => {
    const key = buildMediaUsageKey("EXM1", "S1", "Q1", "audio");

    expect(initMediaPlayUsage(key, 2)).toEqual({ used: 0, active: false });
    expect(markMediaSessionStarted(key, 2)).toEqual({ used: 0, active: true });

    // Simulasikan refresh/interupsi saat audio masih berjalan -> readSettled menghitung 1x terpakai
    expect(readSettledMediaPlayUsage(key, 2)).toEqual({ used: 1, active: false });
    expect(initMediaPlayUsage(key, 2)).toEqual({ used: 1, active: false });

    // Sesi putar ke-2 selesai normal
    expect(markMediaSessionStarted(key, 2)).toEqual({ used: 1, active: true });
    expect(commitMediaPlayCompleted(key, 2)).toEqual({ used: 2, active: false });

    // Kuota habis -> tidak boleh memulai lagi
    expect(markMediaSessionStarted(key, 2)).toEqual({ used: 2, active: false });

    clearExamMediaPlayCounts("EXM1", "S1");
    expect(initMediaPlayUsage(key, 2)).toEqual({ used: 0, active: false });
  });

  it("coordinates WebGL context slots by visibility, distance, and fullscreen priority", async () => {
    const states: Record<string, boolean> = {};
    const unsubA = webglContextCoordinator.register("card-a", (granted) => {
      states["card-a"] = granted;
    });
    const unsubB = webglContextCoordinator.register("card-b", (granted) => {
      states["card-b"] = granted;
    });
    const unsubC = webglContextCoordinator.register("card-c", (granted) => {
      states["card-c"] = granted;
    });

    webglContextCoordinator.updateCandidate("card-a", { inViewport: true, centerDistance: 300 });
    webglContextCoordinator.updateCandidate("card-b", { inViewport: true, centerDistance: 40 });
    await Promise.resolve();
    expect(states["card-b"]).toBe(true);

    // Saat ada fullscreen, hanya slot fullscreen yang aktif dan slot sebelumnya dicabut
    webglContextCoordinator.updateCandidate("card-c", {
      inViewport: true,
      centerDistance: 20,
      isFullscreen: true,
    });
    await Promise.resolve();

    expect(states["card-c"]).toBe(true);
    expect(states["card-b"]).toBe(false);
    expect(Boolean(states["card-a"])).toBe(false);

    unsubA();
    unsubB();
    unsubC();
  });

  it("detects restricted in-app browsers from userAgent", () => {
    const originalUa = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 WhatsApp/2.24.1",
      configurable: true,
    });
    expect(detectInAppBrowser()).toEqual({ isInApp: true, appName: "WhatsApp" });

    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 Chrome/120.0",
      configurable: true,
    });
    expect(detectInAppBrowser()).toEqual({ isInApp: false, appName: null });

    Object.defineProperty(navigator, "userAgent", {
      value: originalUa,
      configurable: true,
    });
  });

  it("parses macro JSON, nested tier_distribution objects, and critical questions in diagnosticReportGenerator", () => {
    const prompt = `
      INPUT DATA MAKRO & SEBARAN JENJANG (JSON):
      ${JSON.stringify([
        {
          school: "SDN 2 Padangsambian",
          class: "Kelas 6A",
          subject: "Matematika",
          avg: 62,
          highest_score: 95,
          lowest_score: 30,
          participants: 24,
          passing_rate: 58,
          tier_distribution: {
            perlu_bimbingan: { tier: "Perlu Bimbingan", count: 5, students: ["Andi", "Budi"] },
            dasar: { tier: "Dasar", count: 6, students: ["Citra"] },
            cakap: { tier: "Cakap", count: 8, students: ["Dewi"] },
            mahir: { tier: "Mahir", count: 5, students: ["Eka"] },
          },
          critical_questions_summary: [{ soal: "soal nomor 4", kebenaran: "25%" }],
        },
      ])}

      DAFTAR BUTIR SOAL TERPILIH & KRITIS (JSON):
      ${JSON.stringify([
        {
          nomor: 4,
          teks_soal: "[Gambar] Hitung volume bangun ruang kubus berikut",
          kisi_kisi: "Volume Bangun Ruang",
          tingkat_kebenaran: "25%",
          pengecoh_dominan: "Opsi B (50%)",
          kritis: true,
        },
      ])}

      TASK:
      Buat laporan diagnostik.
    `;

    const report = generateDeterministicDiagnosticReport(prompt);
    expect(report).toContain("SDN 2 Padangsambian (Kelas 6A)");
    expect(report).toContain("Total Peserta Asesmen**: 24 Siswa");
    expect(report).toContain("Rata-Rata Nilai Kelas**: **62** (Rentang Nilai: 30 s.d. 95)");
    expect(report).toContain("Perlu Bimbingan (Nilai 0 - 54)**: **5 Siswa**");
    expect(report).toContain("Dasar (Nilai 55 - 69)**: **6 Siswa**");
    expect(report).toContain("Cakap (Nilai 70 - 84)**: **8 Siswa**");
    expect(report).toContain("Mahir (Nilai 85 - 100)**: **5 Siswa**");
    expect(report).not.toContain("[object Object]");
    expect(report).toContain("### Soal Nomor 4 – Volume Bangun Ruang");
    expect(report).toContain("Opsi B (50%)");
  });
});

