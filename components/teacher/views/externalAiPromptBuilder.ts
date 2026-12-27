import { QUESTION_TYPE_MARKER_META } from "../../../utils/questionTypeInstruction";
import {
  SKD_CPNS_DURATION_DISABILITY_MINUTES,
  SKD_CPNS_DURATION_MINUTES,
  SKD_CPNS_SUBTEST_META,
  computeSkdCpnsDistribution,
  getDefaultSkdCpnsMaterialIds,
  getMaterialsForSubtest,
  getSkdCpnsFocusMeta,
  getSkdCpnsFormasiMeta,
  type SkdCpnsFocusProfile,
  type SkdCpnsFormasi,
  type SkdCpnsSubtest,
} from "../../../utils/skdCpnsPresets";

export type AssessmentStandard = "kurikulum_merdeka" | "tka_bskap" | "skd_cpns";
export type CognitiveFramework = "TKA" | "BLOOM";

export interface ExternalAiPromptConfig {
  standard: AssessmentStandard;
  subject: string;
  gradeClass: string;
  topic: string;
  count: number;
  questionTypes: string[]; // e.g., ["Pilihan Ganda", "Pilihan Ganda Kompleks", "Benar/Salah", "Menjodohkan", "Isian Singkat", "Esai"]
  cognitiveFramework: CognitiveFramework;
  cognitiveLevels: string[]; // Multi-selected cognitive levels
  kisiKisi: string;
  includeVisuals: boolean; // Kompatibilitas mundur: kontrol utama Visual 2D (SVG)
  enableVisual2d?: boolean; // Sakelar eksplisit Visual 2D (SVG presisi tinggi)
  enableAnimatedSvg?: boolean; // Sub-sakelar Animasi Bergerak SVG SMIL native
  enableVisual3d?: boolean; // Sakelar eksplisit Visual 3D Interaktif (Three.js JSON)
  enableAnimated3d?: boolean; // Sub-sakelar Animasi Bergerak 3D (rotasi, orbit, osilasi, denyut, autoRotate)
  includeAudioVideo?: boolean; // Naskah percakapan / narasi listening audio & tautan media
  enableScoreWeighting?: boolean; // Pembobotan per jawaban kustom
  defaultScoreWeight?: number; // Nilai default bobot soal (misal 1-5)
  targetModel?: "chatgpt" | "gemini" | "claude" | "deepseek" | "general";

  // Khusus standar SKD CPNS
  cpnsSubtest?: SkdCpnsSubtest;
  cpnsSelectedMaterials?: string[];
  cpnsIncludeLegacyPatterns?: boolean;
  cpnsFocusProfile?: SkdCpnsFocusProfile;
  cpnsFormasi?: SkdCpnsFormasi;
}

/**
 * Modul bersama: aturan format HTML/KaTeX (tanpa markdown) yang berlaku di semua standar.
 */
const buildSharedFormattingRules = (): string => `### 🔤 ATURAN WAJIB FORMAT TEKS & TIPOGRAFI (DILARANG MENGGUNAKAN SIMBOL MARKDOWN!):
1. **DILARANG KERAS** menggunakan simbol markdown seperti tanda bintang (\`**kata**\`, \`*kata*\`) atau garis bawah (\`_kata_\`, \`__kata__\`) untuk memformat teks.
2. **WAJIB MENGGUNAKAN TAG HTML BAKU:** \`<b>teks</b>\`, \`<i>teks</i>\`, \`<u>teks</u>\`.
3. Rumus Matematika/KaTeX: Gunakan pasangan tanda dollar \`$...$\` untuk inline math dan \`$$...$$\` untuk baris rumus mandiri.`;

/**
 * Modul bersama: aturan keunikan & anti-duplikasi antar butir soal.
 */
const buildSharedDiversityRules = (contextPhrase: string): string => `### 🌟 ATURAN KEUNIKAN, VARIASI LENGKAP & ANTI-DUPLIKASI SOAL (SANGAT KETAT):
1. **Variasi Stimulus & Skenario Riil:** Setiap butir soal WAJIB menghadirkan ${contextPhrase} yang berbeda (latar, objek, kasus).
2. **Variasi Angka & Data Hitung:** DILARANG memakai angka atau rasio yang identik berulang antar soal.
3. **Variasi Pembuka Soal (Anti-Monoton):** Hindari mengulang frasa klise yang sama pada setiap soal.
4. **Bebas Kloning:** Seluruh butir soal harus orisinal dan menguji sudut pandang yang beragam.`;

/**
 * Modul bersama: Visual 2D SVG presisi dengan contoh domain yang dispesifikkan agar tidak tumpang tindih antar standar.
 */
