import { describe, expect, it } from "vitest";
import {
  buildExternalAiPrompt,
  type ExternalAiPromptConfig,
} from "../components/teacher/views/externalAiPromptBuilder";
import { parseExternalAiOutput } from "../components/teacher/views/externalAiParser";
import { calculateExamScore } from "../components/teacher/examUtils";
import {
  computeSkdCpnsDistribution,
  getMaterialsForSubtest,
  inferHighestWeightOptionLetter,
} from "../utils/skdCpnsPresets";

const baseSchoolConfig: ExternalAiPromptConfig = {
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

describe("skdCpnsPresets — distribution, legacy filter & weight helper", () => {
  it("splits 110 questions into exact official 30/35/45 ratio and preserves sum for smaller counts", () => {
    expect(computeSkdCpnsDistribution(110, "CAMPURAN")).toEqual({
      twk: 30,
      tiu: 35,
      tkp: 45,
    });

    for (const total of [1, 2, 3, 5, 10, 15, 20, 50, 75]) {
      const d = computeSkdCpnsDistribution(total, "CAMPURAN");
      expect(d.twk + d.tiu + d.tkp).toBe(total);
    }

    expect(computeSkdCpnsDistribution(30, "TWK")).toEqual({ twk: 30, tiu: 0, tkp: 0 });
    expect(computeSkdCpnsDistribution(35, "TIU")).toEqual({ twk: 0, tiu: 35, tkp: 0 });
    expect(computeSkdCpnsDistribution(45, "TKP")).toEqual({ twk: 0, tiu: 0, tkp: 45 });
  });

  it("excludes legacy 2021-2024 items unless explicitly toggled on", () => {
    const tiu2026 = getMaterialsForSubtest("TIU", false).map((m) => m.id);
    expect(tiu2026).toContain("tiu_penalaran_induktif");
    expect(tiu2026).toContain("tiu_figural_matriks");
    expect(tiu2026).not.toContain("tiu_analogi_kata_legacy");
    expect(tiu2026).not.toContain("tiu_figural_legacy");

    const tiuWithLegacy = getMaterialsForSubtest("TIU", true).map((m) => m.id);
    expect(tiuWithLegacy).toContain("tiu_analogi_kata_legacy");
    expect(tiuWithLegacy).toContain("tiu_figural_legacy");
  });

  it("infers highest-weight letter A-E for TKP options", () => {
    expect(inferHighestWeightOptionLetter([2, 5, 3, 1, 4])).toBe("B");
    expect(inferHighestWeightOptionLetter([1, 2, 3, 4, 5])).toBe("E");
    expect(inferHighestWeightOptionLetter([5, 4, 3, 2, 1])).toBe("A");
    expect(inferHighestWeightOptionLetter([])).toBe("");
  });
});

describe("buildExternalAiPrompt — strict non-overlap across 3 assessment standards", () => {
  it("isolates Kurikulum Merdeka prompt from TKA BSKAP and SKD CPNS terms", () => {
    const prompt = buildExternalAiPrompt({
      ...baseSchoolConfig,
      standard: "kurikulum_merdeka",
    });

    expect(prompt).toContain("Kurikulum Merdeka");
    expect(prompt).toContain("Capaian Pembelajaran (CP)");
    expect(prompt).toContain("Profil Pelajar Pancasila");

    expect(prompt).not.toContain("BSKAP");
    expect(prompt).not.toContain("047/H/AN/2025");
    expect(prompt).not.toContain("Pusmendik");
    expect(prompt).not.toContain("KepmenPANRB");
    expect(prompt).not.toContain("CAT BKN");
    expect(prompt).not.toMatch(/\b(?:TWK|TIU|TKP)\b/);
  });

  it("isolates TKA BSKAP prompt from Kurikulum Merdeka and SKD CPNS terms", () => {
    const prompt = buildExternalAiPrompt({
      ...baseSchoolConfig,
      standard: "tka_bskap",
    });

    expect(prompt).toContain("BSKAP No. 047/H/AN/2025");
    expect(prompt).toContain("Pusmendik");

    expect(prompt).not.toContain("Kurikulum Merdeka");
    expect(prompt).not.toContain("Capaian Pembelajaran");
    expect(prompt).not.toContain("CP/TP");
    expect(prompt).not.toContain("Profil Pelajar Pancasila");
    expect(prompt).not.toContain("ramah anak");
    expect(prompt).not.toContain("KepmenPANRB");
    expect(prompt).not.toContain("CAT BKN");
    expect(prompt).not.toMatch(/\b(?:TWK|TIU|TKP)\b/);
  });

  it("isolates SKD CPNS prompt from school standards and listeningScript even when topic mentions Bahasa Indonesia", () => {
    const prompt = buildExternalAiPrompt({
      ...baseSchoolConfig,
      standard: "skd_cpns",
      subject: "Bahasa Indonesia",
      topic: "Bahasa Indonesia & Kebangsaan",
      count: 110,
      includeAudioVideo: true,
      cpnsSubtest: "CAMPURAN",
      cpnsIncludeLegacyPatterns: false,
      cpnsFocusProfile: "HOTS_JEBAKAN",
      cpnsFormasi: "umum",
    });

    expect(prompt).toContain("KepmenPANRB No. 674 Tahun 2026");
    expect(prompt).toContain("CAT BKN");
    expect(prompt).toContain("TWK (Tes Wawasan Kebangsaan):** tepat **30 butir**");
    expect(prompt).toContain("TIU (Tes Intelegensia Umum):** tepat **35 butir**");
    expect(prompt).toContain("TKP (Tes Karakteristik Pribadi):** tepat **45 butir**");
    expect(prompt).toContain("Empat Konsensus Kebangsaan");
    expect(prompt).toContain("Penalaran Induktif");
    expect(prompt).toContain("Penalaran Matriks 3×3");
    expect(prompt).toContain("Adaptasi terhadap Perkembangan TIK");
    expect(prompt).toContain('"scoreWeight": 5');
    expect(prompt).toContain('"optionWeights": [2, 5, 3, 1, 4]');
    expect(prompt).toContain("urutan lengkap poin 5 → 4 → 3 → 2 → 1");

    // Must not leak school standards or audio/non-PG schemas
    expect(prompt).not.toContain("Kurikulum Merdeka");
    expect(prompt).not.toContain("Capaian Pembelajaran");
    expect(prompt).not.toContain("CP/TP");
    expect(prompt).not.toContain("Profil Pelajar Pancasila");
    expect(prompt).not.toContain("ramah anak");
    expect(prompt).not.toContain("BSKAP");
    expect(prompt).not.toContain("047/H/AN/2025");
    expect(prompt).not.toContain("Pusmendik");
    expect(prompt).not.toContain("listeningScript");
    expect(prompt).not.toContain("AUDIO_STIMULUS");
    expect(prompt).not.toContain("audioUrl");
    expect(prompt).not.toContain("videoUrl");
    expect(prompt).not.toContain("TRUE_FALSE");
    expect(prompt).not.toContain("MATCHING");
    expect(prompt).not.toContain("QUESTIONNAIRE");
    expect(prompt).not.toContain("ESSAY");
    expect(prompt).not.toMatch(/\bsiswa\b/i);
  });

  it("tailors SKD CPNS prompt strictly to selected subtest and legacy toggle", () => {
    const tiu2026 = buildExternalAiPrompt({
      ...baseSchoolConfig,
      standard: "skd_cpns",
      count: 35,
      cpnsSubtest: "TIU",
      cpnsIncludeLegacyPatterns: false,
    });
    expect(tiu2026).toContain("Fokus Kisi-Kisi 2026:");
    expect(tiu2026).not.toContain("ATURAN POLA & KUALITAS SOAL TWK");
    expect(tiu2026).not.toContain("ATURAN POLA & PEMBOBOTAN KHUSUS TKP");

    const tiuLegacy = buildExternalAiPrompt({
      ...baseSchoolConfig,
      standard: "skd_cpns",
      count: 35,
      cpnsSubtest: "TIU",
      cpnsIncludeLegacyPatterns: true,
    });
    expect(tiuLegacy).toContain("Pola Lama 2021–2024 AKTIF:");
    expect(tiuLegacy).toContain("Analogi Kata");
    expect(tiuLegacy).toContain("Jaring-jaring Kubus");

    const tkpOnly = buildExternalAiPrompt({
      ...baseSchoolConfig,
      standard: "skd_cpns",
      count: 45,
      cpnsSubtest: "TKP",
      includeVisuals: false,
      enableVisual2d: false,
    });
    expect(tkpOnly).toContain("ATURAN POLA & PEMBOBOTAN KHUSUS TKP (45 butir):");
    expect(tkpOnly).not.toContain("ATURAN POLA & KUALITAS SOAL TWK");
    expect(tkpOnly).not.toContain("ATURAN POLA & KUALITAS SOAL TIU");
    expect(tkpOnly).not.toContain("ATURAN DESAIN VISUAL 2D");
  });
});

describe("parseExternalAiOutput — SKD CPNS 5-option & TKP 1-5 scoring", () => {
  it("preserves TWK/TIU scoreWeight 5, key E, TKP optionWeights 1-5, auto-fills missing TKP key, and reads inline poin", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        category: "TWK - Empat Konsensus Kebangsaan",
        questionText: "Urusan pemerintahan absolut pusat meliputi seluruh pilihan berikut, kecuali...",
        options: [
          "Politik luar negeri",
          "Pertahanan dan keamanan",
          "Yustisi",
          "Moneter dan fiskal nasional",
          "Pengelolaan pariwisata daerah",
        ],
        correctAnswer: "E",
        scoreWeight: 5,
        useCustomWeights: false,
        explanation: "Pariwisata adalah urusan pilihan pemerintah daerah.",
      },
      {
        questionType: "MULTIPLE_CHOICE",
        category: "TKP - Pelayanan Publik",
        questionText: "Menjelang jam tutup loket, warga lansia datang mengurus berkas mendesak. Anda...",
        options: [
          "Memintanya datang besok pagi",
          "Melayaninya dengan ramah hingga tuntas sesuai prosedur",
          "Menerima berkas tanpa mengecek kelengkapan",
          "Menyuruhnya menunggu besok dengan nomor prioritas",
          "Mengalihkan ke petugas lain tanpa koordinasi",
        ],
        optionWeights: [2, 5, 1, 4, 3],
        useCustomWeights: true,
        scoreWeight: 1,
        explanation: "B=5, D=4, E=3, A=2, C=1.",
      },
      {
        questionType: "MULTIPLE_CHOICE",
        category: "TKP - Adaptasi TIK",
        questionText: "Anda menerima surel mencurigakan meminta kata sandi akun dinas. Tindakan Anda...",
        options: [
          "Mengisi data agar akun aman [poin: 1]",
          "Menghapus tanpa memberi tahu tim TI [poin: 3]",
          "Tidak mengklik tautan, memverifikasi, dan melapor ke tim TI [poin: 5]",
          "Meneruskan ke rekan kerja untuk dicek [poin: 2]",
          "Mengabaikan tautan sambil melaporkan ke atasan [poin: 4]",
        ],
      },
    ]);

    const parsed = parseExternalAiOutput(raw, ["Pilihan Ganda"]);
    expect(parsed.success).toBe(true);
    expect(parsed.questions).toHaveLength(3);

    // TWK
    expect(parsed.questions[0].options).toHaveLength(5);
    expect(parsed.questions[0].correctAnswer).toBe("E");
    expect(parsed.questions[0].scoreWeight).toBe(5);
    expect(parsed.questions[0].useCustomWeights).toBe(false);

    // TKP with explicit optionWeights and omitted correctAnswer
    expect(parsed.questions[1].questionType).toBe("MULTIPLE_CHOICE");
    expect(parsed.questions[1].useCustomWeights).toBe(true);
    expect(parsed.questions[1].optionWeights).toEqual([2, 5, 1, 4, 3]);
    expect(parsed.questions[1].correctAnswer).toBe("B");

    // TKP with inline [poin: N]
    expect(parsed.questions[2].useCustomWeights).toBe(true);
    expect(parsed.questions[2].optionWeights).toEqual([1, 3, 5, 2, 4]);
    expect(parsed.questions[2].correctAnswer).toBe("C");
    expect(parsed.questions[2].options?.[2]).not.toContain("[poin:");
  });

  it("preserves written TIU A:/B:/C: puzzles and Guru:/Siswa: dialogs while still extracting real audio scripts", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        category: "TIU - Penalaran Analitis",
        questionText:
          'Salah satu dari A, B, atau C memecahkan vas.\nA: "B pelakunya."\nB: "Saya bukan pelakunya."\nC: "Saya bukan pelakunya."\nPelakunya adalah...',
        options: ["A atau B", "C", "B", "A", "Tidak dapat ditentukan"],
        correctAnswer: "B",
        scoreWeight: 5,
      },
      {
        questionType: "MULTIPLE_CHOICE",
        category: "TKP - Profesionalisme",
        questionText:
          "Perhatikan percakapan berikut:\nGuru: Mengapa kamu tidak ikut upacara?\nSiswa: Saya merasa kurang enak badan, Pak.\nSikap guru yang paling tepat adalah...",
        options: ["Memarahi", "Memahami", "Menyuruh pulang", "Mengabaikan", "Menghukum"],
        correctAnswer: "B",
        scoreWeight: 5,
      },
      {
        questionType: "MULTIPLE_CHOICE",
        questionText:
          "Dengarkan percakapan berikut.\n[AUDIO_STIMULUS]\nSpeaker A: Good morning!\nSpeaker B: Good morning, how can I help you?\nWhat did Speaker B say?",
        options: ["Hello", "Good morning, how can I help you?", "Goodbye", "Thanks"],
        correctAnswer: "B",
      },
    ]);

    const parsed = parseExternalAiOutput(raw);
    expect(parsed.success).toBe(true);
    expect(parsed.questions).toHaveLength(3);

    // Written TIU Analitis dialog must stay intact
    expect(parsed.questions[0].questionText).toContain('A: "B pelakunya."');
    expect(parsed.questions[0].questionText).toContain('B: "Saya bukan pelakunya."');
    expect(parsed.questions[0].questionText).toContain('C: "Saya bukan pelakunya."');
    expect(parsed.questions[0].listeningScript).toBeUndefined();

    // Written Guru:/Siswa: dialog without audio context must stay intact
    expect(parsed.questions[1].questionText).toContain("Guru: Mengapa kamu tidak ikut upacara?");
    expect(parsed.questions[1].questionText).toContain("Siswa: Saya merasa kurang enak badan, Pak.");
    expect(parsed.questions[1].listeningScript).toBeUndefined();

    // Genuine listening item WITH audio context must still extract script
    expect(parsed.questions[2].listeningScript).toContain("Speaker A: Good morning!");
    expect(parsed.questions[2].listeningScript).toContain("Speaker B: Good morning, how can I help you?");
    expect(parsed.questions[2].questionText).not.toContain("Speaker A: Good morning!");
  });

  it("syncs mismatched TKP correctAnswer to the highest optionWeight letter while preserving ties", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        category: "TKP - Pelayanan Publik",
        questionText: "Kasus antrean panjang...",
        options: ["A", "B", "C", "D", "E"],
        optionWeights: [2, 5, 3, 1, 4],
        useCustomWeights: true,
        correctAnswer: "C",
      },
      {
        questionType: "MULTIPLE_CHOICE",
        category: "PG Berbobot Seri",
        questionText: "Kasus dua opsi sama-sama bobot maksimum...",
        options: ["A", "B", "C", "D", "E"],
        optionWeights: [5, 5, 1, 2, 3],
        useCustomWeights: true,
        correctAnswer: "B",
      },
    ]);

    const parsed = parseExternalAiOutput(raw, ["Pilihan Ganda"]);
    expect(parsed.success).toBe(true);
    expect(parsed.questions[0].correctAnswer).toBe("B");
    expect(parsed.questions[1].correctAnswer).toBe("B");
  });

  it("repairs single-backslash LaTeX commands without breaking double-escaped LaTeX or normal escapes", () => {
    const singleRaw =
      '[{"questionType":"MULTIPLE_CHOICE","questionText":"Hitung $\\sqrt{4} + \\frac{1}{2} \\times \\theta \\neq \\beta \\rightarrow \\leq \\geq \\text{cm} \\underline{u}$\\nPilih jawaban \\"tepat\\".","options":["1","2"],"correctAnswer":"A"}]';
    const singleParsed = parseExternalAiOutput(singleRaw);
    expect(singleParsed.success).toBe(true);
    const qt = singleParsed.questions[0].questionText;
    expect(qt).toContain("\\sqrt{4}");
    expect(qt).toContain("\\frac{1}{2}");
    expect(qt).toContain("\\times");
    expect(qt).toContain("\\theta");
    expect(qt).toContain("\\neq");
    expect(qt).toContain("\\beta");
    expect(qt).toContain("\\rightarrow");
    expect(qt).toContain("\\leq");
    expect(qt).toContain("\\geq");
    expect(qt).toContain("\\text{cm}");
    expect(qt).toContain("\\underline{u}");
    expect(qt).toContain('Pilih jawaban "tepat".');
    expect([...qt].some((ch) => [8, 9, 12, 13].includes(ch.charCodeAt(0)))).toBe(false);

    // Double-escaped LaTeX and valid \uXXXX escape remain intact
    const doubleRaw =
      '[{"questionType":"MULTIPLE_CHOICE","questionText":"$\\\\frac{3}{4} + \\\\times$ caf\\u00e9\\nnot A","options":["1","2"],"correctAnswer":"A"}]';
    const doubleParsed = parseExternalAiOutput(doubleRaw);
    expect(doubleParsed.success).toBe(true);
    expect(doubleParsed.questions[0].questionText).toContain("\\frac{3}{4}");
    expect(doubleParsed.questions[0].questionText).toContain("\\times");
    expect(doubleParsed.questions[0].questionText).toContain("café");
    expect(doubleParsed.questions[0].questionText).toContain("not A");
  });

  it("handles missing options with optionWeights, type/statement aliases, and non-finite weights safely", () => {
    const raw = JSON.stringify([
      {
        questionType: "MULTIPLE_CHOICE",
        questionText: "Tanpa array options:",
        optionWeights: [1, 5, "dua", 3],
        correctAnswer: "Pilihan terbaik",
      },
      {
        type: "TRUE_FALSE",
        questionText: "Nilai kebenaran:",
        trueFalseRows: [
          { statement: "Pernyataan satu", answer: true, trueWeight: "lima", falseWeight: "nol" },
          { statement: "Pernyataan dua", answer: false, trueWeight: 0, falseWeight: "2,5" },
        ],
      },
      {
        type: "MATCHING",
        questionText: "Jodohkan:",
        scoreWeight: "dua",
        matchingPairs: [{ left: "A", right: "1", weight: "tiga" }],
      },
    ]);

    const parsed = parseExternalAiOutput(raw);
    expect(parsed.success).toBe(true);
    expect(parsed.questions).toHaveLength(3);

    // No crash when options missing; infers highest weight key B and sanitizes "dua" -> 0
    expect(parsed.questions[0].optionWeights).toEqual([1, 5, 0, 3]);
    expect(parsed.questions[0].correctAnswer).toBe("B");

    // type alias + statement alias + non-finite fallback + comma decimal weight
    expect(parsed.questions[1].questionType).toBe("TRUE_FALSE");
    expect(parsed.questions[1].trueFalseRows?.[0]).toEqual({
      text: "Pernyataan satu",
      answer: true,
      trueWeight: 1,
      falseWeight: 0,
    });
    expect(parsed.questions[1].trueFalseRows?.[1]).toEqual({
      text: "Pernyataan dua",
      answer: false,
      trueWeight: 0,
      falseWeight: 2.5,
    });

    // Non-finite scoreWeight and matching weight fall back cleanly to 1
    expect(parsed.questions[2].questionType).toBe("MATCHING");
    expect(parsed.questions[2].scoreWeight).toBe(1);
    expect(parsed.questions[2].matchingPairs?.[0].weight).toBe(1);
  });

  it("repairs \\ne inside \\( \\) delimiters, parses comma-decimal inline weights, and ignores empty objects", () => {
    const parenRaw =
      '[{"questionType":"MULTIPLE_CHOICE","questionText":"\\(a \\ne b\\) dan \\[x \\not\\in B\\]\\nnot A","options":["A [poin: 1.5]","B [bobot: 2,5]","[4,5] C"],"useCustomWeights":true},{"questionType":"TRUE_FALSE","questionText":"Cek:","trueFalseRows":[{"statement":"P1 [poin: 3,5]","answer":true},{"statement":"P2 [bobot: 2,5]","answer":false}]},{},[]]';

    const parsed = parseExternalAiOutput(parenRaw);
    expect(parsed.success).toBe(true);
    expect(parsed.questions).toHaveLength(2);

    const qt = parsed.questions[0].questionText;
    expect(qt).toContain("\\(a \\ne b\\)");
    expect(qt).toContain("\\[x \\not\\in B\\]");
    expect(qt).toContain("not A");
    expect([...qt].some((ch) => [8, 9, 12, 13].includes(ch.charCodeAt(0)))).toBe(false);

    expect(parsed.questions[0].options).toEqual(["A", "B", "C"]);
    expect(parsed.questions[0].optionWeights).toEqual([1.5, 2.5, 4.5]);
    expect(parsed.questions[0].correctAnswer).toBe("C");

    expect(parsed.questions[1].trueFalseRows?.[0]).toEqual({
      text: "P1",
      answer: true,
      trueWeight: 3.5,
      falseWeight: 0,
    });
    expect(parsed.questions[1].trueFalseRows?.[1]).toEqual({
      text: "P2",
      answer: false,
      trueWeight: 0,
      falseWeight: 2.5,
    });
  });

  it("clamps non-olympiad percentage score at 0 when optionWeights contain negative values", () => {
    const result = calculateExamScore(
      {
        code: "NEG1",
        authorId: "u1",
        authorName: "Guru",
        authorSchool: "Sekolah",
        status: "PUBLISHED",
        config: { isOlympiadMode: false } as any,
        questions: [
          {
            id: "q1",
            questionText: "Soal bobot negatif",
            questionType: "MULTIPLE_CHOICE",
            options: ["Opsi A", "Opsi B"],
            correctAnswer: "B",
            useCustomWeights: true,
            optionWeights: [-2, 3],
            scoreWeight: 1,
          },
        ],
      },
      { q1: "A" },
    );

    expect(result.score).toBe(0);
  });
});

