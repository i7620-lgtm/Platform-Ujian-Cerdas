/**
 * Standar & kisi-kisi baku Seleksi Kompetensi Dasar (SKD) CPNS
 * Disarikan dari PermenPANRB 27/2021, KepmenPANRB 651/2023,
 * KepmenPANRB 321/2024, dan KepmenPANRB 674/2026 serta bank soal latihan resmi.
 *
 * Modul ini bebas CSS agar aman diuji langsung di Node/Vitest.
 */

export type SkdCpnsSubtest = "CAMPURAN" | "TWK" | "TIU" | "TKP";

export type SkdCpnsFormasi =
  | "umum"
  | "cumlaude"
  | "disabilitas"
  | "olahragawan";

export type SkdCpnsFocusProfile =
  | "STANDAR_CAT"
  | "ANALITIS_KASUS"
  | "HOTS_JEBAKAN"
  | "CAMPURAN_SKD";

export interface SkdCpnsMaterialItem {
  id: string;
  subtest: "TWK" | "TIU" | "TKP";
  group: string;
  label: string;
  indicators: string;
  tag?: "2026" | "2021-2024";
  isLegacy?: boolean;
  visualHint?: "svg" | "table" | "3d";
}

export interface SkdCpnsSubtestMeta {
  id: "TWK" | "TIU" | "TKP";
  shortLabel: string;
  fullName: string;
  officialCount: number;
  maxScore: number;
  passingGradeUmum: number;
  scoringSummary: string;
}

export const SKD_CPNS_TOTAL_QUESTIONS = 110;
export const SKD_CPNS_DURATION_MINUTES = 100;
export const SKD_CPNS_DURATION_DISABILITY_MINUTES = 130;
export const SKD_CPNS_MAX_TOTAL_SCORE = 550;

export const SKD_CPNS_SUBTEST_META: Record<"TWK" | "TIU" | "TKP", SkdCpnsSubtestMeta> = {
  TWK: {
    id: "TWK",
    shortLabel: "TWK",
    fullName: "Tes Wawasan Kebangsaan",
    officialCount: 30,
    maxScore: 150,
    passingGradeUmum: 65,
    scoringSummary: "Benar: 5 | Salah/Kosong: 0 (min. 13 benar)",
  },
  TIU: {
    id: "TIU",
    shortLabel: "TIU",
    fullName: "Tes Intelegensia Umum",
    officialCount: 35,
    maxScore: 175,
    passingGradeUmum: 80,
    scoringSummary: "Benar: 5 | Salah/Kosong: 0 (min. 16 benar)",
  },
  TKP: {
    id: "TKP",
    shortLabel: "TKP",
    fullName: "Tes Karakteristik Pribadi",
    officialCount: 45,
    maxScore: 225,
    passingGradeUmum: 166,
    scoringSummary: "Opsi A–E bernilai 1–5 | Kosong: 0 (rata-rata 3,69/soal)",
  },
};

export interface SkdCpnsFormasiMeta {
  id: SkdCpnsFormasi;
  label: string;
  summary: string;
  twkMin: number | null;
  tiuMin: number | null;
  tkpMin: number | null;
  totalMin: number | null;
}

export const SKD_CPNS_FORMASI_LIST: SkdCpnsFormasiMeta[] = [
  {
    id: "umum",
    label: "Umum & Putra/Putri Kalimantan",
    summary: "TWK ≥ 65 · TIU ≥ 80 · TKP ≥ 166 (total ≥ 311)",
    twkMin: 65,
    tiuMin: 80,
    tkpMin: 166,
    totalMin: 311,
  },
  {
    id: "cumlaude",
    label: "Cumlaude & Diaspora",
    summary: "TIU ≥ 85 · Kumulatif ≥ 311",
    twkMin: null,
    tiuMin: 85,
    tkpMin: null,
    totalMin: 311,
  },
  {
    id: "disabilitas",
    label: "Disabilitas & Putra/Putri Papua",
    summary: "TIU ≥ 60 · Kumulatif ≥ 286 (waktu netra 130 mnt)",
    twkMin: null,
    tiuMin: 60,
    tkpMin: null,
    totalMin: 286,
  },
  {
    id: "olahragawan",
    label: "Olahragawan Berprestasi",
    summary: "Nilai terendah pelamar jalur tersebut",
    twkMin: null,
    tiuMin: null,
    tkpMin: null,
    totalMin: null,
  },
];