const buildVisual2dSection = (
  standard: AssessmentStandard,
  isVisual2dActive: boolean,
  isSmilActive: boolean,
): string => {
  if (!isVisual2dActive) return "";

  const isCpns = standard === "skd_cpns";
  const stimulusTitle = isCpns
    ? "STRUKTUR BAKU ALUR SOAL DENGAN STIMULUS VISUAL:"
    : standard === "tka_bskap"
      ? "STRUKTUR BAKU ALUR SOAL DENGAN STIMULUS (STANDAR TKA):"
      : "STRUKTUR BAKU ALUR SOAL DENGAN STIMULUS VISUAL:";

  const readerLabel = isCpns ? "peserta" : standard === "tka_bskap" ? "peserta" : "murid";
  const exampleIntro = isCpns
    ? `*"Tentukan pola gambar yang tepat untuk mengisi tanda tanya pada kisi 3×3 berikut!"*`
    : `*"Perhatikan pengumuman/diagram berikut dengan saksama!"*`;
  const exampleQuestion = isCpns
    ? `*"Berdasarkan pola baris dan kolom tersebut, gambar yang paling tepat mengisi sel bertanda tanya adalah..."*`
    : `*"Berdasarkan stimulus tersebut, pernyataan atau jawaban yang paling tepat adalah..."*`;

  const domainFidelity = isCpns
    ? `6. **FIDELITAS VISUAL KHUSUS SKD CPNS (TIU FIGURAL & DATA):**
   - **Penalaran Matriks 3×3:** Gambar kisi 3×3 berbingkai tegas (\`stroke="#0F172A"\`, \`stroke-width="2"\`) dengan 8 sel terisi dan 1 sel terakhir bertanda \`?\` besar di tengah. Pola baris/kolom (overlay garis, rotasi bertahap, atau jumlah elemen) WAJIB konsisten secara geometris.
   - **Serial & Analogi Gambar:** Gambar 4 kotak sejajar + kotak \`?\` (serial) atau \`G1 : G2 = G3 : ?\` (analogi) dengan transformasi akurat (rotasi sudut pasti, pencerminan, tukar bentuk luar-dalam, atau ubah warna hitam/putih).
   - **Opsi Visual TIU Figural:** Jika pilihan A–E berupa gambar atau deskripsi visual, jelaskan rincian setiap opsi secara presisi dan konsisten dengan gambar stimulus, ATAU tampilkan panel mini berlabel \`A\`–\`E\` rapi di bawah stimulus utama bila seluruh opsi harus diamati secara visual (dengan tetap menulis label pembeda ringkas di array \`"options"\`).
   - **Tabel Data & Jaring-jaring:** Gunakan \`<table border="1" class="soal-table">\` untuk soal analisis tabel TIU; gunakan garis lipat tegas untuk jaring-jaring kubus (jika pola lama diaktifkan).
   - **DILARANG** menyisipkan ilustrasi dekoratif tidak relevan pada soal TWK/TKP yang murni berbasis studi kasus teks.`
    : standard === "tka_bskap"
      ? `6. **FIDELITAS MATEMATIS & STIMULUS AKADEMIS (TKA):**
   - **Matematika & Penalaran Kuantitatif:** Besar sudut harus proporsional dengan deskripsi soal (sudut siku-siku diberi kotak siku-siku), garis bantu putus-putus (\`stroke-dasharray="5 4"\`), dan angka label 100% identik dengan teks soal (desimal memakai tanda koma).
   - **Literasi Membaca:** Poster, infografis, tabel data, atau iklan bergaya editorial padat dengan hierarki judul–subjudul–detail tajam dan mudah dipindai.`
      : `6. **FIDELITAS VISUAL PER MATA PELAJARAN (KURIKULUM MERDEKA):**
   - **Matematika & Sains:** Besar sudut harus akurat (sudut tumpul > 90°, siku-siku berkotak), garis bantu putus-putus (\`stroke-dasharray="5 4"\`), angka label identik dengan soal, dan warna semantik pembeda (misal arteri \`#DC2626\`, vena \`#2563EB\`, daun \`#16A34A\`).
   - **Bahasa:** Poster/iklan/pengumuman bergaya buku teks modern; komik dialog memakai panel jelas dan gelembung ucapan yang muat teks.
   - **IPS / Sejarah / PPKn / PJOK / Seni:** Timeline horizontal berpanah, peta skematik + kompas mata angin, bagan alir bernomor, denah lapangan berskala, atau garis paranada 5 baris.`;

  const smilNote = isSmilActive
    ? `### 🎞️ ATURAN ANIMASI BERGERAK SVG (SMIL NATIVE TERVERIFIKASI — AKTIF):
1. **GUNAKAN SECARA SELEKTIF & RINGAN RAM:** Tambahkan animasi **HANYA pada soal yang proses geraknya membantu pemahaman konsep** (${isCpns ? "misal: peragaan rotasi bertahap atau perpindahan elemen pada TIU Figural" : "misal: perambatan gelombang, ayunan bandul, orbit, rotasi geometri, atau aliran proses"}). Batasi maksimal 2–4 elemen bergerak per SVG dan **JANGAN memakai \`<filter>\` / \`<feDropShadow>\`** di dalam SVG animasi!
2. **TAG SMIL YANG DIIZINKAN (NATIVE SAJA):** \`<animate>\`, \`<animateTransform>\`, \`<animateMotion>\`, \`<set>\`, dan \`<mpath xlink:href="#idJalur"/>\`. Gunakan \`dur="2.5s"\` s.d. \`"6s"\`, \`repeatCount="indefinite"\`.
3. **WAJIB TETAP JELAS SAAT DICETAK KE PDF:** Frame \`0s\` harus sudah menampilkan seluruh bentuk, lintasan, dan label secara utuh.
4. **LARANGAN KEAMANAN MUTLAK:** **DILARANG** memakai \`<script>\`, \`<style>\`, CSS \`@keyframes\`, \`<foreignObject>\`, maupun atribut event (\`onbegin\`, \`onend\`, \`onclick\`, \`onload\`).`
    : `- **Catatan Animasi 2D:** Buat seluruh SVG dalam bentuk **2D statis** (jangan menyisipkan tag \`<animate>\` atau animasi gerak).`;

  return `### 🖼️ ATURAN DESAIN VISUAL 2D PRESISI & ESTETIS (SVG AKTIF):
Jika butir soal membutuhkan representasi visual 2D, Anda **WAJIB MENYERTAKAN** kode SVG bermutu tinggi:

1. **${stimulusTitle}**
   - Alur penulisan butir soal bergambar WAJIB berurutan dari atas ke bawah:
     1. **Kalimat Pengantar Stimulus** (${exampleIntro}).
     2. **Stimulus Visual / Penanda \`[STIMULUS]\`** (letakkan kode SVG di properti \`"svgContent"\` dan cantumkan penanda \`[STIMULUS]\` di dalam \`"questionText"\` di antara kalimat pengantar dan kalimat pertanyaan).
     3. **Kalimat Pertanyaan Inti** (${exampleQuestion}).
   - **DILARANG KERAS** menempatkan gambar di paling bawah setelah kalimat pertanyaan!
2. **PENEMPATAN BLOK MANDIRI:**
   - Simpan kode SVG di properti \`"svgContent"\` (sangat disarankan) ATAU pada baris baru tersendiri di dalam \`"questionText"\` menggantikan \`[STIMULUS]\`.
   - **DILARANG** menyelipkan tag \`<svg>\` di tengah kalimat (*inline*).
3. **GRID KANVAS, SAFE ZONE & KONTRAS TEMA:**
   - Gunakan \`viewBox="0 0 480 320"\` (atau \`"0 0 520 340"\` jika padat) dan \`xmlns="http://www.w3.org/2000/svg"\`.
   - **SAFE MARGIN WAJIB >= 28px:** Seluruh sudut, panah, dan teks label HARUS berada di dalam area aman \`x: 28..452\` dan \`y: 28..292\`.
   - **LATAR PUTIH SOLID WAJIB (#FFFFFF):** Awali elemen gambar pertama (tepat setelah \`<defs>\`) dengan \`<rect x="0" y="0" width="480" height="320" fill="#FFFFFF"/>\` agar bebas dari Mode Gelap perangkat ${readerLabel}.
   - **DILARANG WARNA BERGANTUNG TEMA:** Jangan memakai \`currentColor\`, \`inherit\`, atau \`<text>\` tanpa \`fill\` hex eksplisit berkontras tinggi.
4. **PUSTAKA \`<defs>\` RINGAN:** Sertakan penanda panah tajam (\`<marker>\`), gradien lembut bila diperlukan, dan bayangan vektor ringan (\`<rect>\` offset abu-abu muda); **hindari** \`<filter>\`/\`<feDropShadow>\` pada SVG beranimasi.
5. **TIPOGRAFI & ANTI-TUMPANG-TINDIH:** Gunakan \`font-family="system-ui, -apple-system, sans-serif"\`, \`text-anchor\`, \`dominant-baseline="central"\`, halo putih \`paint-order="stroke" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"\`, dan jarak antarlabel minimal \`18px\`.
${domainFidelity}

${smilNote}`;
};

/**
 * Modul bersama: Visual 3D Three.js dengan konteks domain terisolasi per standar.
 */
