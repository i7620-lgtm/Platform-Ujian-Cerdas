import { describe, expect, it } from "vitest";
import {
  buildExternalAiPrompt,
  type ExternalAiPromptConfig,
} from "../components/teacher/views/externalAiPromptBuilder";
import { validateAndReflectQuestions } from "../services/aiPersonaAimEngine";
import type { Question } from "../types";

const baseConfig: ExternalAiPromptConfig = {
  standard: "kurikulum_merdeka",
  subject: "Matematika",
  gradeClass: "Kelas 6 SD (Fase C)",
  topic: "Bangun Ruang Gabungan",
  count: 5,
  questionTypes: ["Pilihan Ganda"],
  cognitiveFramework: "TKA",
  cognitiveLevels: ["Level 2 - Penerapan"],
  kisiKisi: "",
  includeVisuals: true,
  enableVisual2d: true,
  enableAnimatedSvg: false,
  enableVisual3d: false,
  enableAnimated3d: false,
  includeAudioVideo: false,
  enableScoreWeighting: true,
};

describe("buildExternalAiPrompt — Visual 2D & 3D animation toggles", () => {
  it("emits static 3D instructions when Visual 3D is active and Animasikan 3D is inactive", () => {
    const prompt = buildExternalAiPrompt({
      ...baseConfig,
      enableVisual3d: true,
      enableAnimated3d: false,
    });

    expect(prompt).toContain("Visual 3D Three.js (AKTIF) | Animasikan 3D (NONAKTIF)");
    expect(prompt).toContain("SKEMA JSON THREE.JS MODE STATIS — TANPA ANIMASI");
    expect(prompt).toContain('"autoRotate": false');
    expect(prompt).toContain('JANGAN menyertakan properti `"animation"`');
    expect(prompt).not.toContain('"autoRotate": true');
  });

  it("emits animated 3D instructions when both Visual 3D and Animasikan 3D are active", () => {
    const prompt = buildExternalAiPrompt({
      ...baseConfig,
      enableVisual3d: true,
      enableAnimated3d: true,
    });

    expect(prompt).toContain("Visual 3D Three.js (AKTIF) | Animasikan 3D (AKTIF)");
    expect(prompt).toContain("SKEMA JSON THREE.JS + ANIMASI 3D AKTIF");
    expect(prompt).toContain("Aturan Animasi 3D Aktif:");
    expect(prompt).toContain('"autoRotate": true');
    expect(prompt).toContain('"animation": { "type": "rotate_y", "speed": 0.5 }');
  });

  it("does not emit 3D schema or Animasikan 3D status when Visual 3D is off", () => {
    const prompt = buildExternalAiPrompt({
      ...baseConfig,
      enableVisual3d: false,
      enableAnimated3d: true,
    });

    expect(prompt).toContain("Visual 3D Three.js (NONAKTIF)");
    expect(prompt).not.toContain("Animasikan 3D");
    expect(prompt).not.toContain("ATURAN VISUAL 3D INTERAKTIF");
  });

  it("reflects Visual 2D animation toggle in prompt summary and SMIL rules", () => {
    const static2d = buildExternalAiPrompt({
      ...baseConfig,
      enableVisual2d: true,
      enableAnimatedSvg: false,
    });
    expect(static2d).toContain("Visual 2D SVG (AKTIF) | Animasikan 2D / SMIL (NONAKTIF)");
    expect(static2d).toContain("2D statis");

    const animated2d = buildExternalAiPrompt({
      ...baseConfig,
      enableVisual2d: true,
      enableAnimatedSvg: true,
    });
    expect(animated2d).toContain("Visual 2D SVG (AKTIF) | Animasikan 2D / SMIL (AKTIF)");
    expect(animated2d).toContain("ANIMASI BERGERAK SVG (SMIL NATIVE TERVERIFIKASI — AKTIF)");
  });
});

describe("validateAndReflectQuestions — QuestionType normalization & MULTIPLE_CHOICE key reflection", () => {
  it("infers and maps legacy Indonesian questionType strings to canonical QuestionType enum values", () => {
    const rawQuestions = [
      { id: "", questionText: "Ibu kota RI?", options: ["A. Bandung", "B. Jakarta"], correctAnswer: "B" },
      { id: "q2", questionText: "Pilih benar/salah", questionType: "Benar / Salah" as any, trueFalseRows: [{ text: "2+2=4", answer: true }] },
      { id: "q3", questionText: "Jodohkan", questionType: "Menjodohkan" as any, matchingPairs: [{ left: "Kucing", right: "Mamalia" }] },
      { id: "q4", questionText: "Jelaskan fotosintesis", questionType: "Esai" as any },
      { id: "q5", questionText: "Pilih dua", questionType: "Pilihan Ganda Kompleks" as any, options: ["Satu", "Dua", "Tiga"] },
    ] as Question[];

    const result = validateAndReflectQuestions(rawQuestions);
    expect(result.map((q) => q.questionType)).toEqual([
      "MULTIPLE_CHOICE",
      "TRUE_FALSE",
      "MATCHING",
      "ESSAY",
      "COMPLEX_MULTIPLE_CHOICE",
    ]);
    expect(result[0].options).toEqual(["Bandung", "Jakarta"]);
    expect(result[0].correctAnswer).toBe("Jakarta");
  });

  it("reflects letter keys for MULTIPLE_CHOICE without misclassifying option words starting with A-E", () => {
    const result = validateAndReflectQuestions([
      {
        id: "q-air",
        questionText: "Zat cair pada suhu ruang adalah...",
        questionType: "MULTIPLE_CHOICE",
        options: ["Tanah", "Batu", "Air", "Kayu"],
        correctAnswer: "Air",
      },
      {
        id: "q-prefixed",
        questionText: "Hasil 6 x 2 adalah...",
        questionType: "Pilihan Ganda" as any,
        options: ["10 cm", "12 cm", "14 cm", "16 cm"],
        correctAnswer: "B. 12 cm",
      },
    ]);

    expect(result[0].correctAnswer).toBe("Air");
    expect(result[1].questionType).toBe("MULTIPLE_CHOICE");
    expect(result[1].correctAnswer).toBe("12 cm");
  });
});