export interface SkdCpnsFocusOption {
  id: SkdCpnsFocusProfile;
  label: string;
  shortDesc: string;
  promptInstruction: string;
}

export const SKD_CPNS_FOCUS_OPTIONS: SkdCpnsFocusOption[] = [
  {
    id: "STANDAR_CAT",
    label: "Standar CAT BKN",
    shortDesc: "Realistis ~54 dtk/soal",
    promptInstruction:
      "Standar CAT BKN realistis: panjang bacaan terukur agar dapat diselesaikan rata-rata 54 detik per butir, kombinasi soal langsung dan studi kasus pendek dengan pengecoh rasional.",
  },
  {
    id: "ANALITIS_KASUS",
    label: "Studi Kasus & Penerapan",
    shortDesc: "Konteks kerja ASN",
    promptInstruction:
      "Dominan studi kasus kontekstual pelayanan publik dan tugas harian ASN: menguji penerapan nilai, pasal, logika deduktif/induktif, dan pengambilan keputusan operasional.",
  },
  {
    id: "HOTS_JEBAKAN",
    label: "HOTS & Jebakan Logika",
    shortDesc: "Seleksi tingkat tinggi",
    promptInstruction:
      "Tingkat penalaran tinggi (HOTS) dengan pengecoh tipis: hindari opsi buruk yang terlalu mencolok, sajikan dua opsi terbaik yang hanya dibedakan oleh ketepatan prosedur, logika probabilistik, atau detail ejaan/pasal.",
  },
  {
    id: "CAMPURAN_SKD",
    label: "Campuran Berjenjang",
    shortDesc: "30% Mudah · 45% Sedang · 25% HOTS",
    promptInstruction:
      "Distribusi kesulitan berjenjang menyerupai paket CAT resmi: sekitar 30% pemanasan akurat, 45% aplikasi/analisis menengah, dan 25% penalaran HOTS berpengecoh kuat.",
  },
];