const buildVisual3dSection = (
  standard: AssessmentStandard,
  isVisual3dActive: boolean,
  is3dAnimated: boolean,
): string => {
  if (!isVisual3dActive) return "";

  const isCpns = standard === "skd_cpns";
  const useCaseExamples = isCpns
    ? "**jaring-jaring / susunan kubus, rotasi spasial balok/prisma, atau bangun ruang geometri TIU**"
    : "**bangun ruang** (kubus/balok/prisma/limas/tabung/kerucut/bola/irisan bidang), **struktur molekul 3D**, **tata surya/gerhana**, **optik/medan magnet 3D**, atau **model anatomi/geologi 3D**";

  const subjectContextHint = isCpns
    ? `\`"geometry"\` (paling sesuai untuk soal spasial TIU)`
    : `\`"geometry" | "chemistry" | "physics" | "astronomy" | "biology" | "general"\``;

  const animationBlock = is3dAnimated
    ? `  - \`animation\` (**DISARANKAN AKTIF** untuk model dinamis): \`{ "type": "rotate_y" | "rotate_x" | "orbit" | "oscillate" | "pulse_scale", "speed": 0.5..2, "amplitude": -2..2, "axis": "x" | "y" | "z", "phase": 0..6.28, "syncGroup": "grup", "orbitRadius": 3 }\`
- **Aturan Animasi 3D Aktif:** Hidupkan rotasi/gerak yang membantu pengamatan spasial atau aktifkan \`"autoRotate": true\` agar model berputar perlahan.${isCpns ? "" : `\n- **Aturan Gerakan Beriringan 3D:** Jika dua objek bergerak dalam satu siklus yang sama (misal paru-paru & diafragma), beri \`speed\` dan \`syncGroup\` yang sama persis, lalu gunakan \`"phase": 3.1416\` untuk arah berlawanan.`}`
    : `- **Aturan Visual 3D Statis (WAJIB DIPATUHI):** Setel \`"autoRotate": false\` dan **JANGAN menyertakan properti \`"animation"\`** pada objek mana pun (pengguna tetap dapat memutar kamera secara manual).`;

  return `### 🧊 ATURAN VISUAL 3D INTERAKTIF (${is3dAnimated ? "SKEMA JSON THREE.JS + ANIMASI 3D AKTIF" : "SKEMA JSON THREE.JS MODE STATIS — TANPA ANIMASI"}):
Karena sakelar **Visual 3D** diaktifkan${is3dAnimated ? " beserta opsi **Animasikan 3D**" : " (dengan opsi **Animasikan 3D NONAKTIF**)"}, untuk butir soal yang membutuhkan pemahaman ruang 3D (contoh: ${useCaseExamples}), sertakan properti \`"visualStimulusType": "scene_3d"\` dan objek \`"scene3d"\` (JANGAN menulis kode JavaScript Three.js!).

**SPESIFIKASI SKEMA JSON \`scene3d\`:**
- \`title\` (string ringkas) & \`caption\` (keterangan singkat, opsional)
- \`subjectContext\`: ${subjectContextHint}
- \`environment\`: \`"studio" | "science_lab" | "solar_space"\`
- \`background\`: \`"light_studio" | "neutral_grid" | "space_dark"\` (pakai \`"light_studio"\` agar bersih & jelas!)
- \`autoRotate\`: \`boolean\` (${is3dAnimated ? "`true` boleh digunakan untuk memutar model pelan secara keseluruhan" : "WAJIB `false` atau dihilangkan karena animasi 3D sedang NONAKTIF"})
- \`camera\`: \`{ "position": [x, y, z], "target": [0, 0, 0], "presets": [{ "label": "Isometrik", "position": [5.5, 4.2, 6.2] }, { "label": "Depan", "position": [0, 1.2, 7.5] }, { "label": "Atas", "position": [0, 8, 0.01] }] }\`
- \`objects\`: array objek 3D (maksimal 48 objek), tiap objek memiliki \`type\` (\`"box" | "cylinder" | "cone" | "sphere" | "torus" | "prism" | "pyramid" | "capsule" | "tube_curve" | "plane" | "wireframe_edges" | "axis_helper" | "grid_floor" | "vector_arrow" | "orbit_ring"\`), \`position\`, \`rotation\`, \`scale\`, \`dimensions\`, \`material\` (\`preset: "matte" | "glossy" | "metallic" | "glass" | "wood" | "wireframe"\`, \`color\`, \`opacity\`), dan \`showEdges: true\` + \`edgeColor: "#0F172A"\`.
${animationBlock}
- \`labels\`: array pin anotasi 3D (maksimal 16 pin) berbentuk \`{ "text": "Sisi A", "position": [x, y, z], "color": "#4F46E5" }\`.
- **Catatan Cetak PDF:** Sistem otomatis mengubah \`scene3d\` menjadi proyeksi isometrik statis saat dicetak.`;
};

const buildVisualModeRouter = (
  standard: AssessmentStandard,
  isVisual2dActive: boolean,
  isSmilActive: boolean,
  isVisual3dActive: boolean,
  is3dAnimated: boolean,
): string => {
  const isCpns = standard === "skd_cpns";
  if (isVisual2dActive && isVisual3dActive) {
    return `### 🧭 PANDUAN MEMILIH VISUAL 2D vs VISUAL 3D:
- Gunakan **Visual 2D (\`svgContent\`${isSmilActive ? " + animasi SMIL" : ", statis"})** untuk: ${isCpns ? "analogi gambar, serial gambar, penalaran matriks 3×3, serta diagram datar TIU" : "grafik, diagram alir, poster, peta datar, koordinat 2D, rangkaian datar, dan bangun datar"}.
- Gunakan **Visual 3D (\`scene3d\` + \`"visualStimulusType": "scene_3d"\`${is3dAnimated ? " + animasi 3D" : ", statis"})** untuk: ${isCpns ? "visualisasi kubus/jaring-jaring & rotasi bangun ruang TIU" : "bangun ruang 3D, irisan bidang, struktur molekul 3D, tata surya, optik/vektor 3D"}.
- Pilih **salah satu** jenis visual terbaik pada soal yang memerlukannya (atau tanpa visual jika soal murni teks/tabel HTML).`;
  }
  if (!isVisual2dActive && !isVisual3dActive) {
    return `- **Stimulus Visual:** Fokus pada narasi teks atau tabel HTML terstruktur (\`<table border="1" class="soal-table">...</table>\`). Jangan membuat kode SVG maupun objek \`scene3d\`.`;
  }
  if (!isVisual2dActive && isVisual3dActive) {
    return `- **Stimulus Non-3D:** Gunakan narasi teks atau tabel HTML terstruktur untuk soal yang tidak membutuhkan objek ruang 3D (jangan membuat \`<svg>\` karena Visual 2D nonaktif).`;
  }
  return "";
};

const buildScene3dExampleSnippet = (
  isVisual2dActive: boolean,
  isVisual3dActive: boolean,
  is3dAnimated: boolean,
  isCpns: boolean,
): string => {
  if (isVisual3dActive) {
    const title = isCpns ? "Model 3D Bangun Ruang TIU" : "Model 3D Bangun Ruang / Konsep";
    const animPart = is3dAnimated
      ? `, "animation": { "type": "rotate_y", "speed": 0.5 }`
      : "";
    const autoRot = is3dAnimated ? "true" : "false";
    const caption = is3dAnimated
      ? "Amati animasi dan putar objek untuk melihat setiap sisi."
      : "Putar objek secara manual untuk mengamati rusuk dan sisi.";
    return `,\n    "visualStimulusType": "scene_3d",\n    "scene3d": {\n      "title": "${title}${is3dAnimated ? " (Animasi)" : ""}",\n      "caption": "${caption}",\n      "subjectContext": "geometry",\n      "environment": "studio",\n      "background": "light_studio",\n      "autoRotate": ${autoRot},\n      "objects": [\n        { "type": "box", "position": [0, 0, 0], "dimensions": { "width": 3, "height": 2, "depth": 2 }, "material": { "preset": "glass", "color": "#4F46E5", "opacity": 0.28 }, "showEdges": true, "edgeColor": "#0F172A"${animPart} },\n        { "type": "tube_curve", "dimensions": { "points": [[-1.5, -1, -1], [1.5, 1, 1]], "tube": 0.05 }, "material": { "preset": "glossy", "color": "#DC2626" } }\n      ],\n      "labels": [\n        { "text": "${isCpns ? "Sisi A" : "p = 12 cm"}", "position": [0, -1.25, 1.15], "color": "#1E293B" },\n        { "text": "Diagonal Ruang", "position": [0.2, 0.2, 0.2], "color": "#DC2626" }\n      ]\n    }`;
  }
  if (isVisual2dActive) {
    return `,\n    "visualStimulusType": "ai_svg",\n    "svgContent": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 480 320\\"><defs><marker id=\\"arrow\\" viewBox=\\"0 0 10 10\\" refX=\\"8\\" refY=\\"5\\" markerWidth=\\"6\\" markerHeight=\\"6\\" orient=\\"auto-start-reverse\\"><path d=\\"M 0 1 L 9 5 L 0 9 z\\" fill=\\"#1E293B\\"/></marker></defs><rect x=\\"0\\" y=\\"0\\" width=\\"480\\" height=\\"320\\" rx=\\"14\\" fill=\\"#FFFFFF\\" stroke=\\"#E2E8F0\\" stroke-width=\\"1.5\\"/>...</svg>"`;
  }
  return "";
};

/**
 * Builder terisolasi penuh khusus standar SKD CPNS (CAT BKN, KepmenPANRB 674/2026).
 * Nol kebocoran istilah Kurikulum Merdeka maupun TKA BSKAP.
 */
