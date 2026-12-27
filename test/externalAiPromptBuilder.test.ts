import { describe, expect, it } from "vitest";
import {
  buildExternalAiPrompt,
  type ExternalAiPromptConfig,
} from "../components/teacher/views/externalAiPromptBuilder";
import {
  parseExternalAiOutput,
  stripDuplicateOptionsFromQuestionText,
  stripDuplicateStatementsFromQuestionText,
} from "../components/teacher/views/externalAiParser";
import {
  detectExplicitQuestionTypeMarker,
  ensureSpecialQuestionInstruction,
  hasQuestionTypeInstruction,
  stripExplicitQuestionTypeMarkers,
} from "../utils/questionTypeInstruction";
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

describe("Special question-type markers & instructions (prompt + importer)", () => {
  it("teaches external AI explicit instruction text for all selected special question types", () => {
    const prompt = buildExternalAiPrompt({
      ...baseConfig,
      questionTypes: [
        "Pilihan Ganda",
        "Pilihan Ganda Kompleks",
        "Benar/Salah",
        "Menjodohkan",
        "Isian Singkat",
        "Esai",
        "Kuisioner",
      ],
    });

    expect(prompt).toContain("ATURAN PENANDAAN & TEKS KHUSUS TIAP BENTUK SOAL");
    expect(prompt).toContain("<i>(Pilih lebih dari satu jawaban yang benar)</i>");
    expect(prompt).toContain("<i>(Tentukan Benar atau Salah untuk setiap pernyataan)</i>");
    expect(prompt).toContain("<i>(Pasangkan setiap pernyataan di kiri dengan jawaban yang tepat di kanan)</i>");
    expect(prompt).toContain("<i>(Tuliskan jawaban singkat yang tepat)</i>");
    expect(prompt).toContain("<i>(Jawablah dengan uraian yang jelas dan lengkap)</i>");
    expect(prompt).toContain("<i>(Tidak ada jawaban benar atau salah — pilih sesuai pendapat Anda)</i>");
    expect(prompt).toContain('JANGAN menambahkan teks seperti "pilih lebih dari satu jawaban"');
  });

  it("detects and strips explicit bracket tags while preserving visual/audio stimulus markers", () => {
    expect(detectExplicitQuestionTypeMarker("[PGK] Amati tabel berikut!")).toBe("COMPLEX_MULTIPLE_CHOICE");
    expect(detectExplicitQuestionTypeMarker("[BENAR/SALAH] Tentukan pernyataan")).toBe("TRUE_FALSE");
    expect(detectExplicitQuestionTypeMarker("[MENJODOHKAN] Pasangkan item")).toBe("MATCHING");
    expect(detectExplicitQuestionTypeMarker("[ISIAN SINGKAT] Hasil 3+4 =")).toBe("FILL_IN_THE_BLANK");
    expect(detectExplicitQuestionTypeMarker("[ESAI] Jelaskan")).toBe("ESSAY");
    expect(detectExplicitQuestionTypeMarker("[KUISIONER] Pendapat Anda")).toBe("QUESTIONNAIRE");
    expect(detectExplicitQuestionTypeMarker("[INFO] Baca teks berikut")).toBe("INFO");
    expect(detectExplicitQuestionTypeMarker("[STIMULUS] [AUDIO_STIMULUS]")).toBeNull();

    expect(stripExplicitQuestionTypeMarkers("[PGK] Amati gambar! [STIMULUS]")).toBe(
      "Amati gambar! [STIMULUS]",
    );
  });

  it("auto-adds special instruction text on import without duplicating existing cues or touching single PG", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Ibu kota Provinsi Bali adalah?",
        options: ["Denpasar", "Surabaya", "Bandung", "Medan"],
        correctAnswer: "A",
      },
      {
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "[PGK] Manakah bilangan prima berikut?",
        options: ["2", "3", "4", "6"],
        correctAnswer: "A,B",
      },
      {
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Pilih yang merupakan mamalia.\n\n<i>(Pilih lebih dari satu jawaban yang benar)</i>",
        options: ["Paus", "Kelelawar", "Hiu", "Katak"],
        correctAnswer: "A,B",
      },
      {
        questionType: "TRUE_FALSE",
        questionText: "Evaluasi klaim berikut!",
        categoryLabels: ["Sesuai", "Tidak Sesuai"],
        trueFalseRows: [{ text: "Air mendidih pada 100°C", answer: true }],
      },
      {
        questionType: "MATCHING",
        questionText: "Cocokkan negara dan ibu kotanya!",
        matchingPairs: [{ left: "Indonesia", right: "Jakarta" }],
      },
      {
        questionType: "FILL_IN_THE_BLANK",
        questionText: "Hasil dari 12 × 5 adalah ...",
        correctAnswer: "60",
      },
      {
        questionType: "ESSAY",
        questionText: "Mengapa kita harus menghemat air bersih?",
      },
      {
        questionType: "QUESTIONNAIRE",
        questionText: "Seberapa nyaman Anda belajar materi ini?",
      },
    ]);

    const parsed = parseExternalAiOutput(raw, [
      "Pilihan Ganda",
      "Pilihan Ganda Kompleks",
      "Benar/Salah",
      "Menjodohkan",
      "Isian Singkat",
      "Esai",
      "Kuisioner",
    ]);

    expect(parsed.success).toBe(true);
    expect(parsed.questions).toHaveLength(8);

    // Single PG must not receive multi-answer text
    expect(parsed.questions[0].questionText).not.toMatch(/lebih dari satu/i);

    // PGK with [PGK] stripped and cue added cleanly
    expect(parsed.questions[1].questionText).not.toContain("[PGK]");
    expect(parsed.questions[1].questionText).toContain("<i>(Pilih lebih dari satu jawaban yang benar)</i>");

    // PGK with existing cue must not duplicate it
    const occurrences =
      parsed.questions[2].questionText.match(/pilih lebih dari satu jawaban yang benar/gi) || [];
    expect(occurrences).toHaveLength(1);

    // TRUE_FALSE custom categoryLabels reflected in instruction
    expect(parsed.questions[3].questionText).toContain(
      "<i>(Tentukan Sesuai atau Tidak Sesuai untuk setiap pernyataan)</i>",
    );

    // MATCHING, FILL_IN_THE_BLANK, ESSAY, QUESTIONNAIRE
    expect(parsed.questions[4].questionText).toContain(
      "<i>(Pasangkan setiap pernyataan di kiri dengan jawaban yang tepat di kanan)</i>",
    );
    expect(parsed.questions[5].questionText).toContain(
      "<i>(Tuliskan jawaban singkat yang tepat)</i>",
    );
    expect(parsed.questions[6].questionText).toContain(
      "<i>(Jawablah dengan uraian yang jelas dan lengkap)</i>",
    );
    expect(parsed.questions[7].questionText).toContain(
      "<i>(Tidak ada jawaban benar atau salah — pilih sesuai pendapat Anda)</i>",
    );
  });

  it("promotes PGK when AI omits questionType or provides explicit multi-answer instruction with questionInstruction field", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Pilihlah dua pernyataan yang tepat tentang segitiga.",
        questionInstruction: "Pilih lebih dari satu jawaban yang benar",
        options: ["Memiliki 3 sisi", "Jumlah sudut 180°", "Memiliki 4 sisi", "Sudut total 360°"],
        correctAnswer: "A,B",
      },
    ]);

    const parsed = parseExternalAiOutput(raw, ["Pilihan Ganda", "Pilihan Ganda Kompleks"]);
    expect(parsed.success).toBe(true);
    expect(parsed.questions[0].questionType).toBe("COMPLEX_MULTIPLE_CHOICE");
    expect(hasQuestionTypeInstruction(parsed.questions[0].questionText, "COMPLEX_MULTIPLE_CHOICE")).toBe(true);

    // Direct helper check: explicit multi-answer custom instruction stays crisp without redundant suffix
    const customMulti = ensureSpecialQuestionInstruction("Sebutkan dua sifat cahaya.", "COMPLEX_MULTIPLE_CHOICE", {
      customInstruction: "Pilih tepat 2 jawaban",
    });
    expect(customMulti).toContain("<i>(Pilih tepat 2 jawaban)</i>");

    // Neutral custom instruction still gets the PGK multi-answer cue appended
    const customNeutral = ensureSpecialQuestionInstruction("Sebutkan dua sifat cahaya.", "COMPLEX_MULTIPLE_CHOICE", {
      customInstruction: "Perhatikan tabel dengan teliti",
    });
    expect(customNeutral).toContain("<i>(Perhatikan tabel dengan teliti — Pilih lebih dari satu jawaban yang benar)</i>");
  });

  it("does not misclassify single-key PG prose mentioning 'lebih dari satu' or text keys as PGK", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Dalam musyawarah tersebut, siswa boleh mengusulkan lebih dari satu kegiatan. Apa tujuan utamanya?",
        options: ["Mencapai mufakat", "Menang sendiri", "Menunda keputusan", "Menghindari diskusi"],
        correctAnswer: "A",
      },
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Ibu kota Indonesia adalah...",
        options: ["Bandung", "Jakarta", "Medan", "Surabaya"],
        correctAnswer: "Jakarta",
      },
    ]);

    const parsed = parseExternalAiOutput(raw, ["Pilihan Ganda", "Pilihan Ganda Kompleks"]);
    expect(parsed.success).toBe(true);
    expect(parsed.questions[0].questionType).toBe("MULTIPLE_CHOICE");
    expect(parsed.questions[0].correctAnswer).toBe("A");
    expect(parsed.questions[1].questionType).toBe("MULTIPLE_CHOICE");
    expect(parsed.questions[1].correctAnswer).toBe("Jakarta");
  });

  it("never downgrades a multi-key COMPLEX_MULTIPLE_CHOICE question to MULTIPLE_CHOICE", () => {
    const raw = JSON.stringify([
      {
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Pilih bilangan genap!",
        options: ["2", "3", "4", "5"],
        correctAnswer: "A,C",
      },
      {
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Pilih bilangan ganjil!",
        options: ["1", "2", "3", "4"],
        correctAnswer: "AC",
      },
    ]);

    const parsed = parseExternalAiOutput(raw, ["Pilihan Ganda"]);
    expect(parsed.success).toBe(true);
    expect(parsed.questions[0].questionType).toBe("COMPLEX_MULTIPLE_CHOICE");
    expect(parsed.questions[1].questionType).toBe("COMPLEX_MULTIPLE_CHOICE");
  });

  it("strips [PGK] markers inside HTML <p> tags without leaving orphan closing tags", () => {
    expect(stripExplicitQuestionTypeMarkers("<p>[PGK] Pilih bilangan genap!</p>")).toBe(
      "<p>Pilih bilangan genap!</p>",
    );
    expect(stripExplicitQuestionTypeMarkers("<p>[PGK] - Pilih bilangan genap!</p>")).toBe(
      "<p>Pilih bilangan genap!</p>",
    );
    expect(stripExplicitQuestionTypeMarkers("<p>[PGK]</p><p>Pilih bilangan genap!</p>")).toBe(
      "<p>Pilih bilangan genap!</p>",
    );

    const ensured = ensureSpecialQuestionInstruction(
      "<p>[PGK] Pilih bilangan genap!</p>",
      "COMPLEX_MULTIPLE_CHOICE",
    );
    expect(ensured).toContain("<p>Pilih bilangan genap!</p>");
    expect(ensured).toContain("<i>(Pilih lebih dari satu jawaban yang benar)</i>");
  });

  it("preserves inline A./B. and 1./2. prose while still stripping appended duplicate blocks", () => {
    const inlineOpt = "Bandingkan A. 10 dan B. 20 untuk menentukan nilai terbesar.";
    expect(stripDuplicateOptionsFromQuestionText(inlineOpt, ["10", "20", "30", "40"])).toBe(inlineOpt);

    const dupOpt = "Ibu kota Indonesia adalah?\nA. Bandung\nB. Jakarta\nC. Medan\nD. Surabaya";
    expect(stripDuplicateOptionsFromQuestionText(dupOpt, ["Bandung", "Jakarta", "Medan", "Surabaya"])).toBe(
      "Ibu kota Indonesia adalah?",
    );

    const inlineOptAfterQ = "Ibu kota Indonesia adalah? A. Bandung B. Jakarta C. Medan D. Surabaya";
    expect(
      stripDuplicateOptionsFromQuestionText(inlineOptAfterQ, ["Bandung", "Jakarta", "Medan", "Surabaya"]),
    ).toBe("Ibu kota Indonesia adalah?");

    const inlineTf =
      "Pada percobaan 1. air dipanaskan dan percobaan 2. air didinginkan, pernyataan berikut benar atau salah?";
    expect(
      stripDuplicateStatementsFromQuestionText(inlineTf, [
        { text: "Air memuai saat dipanaskan" },
        { text: "Air menguap saat didinginkan" },
      ]),
    ).toBe(inlineTf);

    const dupTf =
      "Tentukan benar atau salah:\n1. Air memuai saat dipanaskan\n2. Air menguap saat didinginkan";
    expect(
      stripDuplicateStatementsFromQuestionText(dupTf, [
        { text: "Air memuai saat dipanaskan" },
        { text: "Air menguap saat didinginkan" },
      ]),
    ).toBe("Tentukan benar atau salah:");
  });

  it("handles Indonesian decimal commas, <br/>-separated HTML duplicates, prose rules, and bold [PGK] tags cleanly", () => {
    // 1. Indonesian decimal comma "1,5" must stay MULTIPLE_CHOICE and auto-correct PGK single option
    const decimalRaw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Hasil dari 3 : 2 adalah...",
        options: ["1,2", "1,5", "2,0", "2,5"],
        correctAnswer: "1,5",
      },
      {
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Berapakah 3 dibagi 2?",
        options: ["1,2", "1,5", "2,0", "2,5"],
        correctAnswer: "1,5",
      },
    ]);
    const decimalParsed = parseExternalAiOutput(decimalRaw, ["Pilihan Ganda", "Pilihan Ganda Kompleks"]);
    expect(decimalParsed.success).toBe(true);
    expect(decimalParsed.questions[0].questionType).toBe("MULTIPLE_CHOICE");
    expect(decimalParsed.questions[0].correctAnswer).toBe("1,5");

    const decimalSingleOnly = parseExternalAiOutput(
      JSON.stringify([
        {
          questionType: "COMPLEX_MULTIPLE_CHOICE",
          questionText: "Berapakah 3 dibagi 2?",
          options: ["1,2", "1,5", "2,0", "2,5"],
          correctAnswer: "1,5",
        },
      ]),
      ["Pilihan Ganda"],
    );
    expect(decimalSingleOnly.questions[0].questionType).toBe("MULTIPLE_CHOICE");

    // 2. Stripping <br/>-separated duplicates inside <p>...</p> must keep </p> balanced
    expect(
      stripDuplicateOptionsFromQuestionText("<p>Ibu kota RI?<br/>A. Bandung<br/>B. Jakarta</p>", [
        "Bandung",
        "Jakarta",
      ]),
    ).toBe("<p>Ibu kota RI?</p>");
    expect(
      stripDuplicateStatementsFromQuestionText(
        "<p>Tentukan benar/salah:<br/>1. Air mendidih di 100C<br/>2. Es mencair di 0C</p>",
        [{ text: "Air mendidih di 100C" }, { text: "Es mencair di 0C" }],
      ),
    ).toBe("<p>Tentukan benar/salah:</p>");

    // 3. Prose rule "boleh memilih lebih dari satu cabang" on single-key PG must not promote to PGK
    const proseRuleParsed = parseExternalAiOutput(
      JSON.stringify([
        {
          questionType: "MULTIPLE_CHOICE",
          questionText: "Pada lomba itu peserta boleh memilih lebih dari satu cabang. Cabang apa yang wajib diikuti?",
          options: ["Lari", "Renang", "Panahan", "Catur"],
          correctAnswer: "A",
        },
      ]),
      ["Pilihan Ganda", "Pilihan Ganda Kompleks"],
    );
    expect(proseRuleParsed.questions[0].questionType).toBe("MULTIPLE_CHOICE");

    // 4. Bold-wrapped [PGK] marker must not leave empty <b></b> tags
    expect(stripExplicitQuestionTypeMarkers("<p><b>[PGK]</b> Pilih bilangan genap!</p>")).toBe(
      "<p>Pilih bilangan genap!</p>",
    );
    expect(stripExplicitQuestionTypeMarkers("<p><strong>[BENAR/SALAH]</strong> Evaluasi klaim:</p>")).toBe(
      "<p>Evaluasi klaim:</p>",
    );
  });

  it("parses negated TRUE_FALSE labels, string false answers, numeric 0 keys/options, and null entries safely", () => {
    const raw = JSON.stringify([
      null,
      {
        questionType: "TRUE_FALSE",
        questionText: "Tentukan Sesuai atau Tidak Sesuai:",
        pernyataanKategori: [
          { teks: "Klaim Benar", kunci: "Sesuai" },
          { teks: "Klaim Salah", kunci: "Tidak Sesuai" },
          { teks: "Klaim Salah 2", kunci: "Tidak Benar" },
        ],
      },
      {
        questionType: "TRUE_FALSE",
        questionText: "Tentukan Benar atau Salah:",
        trueFalseRows: [
          { text: "Bumi berbentuk datar", answer: "false" },
          { text: "Matahari terbit di barat", answer: "Salah" },
          { text: "2 + 2 = 5", answer: "Tidak" },
          { text: "Air membeku pada 0°C", answer: "Benar" },
        ],
      },
      {
        questionType: "FILL_IN_THE_BLANK",
        questionText: "Hasil 5 - 5 adalah...",
        correctAnswer: 0,
      },
      {
        questionText: "Berapakah 3 - 3?",
        correctAnswer: 0,
      },
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Nilai 0 dikali 7 adalah...",
        options: [0, 1, 7, 14],
        correctAnswer: 0,
      },
    ]);

    const parsed = parseExternalAiOutput(raw, ["Pilihan Ganda", "Benar/Salah", "Isian Singkat"]);
    expect(parsed.success).toBe(true);
    expect(parsed.questions).toHaveLength(5);

    // 1. Negated pernyataanKategori keys
    expect(parsed.questions[0].trueFalseRows?.map((r) => r.answer)).toEqual([true, false, false]);

    // 2. String false/Salah/Tidak in trueFalseRows
    expect(parsed.questions[1].trueFalseRows?.map((r) => r.answer)).toEqual([false, false, false, true]);

    // 3. Numeric 0 preserved as "0" and inferred as FILL_IN_THE_BLANK when type omitted
    expect(parsed.questions[2].questionType).toBe("FILL_IN_THE_BLANK");
    expect(parsed.questions[2].correctAnswer).toBe("0");
    expect(parsed.questions[3].questionType).toBe("FILL_IN_THE_BLANK");
    expect(parsed.questions[3].correctAnswer).toBe("0");

    // 4. Numeric option 0 preserved
    expect(parsed.questions[4].options?.[0]).toBe("0");
    expect(parsed.questions[4].correctAnswer).toBe("0");

    // 5. All-null array returns clean error instead of throwing
    const allNull = parseExternalAiOutput(JSON.stringify([null, "invalid", 123]), ["Pilihan Ganda"]);
    expect(allNull.success).toBe(false);
    expect(allNull.questions).toHaveLength(0);
  });
});