export const SKD_CPNS_MATERIALS: SkdCpnsMaterialItem[] = [
  // ================= TWK (5 materi baku 2026) =================
  {
    id: "twk_nasionalisme",
    subtest: "TWK",
    group: "TWK — 5 Materi Baku 2026",
    label: "Nasionalisme",
    indicators:
      "Sejarah kebangkitan nasional (Budi Utomo 1908, Sumpah Pemuda 1928, BPUPKI/PPKI, Piagam Jakarta), Deklarasi Djuanda 1957, KAA 1955, KMB 1949, Kongres Perempuan/Hari Ibu, cinta produk lokal & TKDN, anti-hoaks SARA di ruang digital, dan toleransi keberagaman.",
  },
  {
    id: "twk_integritas",
    subtest: "TWK",
    group: "TWK — 5 Materi Baku 2026",
    label: "Integritas",
    indicators:
      "Kejujuran, pengelolaan konflik kepentingan, penolakan/pelaporan gratifikasi (UPG/KPK maks. 30 hari kerja), laporan perjalanan dinas riil (at cost), netralitas ASN dalam pemilu & media sosial, fasilitas dinas, disiplin waktu, dan transparansi layanan.",
  },
  {
    id: "twk_bela_negara",
    subtest: "TWK",
    group: "TWK — 5 Materi Baku 2026",
    label: "Bela Negara",
    indicators:
      "Pasal 27 ayat (3) & Pasal 30 ayat (2) UUD 1945 (Sishankamrata), 5 nilai dasar bela negara, Komponen Cadangan sukarela (UU 23/2019), ancaman non-militer (ideologi, ekonomi, siber/cyber hygiene), wawasan nusantara, kesiapsiagaan bencana, dan kelestarian lingkungan.",
  },
  {
    id: "twk_empat_konsensus",
    subtest: "TWK",
    group: "TWK — 5 Materi Baku 2026",
    label: "Empat Konsensus Kebangsaan",
    tag: "2026",
    indicators:
      "Pancasila (pengamalan sila 1–5, nilai dasar/instrumental/praksis), UUD 1945 (Pembukaan, pasal 20A/22/24C/27/28J/29/31 anggaran 20%/33/37 ayat 5, kesepakatan dasar amandemen, hierarki UU 12/2011), NKRI (otonomi daerah vs 6 urusan absolut pusat), dan Bhinneka Tunggal Ika (Kitab Sutasoma, makna konvergen). Mengganti nama 'Pilar Negara' (2021–2024).",
  },
  {
    id: "twk_bahasa_indonesia",
    subtest: "TWK",
    group: "TWK — 5 Materi Baku 2026",
    label: "Bahasa Indonesia",
    tag: "2026",
    indicators:
      "EYD V & KBBI (kata baku mis. apotek, risiko, analisis, kuartal, prioritas, izin, menyeberangi), tanda baca, kalimat efektif & tidak padu, kalimat ambigu, konjungsi, urutan paragraf, gagasan utama/simpulan, makna kata/imbuhan pe-an, fakta vs opini. Mengganti nama 'Bahasa Negara' (2021–2024).",
  },

  // ================= TIU Verbal =================
  {
    id: "tiu_penalaran_induktif",
    subtest: "TIU",
    group: "TIU Verbal",
    label: "Penalaran Induktif",
    tag: "2026",
    indicators:
      "Tipe baru 2026 (menggantikan Analogi Kata): generalisasi probabilistik (hindari kata mutlak 'pasti'/'selalu'), memperkuat/memperlemah simpulan kausal, mendeteksi kelemahan sampel, dan memprediksi tren dari data. Wajib membedakan simpulan 'cenderung/kemungkinan besar' dari overklaim.",
  },
  {
    id: "tiu_silogisme",
    subtest: "TIU",
    group: "TIU Verbal",
    label: "Silogisme",
    indicators:
      "Silogisme kategorik (semua–sebagian), hipotesis/modus tollens, berantai, ekuivalensi/kontraposisi (P→Q ≡ ¬Q→¬P), disjungtif, ingkaran kuantor & konjungsi (Hukum De Morgan), silogisme 'hanya jika', dan silogisme negatif.",
  },
  {
    id: "tiu_penalaran_analitis",
    subtest: "TIU",
    group: "TIU Verbal",
    label: "Penalaran Analitis",
    indicators:
      "Urutan peringkat/skor, penjadwalan harian, posisi duduk berderet & melingkar, pencocokan peran, pemilihan bersyarat, pernyataan benar/bohong, dan posisi dalam antrean.",
  },
  {
    id: "tiu_analogi_kata_legacy",
    subtest: "TIU",
    group: "TIU Verbal",
    label: "Analogi Kata (2 & 3 Unsur)",
    tag: "2021-2024",
    isLegacy: true,
    indicators:
      "Pola lama 2021–2024 (opsional): padanan hubungan dua kata (mis. ALAT : BESARAN) dan tiga unsur (PROFESI : TEMPAT : TUGAS POKOK).",
  },

  // ================= TIU Numerik =================
  {
    id: "tiu_berhitung",
    subtest: "TIU",
    group: "TIU Numerik",
    label: "Berhitung Cepat",
    indicators:
      "Operasi campuran pecahan, persen, desimal, akar & pangkat, serta trik hitung cepat seperti selisih kuadrat (a² − b²).",
  },
  {
    id: "tiu_deret",
    subtest: "TIU",
    group: "TIU Numerik",
    label: "Deret Angka & Huruf",
    indicators:
      "Deret bertingkat, dua/tiga pola selang-seling, Fibonacci/penjumlahan dua suku sebelumnya, kuadrat (n²+1), kali-tambah, geometri, serta jarak posisi huruf.",
  },
  {
    id: "tiu_perbandingan_kuantitatif",
    subtest: "TIU",
    group: "TIU Numerik",
    label: "Perbandingan Kuantitatif (2 & 3 Data)",
    tag: "2026",
    indicators:
      "Membandingkan 2 variabel (P vs Q) maupun 3 data (P, Q, R — baru 2026), termasuk kasus hubungan tak dapat ditentukan (mis. x² = 49) dan pengurutan pecahan/desimal/persen.",
  },
  {
    id: "tiu_soal_cerita_kecukupan",
    subtest: "TIU",
    group: "TIU Numerik",
    label: "Soal Cerita, Tabel & Kecukupan Data",
    tag: "2026",
    visualHint: "table",
    indicators:
      "Aritmetika sosial (diskon bertingkat, untung/rugi), perbandingan senilai & berbalik nilai dengan jeda, J/K/W (berpapasan/menyusul), kerja bersama, rata-rata gabungan, umur, KPK/FPB, kombinasi & peluang tanpa pengembalian, SPLDV, skala, debit, campuran larutan, bunga tunggal, himpunan, geometri terapan, analisis tabel HTML, dan Kecukupan Data (opsi baku A–E).",
  },

  // ================= TIU Figural =================
  {
    id: "tiu_figural_analogi",
    subtest: "TIU",
    group: "TIU Figural",
    label: "Analogi Gambar",
    visualHint: "svg",
    indicators:
      "Gambar 1 : Gambar 2 = Gambar 3 : ? melalui transformasi rotasi, pencerminan, tukar bentuk luar-dalam, dan perubahan warna/isi. Sangat tepat digambarkan dengan SVG 2D.",
  },
  {
    id: "tiu_figural_matriks",
    subtest: "TIU",
    group: "TIU Figural",
    label: "Penalaran Matriks 3×3",
    tag: "2026",
    visualHint: "svg",
    indicators:
      "Tipe baru 2026 (menggantikan Ketidaksamaan Gambar): kisi 3×3 dengan sel terakhir '?' berdasarkan overlay/gabungan garis, rotasi konsisten per baris/kolom, atau penambahan jumlah sisi/elemen.",
  },
  {
    id: "tiu_figural_serial",
    subtest: "TIU",
    group: "TIU Figural",
    label: "Serial Gambar",
    visualHint: "svg",
    indicators:
      "Deret 4 gambar menuju '?' berupa rotasi sudut bertahap, perpindahan titik/kotak di kisi 3×3, penambahan juring lingkaran, atau perubahan jumlah sisi & warna selang-seling.",
  },
  {
    id: "tiu_figural_legacy",
    subtest: "TIU",
    group: "TIU Figural",
    label: "Ketidaksamaan & Jaring-jaring Kubus",
    tag: "2021-2024",
    isLegacy: true,
    visualHint: "3d",
    indicators:
      "Pola lama 2021–2024 / laporan peserta: mencari satu gambar berbeda (rotasi vs pencerminan) dan menentukan sisi berhadapan pada jaring-jaring kubus.",
  },

  // ================= TKP (6 aspek baku 2026) =================
  {
    id: "tkp_pelayanan_publik",
    subtest: "TKP",
    group: "TKP — 6 Aspek Baku 2026",
    label: "Pelayanan Publik",
    indicators:
      "Empati terhadap kelompok rentan/lansia/disabilitas, situasi jam tutup/istirahat, antrean & keluhan marah di loket/medsos, transparansi biaya (nol pungli), ralat informasi keliru, berkas kurang, sistem gangguan, dan inovasi perbaikan layanan.",
  },
  {
    id: "tkp_jejaring_kerja",
    subtest: "TKP",
    group: "TKP — 6 Aspek Baku 2026",
    label: "Jejaring Kerja",
    indicators:
      "Koordinasi lintas divisi/instansi, mediasi konflik tim, rekan tak berkontribusi, berbagi pengetahuan (knowledge sharing), terbuka terhadap kritik konstruktif, serah terima pekerjaan, dukungan rekan sakit, dan apresiasi tim.",
  },
  {
    id: "tkp_sosial_budaya",
    subtest: "TKP",
    group: "TKP — 6 Aspek Baku 2026",
    label: "Sosial Budaya",
    indicators:
      "Adaptasi lingkungan/adat baru, keberagaman suku/agama/hari raya/pantangan konsumsi, bahasa sopan inklusif, sinergi beda generasi, aksesibilitas rekan disabilitas, menolak stereotip, dan gotong royong.",
  },
  {
    id: "tkp_adaptasi_tik",
    subtest: "TKP",
    group: "TKP — 6 Aspek Baku 2026",
    label: "Adaptasi terhadap Perkembangan TIK",
    tag: "2026",
    indicators:
      "Penajaman redaksi 2026: penguasaan aplikasi baru, keamanan data (phishing, diska lepas temuan, Wi-Fi publik, berbagi kata sandi), etika grup WhatsApp & medsos, rapat daring, otomatisasi kerja, etika pemakaian AI tanpa data rahasia, dan arsip digital.",
  },
  {
    id: "tkp_profesionalisme",
    subtest: "TKP",
    group: "TKP — 6 Aspek Baku 2026",
    label: "Profesionalisme",
    indicators:
      "Manajemen prioritas & tugas bertabrakan, pengembangan diri, tekanan tenggat & keseimbangan keluarga, menjaga rahasia jabatan, evaluasi diri dari kegagalan, konsistensi kinerja tanpa pengawasan, menolak manipulasi data/titip absen, dan kewenangan saat atasan tidak ada.",
  },
  {
    id: "tkp_anti_radikalisme",
    subtest: "TKP",
    group: "TKP — 6 Aspek Baku 2026",
    label: "Anti Radikalisme",
    indicators:
      "Deteksi & pencegahan dini melalui dialog persuasif lalu pelaporan resmi, konten provokatif/ujaran kebencian, ajakan kelompok eksklusif anti-Pancasila, kurasi narasumber netral, edukasi keluarga/magang, menjaga simbol negara, dan penolakan kekerasan/donasi tak jelas.",
  },
];