const buildSkdCpnsPrompt = (config: ExternalAiPromptConfig): string => {
  const {
    count = 10,
    kisiKisi = "",
    includeVisuals = true,
    enableVisual2d,
    enableAnimatedSvg = false,
    enableVisual3d = false,
    enableAnimated3d = false,
    cpnsSubtest = "CAMPURAN",
    cpnsSelectedMaterials,
    cpnsIncludeLegacyPatterns = false,
    cpnsFocusProfile = "STANDAR_CAT",
    cpnsFormasi = "umum",
  } = config;

  const isVisual2dActive = enableVisual2d !== undefined ? enableVisual2d : includeVisuals;
  const isSmilActive = isVisual2dActive && Boolean(enableAnimatedSvg);
  const isVisual3dActive = Boolean(enableVisual3d);
  const is3dAnimated = isVisual3dActive && Boolean(enableAnimated3d);

  const dist = computeSkdCpnsDistribution(count, cpnsSubtest);
  const formasiMeta = getSkdCpnsFormasiMeta(cpnsFormasi);
  const focusMeta = getSkdCpnsFocusMeta(cpnsFocusProfile);

  const allowedMaterials = getMaterialsForSubtest(cpnsSubtest, cpnsIncludeLegacyPatterns);
  const fallbackIds = getDefaultSkdCpnsMaterialIds(cpnsSubtest, cpnsIncludeLegacyPatterns);
  const activeMaterialIds =
    cpnsSelectedMaterials && cpnsSelectedMaterials.length > 0
      ? cpnsSelectedMaterials
      : fallbackIds;
  const activeMaterials = allowedMaterials.filter((m) => activeMaterialIds.includes(m.id));
  const materialsToList = activeMaterials.length > 0 ? activeMaterials : allowedMaterials;

  const subtestLabel =
    cpnsSubtest === "CAMPURAN"
      ? "Paket Campuran SKD (Proporsi Resmi 30 TWK : 35 TIU : 45 TKP)"
      : `${SKD_CPNS_SUBTEST_META[cpnsSubtest].shortLabel} — ${SKD_CPNS_SUBTEST_META[cpnsSubtest].fullName}`;

  const distributionLines: string[] = [];
  if (dist.twk > 0) distributionLines.push(`  - **TWK (Tes Wawasan Kebangsaan):** tepat **${dist.twk} butir** (Benar: 5, Salah/Kosong: 0)`);
  if (dist.tiu > 0) distributionLines.push(`  - **TIU (Tes Intelegensia Umum):** tepat **${dist.tiu} butir** (Benar: 5, Salah/Kosong: 0)`);
  if (dist.tkp > 0) distributionLines.push(`  - **TKP (Tes Karakteristik Pribadi):** tepat **${dist.tkp} butir** (Skor berjenjang 1 s.d. 5 per opsi, Kosong: 0)`);

  const groupedMaterials = new Map<string, string[]>();
  for (const mat of materialsToList) {
    const list = groupedMaterials.get(mat.group) || [];
    const badge = mat.tag ? ` [${mat.tag}]` : "";
    list.push(`  - **${mat.label}${badge}:** ${mat.indicators}`);
    groupedMaterials.set(mat.group, list);
  }
  const materialsBlock = Array.from(groupedMaterials.entries())
    .map(([group, lines]) => `- **${group}:**\n${lines.join("\n")}`)
    .join("\n");

  const patternRules: string[] = [];
  if (dist.twk > 0) {
    patternRules.push(`### 🇮🇩 ATURAN POLA & KUALITAS SOAL TWK (${dist.twk} butir):
1. Wajib menggunakan **5 pilihan jawaban (A–E)** dengan **tepat 1 kunci benar** (\`"scoreWeight": 5\`, \`"useCustomWeights": false\`).
2. Gunakan nama materi resmi terbaru 2026: **Empat Konsensus Kebangsaan** (Pancasila, UUD 1945, NKRI, Bhinneka Tunggal Ika) dan **Bahasa Indonesia** (EYD V & KBBI).
3. Prioritaskan **studi kasus penerapan** (konflik kepentingan, gratifikasi/UPG/KPK, netralitas ASN, laporan perjalanan dinas *at cost*, anti-hoaks SARA digital, *cyber hygiene*, pasal UUD 1945 & pengamalan sila Pancasila) ketimbang sekadar hafalan tahun mentah.
4. Untuk materi Bahasa Indonesia, patuhi kaidah **EYD V & KBBI** terbaru (mis. kata baku: *apotek, risiko, analisis, kuartal, prioritas, izin, menyeberangi*; kalimat efektif bebas pleonasme/subjek berpreposisi).`);
  }

  if (dist.tiu > 0) {
    patternRules.push(`### 🧠 ATURAN POLA & KUALITAS SOAL TIU (${dist.tiu} butir):
1. Wajib menggunakan **5 pilihan jawaban (A–E)** dengan **tepat 1 kunci benar** (\`"scoreWeight": 5\`, \`"useCustomWeights": false\`).
2. **Penalaran Induktif (tipe baru 2026):** Kesimpulan induktif WAJIB bersifat **probabilistik** (*cenderung, kemungkinan besar, paling berpeluang benar*) — **DILARANG** menjadikan kalimat berklaim mutlak (*pasti, tepat, selalu*) sebagai kunci benar!
3. **Silogisme & Penalaran Analitis:** Pastikan hanya ada **1 simpulan valid secara logika formal** (cek *modus tollens*, kontraposisi \`P→Q ≡ ¬Q→¬P\`, De Morgan, dan verifikasi setiap kendala jadwal/posisi duduk tanpa solusi ganda).
4. **Perbandingan Kuantitatif (2 & 3 data):** Bila persamaan memiliki dua kemungkinan akar (mis. \`x² = 49\`), kunci yang tepat adalah *"Hubungan tidak dapat ditentukan"*.
5. **Kecukupan Data (*Data Sufficiency*):** Gunakan 5 opsi baku: (A) Pernyataan (1) saja cukup; (B) Pernyataan (2) saja cukup; (C) Kedua pernyataan bersama-sama cukup; (D) Masing-masing cukup sendiri; (E) Pernyataan (1) dan (2) tidak cukup.
6. **Berhitung, Deret & Soal Cerita:** Verifikasi ulang setiap perhitungan numerik secara eksak. Pastikan tidak ada ambiguitas pola deret (sertakan suku secukupnya agar pola tunggal).
7. **Figural:** ${isVisual2dActive ? "Sertakan SVG 2D presisi untuk Analogi Gambar, Penalaran Matriks 3×3 (baru 2026), atau Serial Gambar." : "Gunakan deskripsi verbal-visual yang terstruktur dan jelas karena Visual 2D SVG sedang nonaktif."}
8. ${cpnsIncludeLegacyPatterns ? "**Pola Lama 2021–2024 AKTIF:** Anda diperbolehkan menyertakan sebagian kecil soal Analogi Kata (2/3 unsur), Ketidaksamaan Gambar, atau Jaring-jaring Kubus sesuai materi terpilih." : "**Fokus Kisi-Kisi 2026:** Jangan membuat soal Analogi Kata maupun Ketidaksamaan Gambar karena sudah diganti oleh Penalaran Induktif dan Penalaran Matriks 3×3."}`);
  }

  if (dist.tkp > 0) {
    patternRules.push(`### 🤝 ATURAN POLA & PEMBOBOTAN KHUSUS TKP (${dist.tkp} butir):
1. Wajib menggunakan **5 pilihan jawaban (A–E)** tanpa ada jawaban yang benar-benar salah (selama dijawab bernilai **1 s.d. 5**, kosong = 0).
2. **SKEMA BOBOT BERJENJANG WAJIB:**
   - Setel \`"useCustomWeights": true\` dan \`"scoreWeight": 1\`.
   - Setel \`"optionWeights"\` berupa array **5 bilangan bulat unik hasil permutasi \`[1, 2, 3, 4, 5]\`** (setiap angka 1, 2, 3, 4, dan 5 muncul tepat sekali!).
   - **ACAK posisi opsi bernilai 5** di antara A, B, C, D, dan E agar pola jawaban tidak selalu berada di satu huruf!
   - Setel \`"correctAnswer"\` ke huruf opsi yang memperoleh nilai **5**.
3. **Kualitas Pengecoh TKP (Realistis & Berjenjang):**
   - **Skor 5:** Solutif tuntas, proaktif, taat aturan & kewenangan, empatik/komunikatif, kolaboratif, serta berorientasi perbaikan berkelanjutan.
   - **Skor 4:** Baik dan tepat sasaran, tetapi kurang lengkap (misal belum menindaklanjuti, kurang koordinasi, atau kurang langkah pencegahan).
   - **Skor 3:** Cukup aman/normatif tetapi pasif atau menunggu arahan.
   - **Skor 2:** Kurang efektif, defensif ringan, atau menyelesaikan masalah secara sepihak.
   - **Skor 1:** Menghindari tanggung jawab, melanggar prosedur/etika/netralitas, atau memperburuk konflik.
   - Hindari opsi skor 1 yang terlalu karikatur/konyol sehingga terlalu mudah ditebak.`);
  }

  const ruleReferenceLabel = cpnsIncludeLegacyPatterns
    ? "KepmenPANRB No. 674 Tahun 2026 (+ Opsi Pola Lama 2021–2024 / PermenPANRB 27/2021 & KepmenPANRB 321/2024)"
    : "KepmenPANRB No. 674 Tahun 2026 (Struktur CAT BKN 110 Soal)";

  const visualInstruction = [
    buildVisual2dSection("skd_cpns", isVisual2dActive, isSmilActive),
    buildVisual3dSection("skd_cpns", isVisual3dActive, is3dAnimated),
    buildVisualModeRouter("skd_cpns", isVisual2dActive, isSmilActive, isVisual3dActive, is3dAnimated),
  ]
    .filter(Boolean)
    .join("\n\n");

  const visualSnippet = buildScene3dExampleSnippet(
    isVisual2dActive,
    isVisual3dActive,
    is3dAnimated,
    true,
  );

  const jsonExamples: string[] = [];
  if (dist.twk > 0) {
    jsonExamples.push(`  {
    "questionText": "Tuliskan studi kasus atau pertanyaan TWK di sini (DILARANG menuliskan pilihan A–E di dalam questionText!).",
    "questionType": "MULTIPLE_CHOICE",
    "scoreWeight": 5,
    "useCustomWeights": false,
    "options": [
      "Opsi A",
      "Opsi B",
      "Opsi C",
      "Opsi D",
      "Opsi E"
    ],
    "correctAnswer": "C",
    "category": "TWK - Integritas",
    "level": "${focusMeta.label}",
    "kisiKisi": "TWK | Integritas — Konflik kepentingan dalam pengadaan barang/jasa",
    "explanation": "Alasan tepat mengapa opsi C benar serta analisis singkat mengapa opsi lain kurang tepat.",
    "solutionSteps": "Identifikasi nilai kunci -> Uji tiap opsi terhadap aturan/konsep -> Pilih tindakan paling akuntabel.",
    "hint": "Fokus pada prinsip transparansi dan pencegahan konflik kepentingan."
  }`);
  }
  if (dist.tiu > 0) {
    const tiuText =
      isVisual2dActive || isVisual3dActive
        ? `Perhatikan stimulus berikut dengan saksama!\\n\\n[STIMULUS]\\n\\nBerdasarkan pola tersebut, jawaban yang paling tepat adalah...`
        : `Tuliskan premis/data numerik/pernyataan TIU di sini (DILARANG menuliskan pilihan A–E di dalam questionText!).`;
    jsonExamples.push(`  {
    "questionText": "${tiuText}",
    "questionType": "MULTIPLE_CHOICE",
    "scoreWeight": 5,
    "useCustomWeights": false,
    "options": [
      "Opsi A",
      "Opsi B",
      "Opsi C",
      "Opsi D",
      "Opsi E"
    ],
    "correctAnswer": "B"${visualSnippet},
    "category": "TIU - Numerik",
    "level": "${focusMeta.label}",
    "kisiKisi": "TIU | Perbandingan Kuantitatif / Penalaran Induktif / Matriks 3x3",
    "explanation": "Penjabaran logika atau perhitungan eksak dengan KaTeX $rumus$ hingga memperoleh jawaban B.",
    "solutionSteps": "Langkah 1: ... Langkah 2: ... Langkah 3: ...",
    "hint": "Periksa hubungan antarvariabel sebelum melakukan perhitungan panjang."
  }`);
  }
  if (dist.tkp > 0) {
    jsonExamples.push(`  {
    "questionText": "Tuliskan situasi kerja ASN untuk TKP di sini (DILARANG menuliskan pilihan A–E di dalam questionText!).",
    "questionType": "MULTIPLE_CHOICE",
    "scoreWeight": 1,
    "useCustomWeights": true,
    "options": [
      "Tindakan opsi A",
      "Tindakan opsi B",
      "Tindakan opsi C",
      "Tindakan opsi D",
      "Tindakan opsi E"
    ],
    "optionWeights": [2, 5, 3, 1, 4],
    "correctAnswer": "B",
    "category": "TKP - Pelayanan Publik",
    "level": "${focusMeta.label}",
    "kisiKisi": "TKP | Pelayanan Publik — Penanganan keluhan & kelompok rentan",
    "explanation": "Urutan skor: B (5) paling solutif dan empatik; E (4) baik namun kurang langkah tindak lanjut; C (3) normatif pasif; A (2) kurang efektif; D (1) tidak sesuai prosedur.",
    "solutionSteps": "Bandingkan tiap opsi berdasarkan empati, kepatuhan prosedur, koordinasi, dan ketuntasan solusi.",
    "hint": "Pilih tindakan paling proaktif, solutif, dan sesuai kewenangan ASN."
  }`);
  }

  return `Anda adalah Penyusun Soal Ahli Seleksi Kompetensi Dasar (SKD) CPNS berstandar Computer Assisted Test (CAT) Badan Kepegawaian Negara (BKN), yang menguasai regulasi **${ruleReferenceLabel}** beserta pola evaluasi TWK, TIU, dan TKP.

Tolong buatkan **TOTAL TEPAT ${count} butir soal SKD CPNS** orisinal berkualitas tinggi dengan spesifikasi resmi berikut:

### 📋 SPESIFIKASI PAKET SOAL SKD CPNS:
- **Standar Acuan:** ${ruleReferenceLabel}
- **Format Ujian Resmi:** CAT BKN · **5 pilihan jawaban (A–E)** · **Tanpa pengurangan nilai (minus)** · Standar paket penuh 110 soal / ${SKD_CPNS_DURATION_MINUTES} menit (${SKD_CPNS_DURATION_DISABILITY_MINUTES} menit untuk disabilitas sensorik netra) · Skor maks. 550.
- **Jalur Formasi Acuan Ambang Batas:** ${formasiMeta.label} (${formasiMeta.summary})
- **Fokus Subtes:** ${subtestLabel}
- **Distribusi Jumlah Soal Wajib:**
${distributionLines.join("\n")}
- **Profil Kedalaman & Pola Soal:** ${focusMeta.label} — ${focusMeta.promptInstruction}
- **Konfigurasi Stimulus Visual:** Visual 2D SVG (${isVisual2dActive ? "AKTIF" : "NONAKTIF"})${isVisual2dActive ? ` | Animasikan 2D / SMIL (${isSmilActive ? "AKTIF" : "NONAKTIF"})` : ""} | Visual 3D Three.js (${isVisual3dActive ? "AKTIF" : "NONAKTIF"})${isVisual3dActive ? ` | Animasikan 3D (${is3dAnimated ? "AKTIF" : "NONAKTIF"})` : ""}
${kisiKisi.trim() ? `- **Catatan Tambahan / Indikator Khusus:** ${kisiKisi.trim()}` : ""}

### 🗂️ MATERI & KISI-KISI BAKU SKD CPNS YANG WAJIB DIACU:
${materialsBlock}

### ⛔ ATURAN KETAT BENTUK SOAL (KHUSUS SKD CPNS CAT BKN):
1. SEMUA butir soal WAJIB bertipe \`"MULTIPLE_CHOICE"\` dengan **TEPAT 5 pilihan jawaban (A, B, C, D, E)**.
2. **DILARANG** membuat bentuk soal lain (seperti PG Kompleks, Benar/Salah, Menjodohkan, Isian Singkat, Esai, maupun Kuisioner).
3. **Kolom \`"category"\` WAJIB** diawali kode subtes (\`"TWK - ..."\`, \`"TIU - ..."\`, atau \`"TKP - ..."\`) agar sistem mudah memetakan dan memvalidasi bobot nilai tiap subtes.
4. **DILARANG** menuliskan pilihan A–E atau kode kunci/skor di dalam \`"questionText"\`. Seluruh opsi hanya masuk ke array \`"options"\`.
5. Jangan menambahkan kalimat instruksi seperti *"pilih lebih dari satu jawaban"*.

${patternRules.join("\n\n")}

${buildSharedFormattingRules()}

${buildSharedDiversityRules("skenario tugas ASN, data kasus, atau konteks permasalahan")}

${visualInstruction}

### 💡 ATURAN WAJIB PEMBAHASAN SKD CPNS:
1. **Setiap butir soal WAJIB menyertakan \`explanation\` dan \`solutionSteps\`.**
2. Untuk **TWK & TIU:** Uraikan alasan tepat kunci benar (pasal/konsep/EYD V/logika/rumus KaTeX \`$rumus$\`) dan alasan singkat mengapa pengecoh utama salah.
3. Untuk **TKP:** WAJIB cantumkan **urutan lengkap poin 5 → 4 → 3 → 2 → 1** beserta alasan singkat pembeda setiap opsi!

---

### ⚠️ PETUNJUK FORMAT OUTPUT (SANGAT PENTING):
Kembalikan HASIL AKHIR berupa **KODE JSON MURNI** di dalam blok kode \`\`\`json ... \`\`\` tanpa kata pengantar atau penutup tambahan, agar langsung terbaca oleh importer.

CONTOH SKEMA JSON KHUSUS SKD CPNS (SESUAI SUBTES TERPILIH):

\`\`\`json
[
${jsonExamples.join(",\n")}
]
\`\`\`

Pastikan jumlah total tepat **${count} butir** (${dist.twk > 0 ? `TWK: ${dist.twk}` : ""}${dist.twk > 0 && (dist.tiu > 0 || dist.tkp > 0) ? ", " : ""}${dist.tiu > 0 ? `TIU: ${dist.tiu}` : ""}${dist.tiu > 0 && dist.tkp > 0 ? ", " : ""}${dist.tkp > 0 ? `TKP: ${dist.tkp}` : ""}), setiap soal memiliki tepat 5 opsi A–E, pembobotan TWK/TIU = 5 dan TKP = permutasi [1,2,3,4,5], serta tidak ada pola atau angka yang terduplikasi!`;
};

/**
 * Builder terisolasi untuk standar Kurikulum Merdeka dan TKA BSKAP (tanpa tumpang tindih).
 */
const buildSchoolStandardPrompt = (config: ExternalAiPromptConfig): string => {
  const {
    standard,
    subject = "Umum",
    gradeClass = "Kelas 6 SD (Fase C)",
    topic = "Materi Utama",
    count = 5,
    questionTypes = ["Pilihan Ganda"],
    cognitiveFramework = "TKA",
    cognitiveLevels = ["Level 2 - Penerapan", "Level 3 - Penalaran"],
    kisiKisi = "",
    includeVisuals = true,
    enableVisual2d,
    enableAnimatedSvg = false,
    enableVisual3d = false,
    enableAnimated3d = false,
    includeAudioVideo = false,
  } = config;

  const isKm = standard === "kurikulum_merdeka";
  const isVisual2dActive = enableVisual2d !== undefined ? enableVisual2d : includeVisuals;
  const isSmilActive = isVisual2dActive && Boolean(enableAnimatedSvg);
  const isVisual3dActive = Boolean(enableVisual3d);
  const is3dAnimated = isVisual3dActive && Boolean(enableAnimated3d);

  const validTypes = questionTypes.length > 0 ? questionTypes : ["Pilihan Ganda"];
  const typesFormatted = validTypes.join(", ");
  const levelsFormatted =
    cognitiveLevels.length > 0
      ? cognitiveLevels.join(", ")
      : cognitiveFramework === "TKA"
        ? "Level 2 - Penerapan, Level 3 - Penalaran"
        : "C3 - Mengaplikasikan, C4 - Menganalisis";

  const standardIntro = isKm
    ? `Anda adalah Guru Ahli Pengembang Asesmen Kurikulum Merdeka (Master Item Writer) yang bertugas menyusun instrumen asesmen pembelajaran kontekstual berbasis Capaian Pembelajaran (CP), Tujuan Pembelajaran (TP), dan penguatan Profil Pelajar Pancasila.`
    : `Anda adalah Penulis Soal Ahli Tes Kemampuan Akademik (TKA) yang bertugas menyusun soal berstandar nasional sesuai Keputusan Kepala BSKAP No. 047/H/AN/2025.`;

  const standardLabel = isKm
    ? "Kurikulum Merdeka (Capaian Pembelajaran CP/TP)"
    : "Tes Kemampuan Akademik (TKA) BSKAP No. 047/H/AN/2025";

  const standardPrinciples = isKm
    ? `### 🎯 PRINSIP PENYUSUNAN SOAL (KURIKULUM MERDEKA):
1. Mengukur pemahaman konsep bermakna dan keterampilan berpikir kritis/analitis (bukan sekadar menghafal rumus).
2. Kontekstual & Autentik: Hubungkan soal dengan kehidupan sehari-hari murid di Indonesia, lingkungan lokal, budaya, atau isu sains/sosial yang realistis.
3. Konstruktif: Soal mendidik, menggunakan bahasa santun, inklusif, dan ramah anak.`
    : `### 🎯 PRINSIP PENYUSUNAN SOAL (STANDAR TKA BSKAP):
1. Menguji penalaran akademis tingkat tinggi (HOTS/MOTS kontekstual) dan pemecahan masalah non-rutin.
2. Mematuhi format baku Pusmendik: Bahasa lugas, stimulus padat, dan kunci jawaban bebas ambiguitas matematis/logika.
3. Desimal menggunakan tanda koma (misal $0,5$ atau $4\\frac{3}{4}$), satuan baku internasional.`;

  const visualInstruction = [
    buildVisual2dSection(standard, isVisual2dActive, isSmilActive),
    buildVisual3dSection(standard, isVisual3dActive, is3dAnimated),
    buildVisualModeRouter(standard, isVisual2dActive, isSmilActive, isVisual3dActive, is3dAnimated),
  ]
    .filter(Boolean)
    .join("\n\n");

  const isLanguageOrArts = /bahasa|inggris|indonesia|seni|listening|menyimak/i.test(subject + " " + topic);
  const audioVideoInstruction = (includeAudioVideo || isLanguageOrArts)
    ? `### 🎧 ATURAN KETAT SOAL MENYIMAK (AUDIO LISTENING COMPREHENSION):
Karena opsi audio/listening aktif atau materi berkaitan dengan keterampilan menyimak/bahasa:
1. **PENENTUAN POSISI AUDIO DI BARIS SOAL (\`[AUDIO_STIMULUS]\`):**
   - Tentukan letak pemutar audio di dalam \`questionText\` menggunakan penanda \`[AUDIO_STIMULUS]\`.
   - Contoh: *"Dengarkan audio percakapan berikut secara seksama!\\n\\n[AUDIO_STIMULUS]\\n\\nWhat is the main topic discussed by the speakers?"*
2. **DILARANG KERAS MENULISKAN NASKAH DI questionText:**
   - Jangan menuliskan transkrip dialog (seperti "Speaker A: ... Speaker B: ...") di dalam \`questionText\`.
3. **NASKAH AUDIO WAJIB DISIMPAN EKSKLUSIF DI \`"listeningScript"\`.**
4. **Tautan Media Opsional (\`audioUrl\` / \`videoUrl\`):** Isi string kosong \`""\` jika tidak memiliki tautan berkas audio/video publik langsung.\n`
    : "";

  const structureAndAntiDuplicationRules = `### 🚫 ATURAN KETAT STRUKTUR TEKS SOAL & ANTI-DUPLIKASI (SANGAT PENTING):
1. **DILARANG KERAS MENULISKAN OPSI JAWABAN (A, B, C, D) DI DALAM questionText:**
   - Pada soal Pilihan Ganda & Pilihan Ganda Kompleks: \`questionText\` HANYA berisi narasi stimulus, gambar/tabel, dan kalimat pertanyaan penutup. Seluruh opsi HANYA masuk ke array \`options\`.
2. **DILARANG KERAS MENULISKAN BUTIR PERNYATAAN (1, 2, 3...) DI DALAM questionText UNTUK SOAL BENAR/SALAH:**
   - Seluruh butir pernyataan HANYA dimasukkan ke dalam array \`trueFalseRows\`.
${includeAudioVideo || isLanguageOrArts ? "3. **DILARANG KERAS MENULISKAN TEKS DIALOG LISTENING DI DALAM questionText:** Transkrip WAJIB disimpan di `\"listeningScript\"`.\n4." : "3."} **KONSISTENSI NOTASI MATEMATIKA & SATUAN:**
   - Gunakan format KaTeX yang konsisten antara badan soal, visual, dan opsi jawaban.`;

  const hasPgTunggal = validTypes.includes("Pilihan Ganda");
  const hasPgKompleks = validTypes.includes("Pilihan Ganda Kompleks");
  const hasBenarSalah = validTypes.includes("Benar/Salah");
  const hasMenjodohkan = validTypes.includes("Menjodohkan");
  const hasIsian = validTypes.includes("Isian Singkat");
  const hasEsai = validTypes.includes("Esai");
  const hasKuisioner = validTypes.includes("Kuisioner");

  let strictTypeRules = `### ⛔ ATURAN KETAT BENTUK SOAL (DILARANG MEMBUAT BENTUK SOAL LAIN!):\n`;
  strictTypeRules += `1. Anda HANYA DIIZINKAN membuat bentuk soal berikut: **${typesFormatted}**.\n`;
  strictTypeRules += `2. DILARANG KERAS menghasilkan bentuk soal yang TIDAK ADA dalam daftar pilihan di atas!\n`;

  if (hasPgTunggal && !hasPgKompleks) {
    strictTypeRules += `3. **PILIHAN GANDA (PG):** SEMUA butir PG WAJIB bertipe \`"MULTIPLE_CHOICE"\` dengan **TEPAT 1 KUNCI JAWABAN BENAR** (mis. \`"A"\`).\n`;
  } else if (hasPgKompleks && !hasPgTunggal) {
    strictTypeRules += `3. **PILIHAN GANDA KOMPLEKS (PGK MCMA):** Gunakan tipe \`"COMPLEX_MULTIPLE_CHOICE"\` dengan 2 atau lebih jawaban benar (mis. \`"A,C"\`).\n`;
  } else if (hasPgTunggal && hasPgKompleks) {
    strictTypeRules += `3. **PILIHAN GANDA BIASA vs KOMPLEKS:** PG biasa memakai \`"MULTIPLE_CHOICE"\` (1 kunci), sedangkan PG Kompleks memakai \`"COMPLEX_MULTIPLE_CHOICE"\` (multi-kunci).\n`;
  }

  if (hasKuisioner) {
    strictTypeRules += `4. **KUISIONER / ANGKET:** Gunakan tipe \`"QUESTIONNAIRE"\`, \`"questionnaireFormat": "scale"\`, \`"isReflective": true\`, dan \`"correctAnswer": ""\`.\n`;
  }

  const markerRuleLines: string[] = [];
  if (hasPgTunggal) markerRuleLines.push(`- **\`MULTIPLE_CHOICE\`:** ${QUESTION_TYPE_MARKER_META.MULTIPLE_CHOICE.promptRule}`);
  if (hasPgKompleks) markerRuleLines.push(`- **\`COMPLEX_MULTIPLE_CHOICE\`:** ${QUESTION_TYPE_MARKER_META.COMPLEX_MULTIPLE_CHOICE.promptRule}`);
  if (hasBenarSalah) markerRuleLines.push(`- **\`TRUE_FALSE\`:** ${QUESTION_TYPE_MARKER_META.TRUE_FALSE.promptRule}`);
  if (hasMenjodohkan) markerRuleLines.push(`- **\`MATCHING\`:** ${QUESTION_TYPE_MARKER_META.MATCHING.promptRule}`);
  if (hasIsian) markerRuleLines.push(`- **\`FILL_IN_THE_BLANK\`:** ${QUESTION_TYPE_MARKER_META.FILL_IN_THE_BLANK.promptRule}`);
  if (hasEsai) markerRuleLines.push(`- **\`ESSAY\`:** ${QUESTION_TYPE_MARKER_META.ESSAY.promptRule}`);
  if (hasKuisioner) markerRuleLines.push(`- **\`QUESTIONNAIRE\`:** ${QUESTION_TYPE_MARKER_META.QUESTIONNAIRE.promptRule}`);

  const specialTypeTaggingRules =
    markerRuleLines.length > 0
      ? `### 🏷️ ATURAN PENANDAAN & TEKS KHUSUS TIAP BENTUK SOAL (WAJIB DIPATUHI):
Agar sistem impor dan peserta ujian langsung mengenali soal khusus, beri penanda tipe yang tepat dan **WAJIB tuliskan teks instruksi khusus di akhir \`questionText\`** memakai tag \`<i>(...)</i>\` (bukan di \`hint\`). Anda juga boleh mengisi properti opsional \`"questionInstruction"\` tanpa tanda kurung:
${markerRuleLines.join("\n")}
- **Catatan Penting:** Jangan menaruh tag kurung siku mentah seperti \`[PGK]\` di dalam kalimat; gunakan kolom \`"questionType"\` dan kalimat instruksi \`<i>(...)</i>\` di atas.`
      : "";

  const weightingRules = config.enableScoreWeighting
    ? `### ⚖️ ATURAN WAJIB PEMBOBOTAN PER OPSI JAWABAN (AKTIF):
Sertakan \`"useCustomWeights": true\` serta \`"optionWeights"\` (untuk PG/PGK/Kuisioner), \`"trueWeight"/"falseWeight"\` (untuk Benar/Salah), atau \`"weight"\` per pasangan (untuk Menjodohkan), dengan \`"scoreWeight": 1\`.\n`
    : "";

  const visualSnippet = buildScene3dExampleSnippet(
    isVisual2dActive,
    isVisual3dActive,
    is3dAnimated,
    false,
  );

  const jsonExamples: string[] = [];

  if (hasPgTunggal) {
    const defaultPgText = isVisual2dActive || isVisual3dActive
      ? `Perhatikan stimulus visual berikut dengan saksama!\\n\\n[STIMULUS]\\n\\nBerdasarkan stimulus tersebut, pernyataan atau jawaban yang paling tepat adalah ....`
      : `Tuliskan stimulus narasi & pertanyaan penutup di sini (DILARANG menuliskan pilihan A, B, C, D di sini!).`;

    const audioFields =
      includeAudioVideo || isLanguageOrArts
        ? `,\n    "listeningScript": "",\n    "audioUrl": "",\n    "videoUrl": ""`
        : "";

    jsonExamples.push(`  {
    "questionText": "${defaultPgText}",
    "questionType": "MULTIPLE_CHOICE",
    "scoreWeight": 1,
    "options": [
      "Pilihan A",
      "Pilihan B",
      "Pilihan C",
      "Pilihan D"
    ],
    "correctAnswer": "A",
    "useCustomWeights": ${config.enableScoreWeighting ? "true" : "false"},
    "optionWeights": [4, 3, 2, 1]${visualSnippet}${audioFields},
    "category": "${topic}",
    "level": "${cognitiveLevels[0] || "Level 2 - Penerapan"}",
    "kisiKisi": "Indikator capaian butir soal ini",
    "explanation": "Pembahasan lengkap mengapa kunci benar dan opsi pengecoh salah.",
    "solutionSteps": "Langkah 1: ... Langkah 2: ... Langkah 3: ...",
    "hint": "Petunjuk pengerjaan singkat"
  }`);
  }

  if (hasPgKompleks) {
    const defaultPgkText = isVisual2dActive || isVisual3dActive
      ? `Cermatilah stimulus visual berikut!\\n\\n[STIMULUS]\\n\\nBerdasarkan stimulus tersebut, pernyataan mana saja yang benar?\\n\\n<i>(Pilih lebih dari satu jawaban yang benar)</i>`
      : `Sajikan stimulus narasi & pertanyaan di sini (DILARANG menuliskan pilihan A, B, C, D di sini!).\\n\\n<i>(Pilih lebih dari satu jawaban yang benar)</i>`;

    jsonExamples.push(`  {
    "questionText": "${defaultPgkText}",
    "questionType": "COMPLEX_MULTIPLE_CHOICE",
    "questionInstruction": "Pilih lebih dari satu jawaban yang benar",
    "scoreWeight": 1,
    "options": [
      "Pernyataan 1",
      "Pernyataan 2",
      "Pernyataan 3",
      "Pernyataan 4"
    ],
    "correctAnswer": "A,C",
    "useCustomWeights": ${config.enableScoreWeighting ? "true" : "false"},
    "optionWeights": [2, 1, 2, 0],
    "explanation": "Pembahasan rinci untuk masing-masing opsi pernyataan...",
    "solutionSteps": "Analisis opsi..."
  }`);
  }

  if (hasBenarSalah) {
    jsonExamples.push(`  {
    "questionText": "Cermatilah pernyataan-pernyataan berikut!\\n\\n<i>(Tentukan Benar atau Salah untuk setiap pernyataan)</i>",
    "questionType": "TRUE_FALSE",
    "questionInstruction": "Tentukan Benar atau Salah untuk setiap pernyataan",
    "scoreWeight": 1,
    "useCustomWeights": ${config.enableScoreWeighting ? "true" : "false"},
    "categoryLabels": ["Benar", "Salah"],
    "trueFalseRows": [
      { "text": "Pernyataan 1", "answer": true, "trueWeight": 1, "falseWeight": 0 },
      { "text": "Pernyataan 2", "answer": false, "trueWeight": 0, "falseWeight": 1 }
    ],
    "explanation": "Pembahasan lengkap per baris pernyataan..."
  }`);
  }

  if (hasMenjodohkan) {
    jsonExamples.push(`  {
    "questionText": "Jodohkanlah item berikut secara tepat!\\n\\n<i>(Pasangkan setiap pernyataan di kiri dengan jawaban yang tepat di kanan)</i>",
    "questionType": "MATCHING",
    "questionInstruction": "Pasangkan setiap pernyataan di kiri dengan jawaban yang tepat di kanan",
    "scoreWeight": 1,
    "useCustomWeights": ${config.enableScoreWeighting ? "true" : "false"},
    "matchingPairs": [
      { "left": "Konsep 1", "right": "Pasangan 1", "weight": 1 },
      { "left": "Konsep 2", "right": "Pasangan 2", "weight": 1 }
    ],
    "explanation": "Penjelasan relasi pasangan yang tepat..."
  }`);
  }

  if (hasIsian) {
    jsonExamples.push(`  {
    "questionText": "Pertanyaan isian singkat...\\n\\n<i>(Tuliskan jawaban singkat yang tepat)</i>",
    "questionType": "FILL_IN_THE_BLANK",
    "questionInstruction": "Tuliskan jawaban singkat yang tepat",
    "scoreWeight": 1,
    "correctAnswer": "Jawaban Singkat",
    "explanation": "Pembahasan konseptual dan perhitungan eksak..."
  }`);
  }

  if (hasEsai) {
    jsonExamples.push(`  {
    "questionText": "Pertanyaan uraian terbuka...\\n\\n<i>(Jawablah dengan uraian yang jelas dan lengkap)</i>",
    "questionType": "ESSAY",
    "questionInstruction": "Jawablah dengan uraian yang jelas dan lengkap",
    "scoreWeight": 1,
    "explanation": "Rubrik penilaian lengkap dan jawaban ideal..."
  }`);
  }

  if (hasKuisioner) {
    jsonExamples.push(`  {
    "questionText": "Bagaimana pendapat atau pengalaman Anda terhadap pembelajaran ini?\\n\\n<i>(Tidak ada jawaban benar atau salah — pilih sesuai pendapat Anda)</i>",
    "questionType": "QUESTIONNAIRE",
    "questionInstruction": "Tidak ada jawaban benar atau salah — pilih sesuai pendapat Anda",
    "questionnaireFormat": "scale",
    "scaleMin": 1,
    "scaleMax": 5,
    "scaleLabels": ["Sangat Tidak Setuju", "Sangat Setuju"],
    "options": ["Sangat Tidak Setuju", "Tidak Setuju", "Netral", "Setuju", "Sangat Setuju"],
    "correctAnswer": "",
    "isReflective": true,
    "scoreWeight": 1,
    "useCustomWeights": true,
    "optionWeights": [1, 2, 3, 4, 5],
    "explanation": "Instrumen refleksi."
  }`);
  }

  const dynamicJsonBlock = `[\n${jsonExamples.join(",\n")}\n]`;
  const frameworkHeaderLabel =
    cognitiveFramework === "TKA" ? "Level Kognitif" : "Taksonomi Bloom";

  return `${standardIntro}

Tolong buatkan **TOTAL TEPAT ${count} butir soal** berkualitas tinggi dengan spesifikasi berikut:

### 📋 SPESIFIKASI SOAL:
- **Standar Acuan:** ${standardLabel}
- **Mata Pelajaran:** ${subject}
- **Jenjang / Kelas:** ${gradeClass}
- **Materi Pokok / Topik:** ${topic}
- **Kerangka & Tingkat Kognitif:** ${frameworkHeaderLabel} (${levelsFormatted})
- **Ragam Jenis Soal yang Diminta:** ${typesFormatted}
${kisiKisi ? `- **Kisi-kisi / Indikator Capaian:** ${kisiKisi}` : ""}
- **Konfigurasi Stimulus Visual:** Visual 2D SVG (${isVisual2dActive ? "AKTIF" : "NONAKTIF"})${isVisual2dActive ? ` | Animasikan 2D / SMIL (${isSmilActive ? "AKTIF" : "NONAKTIF"})` : ""} | Visual 3D Three.js (${isVisual3dActive ? "AKTIF" : "NONAKTIF"})${isVisual3dActive ? ` | Animasikan 3D (${is3dAnimated ? "AKTIF" : "NONAKTIF"})` : ""}

${strictTypeRules}

${specialTypeTaggingRules}

${weightingRules}

${structureAndAntiDuplicationRules}

${standardPrinciples}

${buildSharedFormattingRules()}

${buildSharedDiversityRules(isKm ? "konteks kehidupan nyata murid" : "stimulus akademis dan konteks pemecahan masalah")}

${visualInstruction}

${audioVideoInstruction}

### 💡 ATURAN WAJIB PEMBAHASAN JAWABAN (SANGAT PENTING):
1. **Setiap butir soal WAJIB menyertakan \`explanation\` (Pembahasan Lengkap)** dan \`solutionSteps\` (Langkah Pengerjaan Bertahap).
2. Pembahasan menguraikan alasan kunci benar, analisis opsi pengecoh, dan penjabaran rumus KaTeX \`$rumus$\` bila ada perhitungan.

---

### ⚠️ PETUNJUK FORMAT OUTPUT (SANGAT PENTING):
Kembalikan HASIL AKHIR berupa **KODE JSON MURNI** di dalam blok kode \`\`\`json ... \`\`\` tanpa kata pengantar atau penutup tambahan, agar langsung terbaca oleh importer ujian.

CONTOH SKEMA JSON YANG HANYA SESUAI DENGAN BENTUK SOAL TERPILIH DI ATAS:

\`\`\`json
${dynamicJsonBlock}
\`\`\`

Pastikan jumlah butir soal tepat ${count} butir, jenis soal 100% mematuhi pilihan di atas, dan seluruh visual/pembahasan memenuhi standar mutu di atas!`;
};

export const buildExternalAiPrompt = (config: ExternalAiPromptConfig): string => {
  if (config.standard === "skd_cpns") {
    return buildSkdCpnsPrompt(config);
  }
  return buildSchoolStandardPrompt(config);
};