export interface SkdCpnsDistribution {
  twk: number;
  tiu: number;
  tkp: number;
}

/**
 * Membagi total soal SKD secara proporsional sesuai rasio resmi 30 : 35 : 45.
 * Untuk count = 110 menghasilkan tepat { twk: 30, tiu: 35, tkp: 45 }.
 */
export const computeSkdCpnsDistribution = (
  totalCount: number,
  subtest: SkdCpnsSubtest,
): SkdCpnsDistribution => {
  const safeTotal = Math.max(1, Math.min(SKD_CPNS_TOTAL_QUESTIONS, Math.round(totalCount || 1)));
  if (subtest === "TWK") return { twk: safeTotal, tiu: 0, tkp: 0 };
  if (subtest === "TIU") return { twk: 0, tiu: safeTotal, tkp: 0 };
  if (subtest === "TKP") return { twk: 0, tiu: 0, tkp: safeTotal };

  if (safeTotal === 1) return { twk: 0, tiu: 0, tkp: 1 };
  if (safeTotal === 2) return { twk: 1, tiu: 1, tkp: 0 };

  const weights: Array<{ key: keyof SkdCpnsDistribution; exact: number }> = [
    { key: "twk", exact: (safeTotal * 30) / 110 },
    { key: "tiu", exact: (safeTotal * 35) / 110 },
    { key: "tkp", exact: (safeTotal * 45) / 110 },
  ];

  const result: SkdCpnsDistribution = {
    twk: Math.floor(weights[0].exact),
    tiu: Math.floor(weights[1].exact),
    tkp: Math.floor(weights[2].exact),
  };

  const remainder = safeTotal - (result.twk + result.tiu + result.tkp);
  const byFraction = [...weights].sort(
    (a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)),
  );
  for (let i = 0; i < remainder; i++) {
    result[byFraction[i % byFraction.length].key] += 1;
  }

  return result;
};

export const getMaterialsForSubtest = (
  subtest: SkdCpnsSubtest,
  includeLegacy: boolean,
): SkdCpnsMaterialItem[] => {
  return SKD_CPNS_MATERIALS.filter((item) => {
    if (subtest !== "CAMPURAN" && item.subtest !== subtest) return false;
    if (item.isLegacy && !includeLegacy) return false;
    return true;
  });
};

export const getDefaultSkdCpnsMaterialIds = (
  subtest: SkdCpnsSubtest,
  includeLegacy = false,
): string[] => {
  return getMaterialsForSubtest(subtest, includeLegacy).map((m) => m.id);
};

export const getSkdCpnsFormasiMeta = (formasi: SkdCpnsFormasi): SkdCpnsFormasiMeta => {
  return (
    SKD_CPNS_FORMASI_LIST.find((f) => f.id === formasi) || SKD_CPNS_FORMASI_LIST[0]
  );
};

export const getSkdCpnsFocusMeta = (focus: SkdCpnsFocusProfile): SkdCpnsFocusOption => {
  return (
    SKD_CPNS_FOCUS_OPTIONS.find((f) => f.id === focus) || SKD_CPNS_FOCUS_OPTIONS[0]
  );
};

/**
 * Mengonversi ID indeks bobot tertinggi (contoh: [3, 5, 2, 4, 1] -> "B").
 */
export const inferHighestWeightOptionLetter = (weights?: number[]): string => {
  if (!Array.isArray(weights) || weights.length === 0) return "";
  const letters = ["A", "B", "C", "D", "E"];
  let maxVal = -Infinity;
  let maxIdx = -1;
  for (let i = 0; i < Math.min(weights.length, letters.length); i++) {
    const val = Number(weights[i]);
    if (Number.isFinite(val) && val > maxVal) {
      maxVal = val;
      maxIdx = i;
    }
  }
  return maxIdx >= 0 ? letters[maxIdx] : "";
};
