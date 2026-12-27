import { QUESTION_TYPE_MARKER_META } from "../../../utils/questionTypeInstruction";

export type AssessmentStandard = "kurikulum_merdeka" | "tka_bskap";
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
}

export const buildExternalAiPrompt = (config: ExternalAiPromptConfig): string => {
  const {
    standard = "kurikulum_merdeka",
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

  const standardIntro =
    standard === "kurikulum_merdeka"
      ? `Anda adalah Guru Ahli Pengembang Asesmen Kurikulum Merdeka (Master Item Writer) dari Kementerian Pendidikan Dasar dan Menengah RI, yang bertugas menyusun instrumen asesmen pembelajaran kontekstual berbasis Capaian Pembelajaran (CP), Tujuan Pembelajaran (TP), dan penguatan Profil Pelajar Pancasila.`
      : `Anda adalah Penulis Soal Ahli Asesmen Nasional (Master Item Writer) dari Kementerian Pendidikan Dasar dan Menengah RI, yang bertugas menyusun soal Tes Kemampuan Akademik (TKA) resmi berstandar nasional sesuai Keputusan Kepala BSKAP No. 047/H/AN/2025.`;

  const standardPrinciples =
    standard === "kurikulum_merdeka"
      ? `### 🎯 PRINSIP PENYUSUNAN SOAL (KURIKULUM MERDEKA):
1. Mengukur pemahaman konsep yang bermakna dan keterampilan berpikir kritis/analitis (bukan sekadar menghafal rumus).
2. Kontekstual & Autentik: Hubungkan soal dengan fenomena kehidupan sehari-hari murid di Indonesia, lingkungan lokal, budaya, atau isu sains/sosial yang realistis.
3. Konstruktif: Soal mendidik, menggunakan bahasa santun, inklusif, dan ramah anak.`
      : `### 🎯 PRINSIP PENYUSUNAN SOAL (STANDAR TKA BSKAP KEMENDIKDASMEN):
1. Menguji penalaran akademis tingkat tinggi (HOTS/MOTS kontekstual) dan pemecahan masalah non-rutin.
2. Mematuhi format baku Pusmendik: Bahasa lugas, stimulus padat, dan kunci jawaban bebas ambiguitas matematis/logika.
3. Desimal menggunakan tanda koma (misal $0,5$ atau $4\\frac{3}{4}$), satuan baku internasional.`;

  const visual2dSection = isVisual2dActive
    ? `### 🖼️ ATURAN DESAIN VISUAL 2D PRESISI & ESTETIS (SVG AKTIF):
Jika butir soal membutuhkan representasi visual 2D (diagram sains, grafik fungsi/Venn, geometri 2D, rangkaian listrik, poster, infografis, komik dialog, peta skematik, garis waktu sejarah, denah lapangan, atau paranada), Anda **WAJIB MENYERTAKAN** kode SVG bermutu editorial buku teks modern:

1. **STRUKTUR BAKU ALUR SOAL DENGAN STIMULUS (STANDAR ASESMEN PUSMENDIK / AKM):**
   - Alur penulisan butir soal bergambar WAJIB berurutan dari atas ke bawah:
     1. **Kalimat Pengantar Stimulus** (misal: *"Perhatikan pengumuman/diagram berikut dengan saksama!"*).
     2. **Stimulus Visual / Penanda \`[STIMULUS]\`** (letakkan kode SVG di properti \`"svgContent"\` dan cantumkan penanda \`[STIMULUS]\` di dalam \`"questionText"\` di antara kalimat pengantar dan kalimat pertanyaan).
     3. **Kalimat Pertanyaan Inti** (misal: *"Berdasarkan pengumuman tersebut, siapa yang harus dihubungi...?"*).
   - **DILARANG KERAS** menempatkan gambar di paling bawah setelah kalimat pertanyaan! Siswa harus membaca pengantar, mengamati stimulus visual di posisi tengah, barulah membaca butir pertanyaan yang menanyakan isi stimulus tersebut.
2. **PENEMPATAN BLOK MANDIRI (WAJIB TERPISAH DARI BARIS KALIMAT):**
   - Simpan kode SVG di properti \`"svgContent"\` (sangat disarankan) ATAU pada baris baru tersendiri di dalam \`"questionText"\` menggantikan penanda \`[STIMULUS]\` dengan baris kosong pemisah.
   - **DILARANG KERAS** menyelipkan tag \`<svg>\` di tengah kalimat (*inline*) yang memecah paragraf!
3. **GRID KANVAS, SAFE ZONE & KONTRAS TEMA (BEBAS DARI MODE TERANG/GELAP PERANGKAT):**
   - Gunakan \`viewBox="0 0 480 320"\` (atau \`viewBox="0 0 520 340"\` untuk poster/infografis kaya informasi) dan \`xmlns="http://www.w3.org/2000/svg"\`.
   - **SAFE MARGIN WAJIB >= 28px:** Seluruh titik sudut, panah, dan teks label HARUS berada di dalam area aman \`x: 28..452\` dan \`y: 28..292\` (untuk 480x320) agar tidak pernah terpotong di tepi!
   - **LATAR PUTIH SOLID WAJIB (#FFFFFF):** Selalu awali elemen gambar pertama di dalam \`<svg>\` (tepat setelah \`<defs>\`) dengan \`<rect x="0" y="0" width="480" height="320" fill="#FFFFFF"/>\` (sesuaikan dengan \`viewBox\`) agar kanvas SVG 100% buram putih dan bebas dari Mode Gelap maupun *Force Dark* perangkat siswa.
   - **DILARANG WARNA BERGANTUNG TEMA:** JANGAN PERNAH memakai \`fill="currentColor"\`, \`stroke="currentColor"\`, \`fill="inherit"\`, atau membiarkan \`<text>\`/\`<tspan>\` tanpa atribut \`fill\` eksplisit! Setiap \`<text>\`, \`<tspan>\`, dan garis WAJIB memakai kode warna hex eksplisit berkontras tinggi.
4. **PUSTAKA ESTETIKA \`<defs>\` RINGAN & HEMAT MEMORI:**
   - Sertakan blok \`<defs>\` berisi:
     - Gradien lembut (\`<linearGradient>\` / \`<radialGradient>\`) untuk mengisi bidang bangun, tabung, cairan, atau kartu header poster.
     - Bayangan vektor ringan (\`<rect>\` offset berwarna \`#CBD5E1\`/\`#E2E8F0\` dengan \`opacity="0.45"\`) — **HINDARI** \`<filter>\` / \`<feDropShadow>\` pada SVG yang memiliki animasi gerak SMIL agar tidak memberatkan RAM & CPU HP!
     - Penanda panah tajam (\`<marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 9 5 L 0 9 z" fill="#1E293B"/></marker>\`).
     - Pola grid halus (\`<pattern>\`) bila menggambar bidang koordinat Kartesius atau kertas grafik sains.
5. **TIPOGRAFI TERHIERARKI & ANTI-TUMPANG-TINDIH LABEL:**
   - Gunakan \`font-family="system-ui, -apple-system, sans-serif"\`: Judul diagram \`15px–18px\` bold \`fill="#0F172A"\` (atau \`fill="#FFFFFF"\` HANYA jika berada di atas spanduk/kotak berlatar warna gelap/pekat), label ukuran/tabel/isi kartu \`12px–13px\` bold \`fill="#0F172A"\` / \`fill="#1E293B"\`, keterangan sekunder \`11px\` \`fill="#334155"\`. DILARANG memakai warna teks pucat (seperti biru muda, abu-abu muda, atau putih) di atas kartu berlatar putih/biru muda!
   - Wajib pasang \`text-anchor="middle"|"start"|"end"\` dan \`dominant-baseline="central"\`.
   - Beri **halo putih** pada teks yang berada di dekat garis atau arsir: \`paint-order="stroke" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"\`.
   - Jaga jarak antar teks label minimal \`18px\`. Gunakan garis penunjuk (*leader line*) jika ruang sempit.
6. **FIDELITAS MATEMATIS & KONTEKSTUAL PER MAPEL:**
   - **Matematika & Fisika:** Besar sudut pada gambar harus sesuai deskripsi soal (sudut tumpul tampak > 90°, sudut siku-siku diberi kotak siku-siku), garis bantu putus-putus (\`stroke-dasharray="5 4"\`), dan angka label 100% identik dengan teks soal.
   - **IPA / Biologi / Kimia:** Gambar organ, sel, rantai makanan, rangkaian listrik, katrol, atau alat lab memakai warna semantik pembeda (misal arteri \`#DC2626\`, vena \`#2563EB\`, daun \`#16A34A\`) dengan keterangan bagian jelas di sisi kiri/kanan.
   - **Bahasa Indonesia & Inggris:** Poster/iklan/pengumuman bergaya kartu editorial modern berbingkai, hierarki judul-subjudul-detail rapi; komik dialog memakai panel jelas & gelembung ucapan (\`<path>\`) dengan teks muat di dalam gelembung.
   - **IPS / Sejarah / PPKn / PJOK / Seni:** Timeline horizontal berpanah rapi, peta skematik + kompas arah mata angin, bagan alir bernomor, denah lapangan olahraga berskala, atau garis paranada 5 baris akurat.`
    : "";

  const smilSection = isSmilActive
    ? `### 🎞️ ATURAN ANIMASI BERGERAK SVG (SMIL NATIVE TERVERIFIKASI — AKTIF):
Karena fitur **Animasi Bergerak SMIL** diaktifkan:
1. **GUNAKAN SECARA SELEKTIF & RINGAN RAM:** Tambahkan animasi **HANYA pada soal yang proses geraknya membantu pemahaman konsep** (misal: perambatan gelombang transversal/longitudinal, ayunan bandul/pegas, gerak parabola, aliran peredaran darah/pernapasan, orbit planet, rotasi/translasi geometri, aliran arus listrik, atau putaran katrol/roda gigi). Batasi elemen yang dianimasikan agar tetap ringkas (maksimal 2–4 elemen bergerak per SVG) dan **JANGAN memakai \`<filter>\` / \`<feDropShadow>\`** di dalam SVG animasi!
2. **TAG SMIL YANG DIIZINKAN (NATIVE SAJA):**
   - Gunakan HANYA elemen SMIL terverifikasi di dalam \`<svg>\`: \`<animate>\`, \`<animateTransform>\`, \`<animateMotion>\`, \`<set>\`, dan \`<mpath xlink:href="#idJalur"/>\`.
   - Gunakan durasi nyaman (\`dur="2.5s"\` s.d. \`dur="6s"\`), \`repeatCount="indefinite"\`, dan gerakan halus (\`calcMode="spline"\` atau \`linear\`).
3. **WAJIB TETAP JELAS SAAT DICETAK KE PDF:**
   - Pastikan posisi awal (frame \`0s\`) sudah menampilkan objek utama, panah lintasan putus-putus, dan seluruh label dengan lengkap—karena saat soal dicetak ke PDF, animasi akan dibekukan statis.
4. **LARANGAN KEAMANAN MUTLAK:**
   - **DILARANG KERAS** memakai \`<script>\`, \`<style>\`, CSS \`@keyframes\`, \`<foreignObject>\`, maupun atribut event seperti \`onbegin\`, \`onend\`, \`onrepeat\`, \`onclick\`, atau \`onload\`.`
    : isVisual2dActive
      ? `- **Catatan Animasi 2D:** Buat seluruh SVG dalam bentuk **2D statis** (jangan menyisipkan tag \`<animate>\` atau animasi gerak).`
      : "";

  const visual3dSection = isVisual3dActive
    ? `### 🧊 ATURAN VISUAL 3D INTERAKTIF (${is3dAnimated ? "SKEMA JSON THREE.JS + ANIMASI 3D AKTIF" : "SKEMA JSON THREE.JS MODE STATIS — TANPA ANIMASI"}):
Karena sakelar **Visual 3D** diaktifkan${is3dAnimated ? " beserta opsi **Animasikan 3D**" : " (dengan opsi **Animasikan 3D NONAKTIF**)"}, untuk butir soal yang membutuhkan pemahaman ruang 3D (contoh: **bangun ruang** kubus/balok/prisma/limas/tabung/kerucut/bola/bangun gabungan/irisan bidang, **struktur molekul 3D** seperti $H_2O$/$CH_4$/$CO_2$, **tata surya/gerhana**, **optik/medan magnet 3D**, atau **model anatomi/geologi 3D**), Anda **WAJIB** menyertakan properti \`"visualStimulusType": "scene_3d"\` dan objek \`"scene3d"\` (JANGAN menulis kode JavaScript Three.js!).

**SPESIFIKASI SKEMA JSON \`scene3d\`:**
- \`title\` (string ringkas) & \`caption\` (keterangan singkat, opsional)
- \`subjectContext\`: \`"geometry" | "chemistry" | "physics" | "astronomy" | "biology" | "general"\`
- \`environment\`: \`"studio" | "science_lab" | "solar_space"\`
- \`background\`: \`"light_studio" | "neutral_grid" | "space_dark"\` (pakai \`"light_studio"\` untuk Matematika/Kimia/Biologi agar bersih & jelas!)
- \`autoRotate\`: \`boolean\` (${is3dAnimated ? "`true` boleh digunakan untuk memutar model pelan secara keseluruhan jika tidak ada animasi objek khusus, atau `false` bila fokus pada animasi bagian tertentu" : "WAJIB `false` atau dihilangkan karena animasi 3D sedang NONAKTIF"})
- \`camera\`: \`{ "position": [x, y, z], "target": [0, 0, 0], "presets": [{ "label": "Isometrik", "position": [5.5, 4.2, 6.2] }, { "label": "Depan", "position": [0, 1.2, 7.5] }, { "label": "Atas", "position": [0, 8, 0.01] }] }\`
- \`objects\`: array objek 3D (maksimal 48 objek), tiap objek memiliki:
  - \`type\`: salah satu dari \`"box" | "cylinder" | "cone" | "sphere" | "torus" | "prism" | "pyramid" | "capsule" | "tube_curve" | "plane" | "wireframe_edges" | "axis_helper" | "grid_floor" | "vector_arrow" | "orbit_ring"\`
  - \`position\`: \`[x, y, z]\`, \`rotation\`: \`[rx, ry, rz]\` (radian), \`scale\`: \`[sx, sy, sz]\`
  - \`dimensions\`: sesuaikan dengan tipe (\`width, height, depth\` untuk \`box/plane/wireframe_edges\`; \`radius, radiusTop, radiusBottom, height, sides\` untuk \`cylinder/prism/cone/pyramid\`; \`radius, tube\` untuk \`sphere/torus\`; \`points: [[x,y,z], ...], tube\` untuk \`tube_curve\`; \`direction: [dx,dy,dz], length\` untuk \`vector_arrow\`)
  - \`material\`: \`{ "preset": "matte" | "glossy" | "metallic" | "glass" | "wood" | "wireframe", "color": "#HEX", "opacity": 0.08..1 }\`
  - \`showEdges\`: \`true\` & \`edgeColor\`: \`"#0F172A"\` (sangat disarankan pada \`box/prism/pyramid\` geometri!)
${
  is3dAnimated
    ? `  - \`animation\` (**DISARANKAN AKTIF** untuk model dinamis): \`{ "type": "rotate_y" | "rotate_x" | "orbit" | "oscillate" | "pulse_scale", "speed": 0.5..2, "amplitude": -2..2, "axis": "x" | "y" | "z", "phase": 0..6.28, "syncGroup": "napas", "orbitRadius": 3 }\`
- **Aturan Animasi 3D Aktif:** Karena tombol **Animasikan** untuk Visual 3D aktif, hidupkan simulasi 3D pada materi yang membutuhkan gerak (misal: rotasi benda/planet, orbit tata surya, osilasi bandul/gelombang, denyut/gerak mekanik) atau aktifkan \`"autoRotate": true\` agar model bangun ruang/molekul berputar perlahan untuk diamati dari segala sisi.
- **Aturan Gerakan Beriringan 3D (WAJIB UNTUK MODEL MEKANIK/BIOLOGI):** Jika dua objek atau lebih bergerak dalam satu siklus yang sama (misal **paru-paru & diafragma saat bernapas**, katup jantung & aliran, atau piston & gas), **WAJIB beri \`speed\` dan \`syncGroup\` yang sama persis**, dan gunakan \`"phase": 3.1416\` (atau \`amplitude\` negatif) untuk gerakan yang berlawanan arah dalam siklus yang sama (contoh: paru-paru \`pulse_scale\` dengan \`speed: 1, phase: 0\` mengembang bersamaan saat diafragma \`oscillate\` dengan \`axis: "y", speed: 1, phase: 3.1416\` bergerak turun)!`
    : `- **Aturan Visual 3D Statis (WAJIB DIPATUHI):** Karena tombol **Animasikan** untuk Visual 3D **TIDAK** diaktifkan, buatlah model 3D dalam keadaan **DIAM / STATIS**: setel \`"autoRotate": false\` dan **JANGAN menyertakan properti \`"animation"\`** pada objek mana pun (siswa tetap dapat memutar dan memperbesar model secara manual menggunakan kontrol kamera interaktif).`
}
- \`labels\`: array pin anotasi 3D (maksimal 16 pin) berbentuk \`{ "text": "12 cm", "position": [x, y, z], "color": "#4F46E5" }\` yang menempel pada titik sudut, rusuk, atau atom yang relevan!
- **Tips Akurasi 3D:** Untuk bangun ruang matematika (mis. diagonal ruang, tinggi limas, atau irisan bidang), gunakan material \`"glass"\` (\`opacity: 0.28\`) + \`"showEdges": true\` pada bangun luar dan \`"tube_curve"\` atau \`"vector_arrow"\` berwarna kontras di bagian dalam agar garis/bidang dalam terlihat menembus bangun!
- **Catatan Cetak PDF:** Sistem akan otomatis mengubah \`scene3d\` menjadi proyeksi isometrik statis saat dicetak ke PDF.`
    : "";

  const visualModeRouter =
    isVisual2dActive && isVisual3dActive
      ? `### 🧭 PANDUAN MEMILIH VISUAL 2D vs VISUAL 3D:
- Gunakan **Visual 2D (\`svgContent\` / blok \`<svg>\`${isSmilActive ? " + animasi gerak SMIL" : ", gambar 2D statis tanpa animasi"})** untuk: grafik, diagram alir, poster, komik, peta datar, bidang koordinat 2D, rangkaian listrik datar, dan bangun datar.
- Gunakan **Visual 3D (\`scene3d\` + \`"visualStimulusType": "scene_3d"\`${is3dAnimated ? " + animasi gerak 3D" : ", model 3D statis tanpa animasi"})** untuk: bangun ruang 3D, irisan bangun ruang, jaring/susunan kubus, struktur molekul 3D, sistem tata surya, optik/vektor 3D, dan model ruang anatomi/fisika.
- Pilih **salah satu** jenis visual terbaik pada setiap soal (atau tanpa visual jika soal murni wacana/tabel HTML).`
      : !isVisual2dActive && !isVisual3dActive
        ? `- **Stimulus Visual:** Fokus pada narasi teks kontekstual yang kuat atau tabel HTML terstruktur (\`<table border="1" class="soal-table">...</table>\`). Jangan membuat kode SVG maupun objek \`scene3d\`.`
        : !isVisual2dActive && isVisual3dActive
          ? `- **Stimulus Non-3D:** Gunakan narasi teks kontekstual atau tabel HTML terstruktur untuk soal yang tidak membutuhkan objek ruang 3D (jangan membuat \`<svg>\` karena sakelar Visual 2D tidak aktif).`
          : "";

  const visualInstruction = [visual2dSection, smilSection, visual3dSection, visualModeRouter]
    .filter(Boolean)
    .join("\n\n");

  const isLanguageOrArts = /bahasa|inggris|indonesia|seni|listening|menyimak/i.test(subject + " " + topic);
  const audioVideoInstruction = (includeAudioVideo || isLanguageOrArts)
    ? `### 🎧 ATURAN KETAT SOAL MENYIMAK (AUDIO LISTENING COMPREHENSION):
Karena opsi audio/listening aktif atau materi pelajaran berkaitan dengan keterampilan menyimak/bahasa:
1. **PENENTUAN POSISI AUDIO DI BARIS SOAL (\`[AUDIO_STIMULUS]\`):**
   - Anda dapat menentukan letak penyematan pemutar audio pada baris soal tertentu di dalam \`questionText\` menggunakan penanda \`[AUDIO_STIMULUS]\`.
   - Contoh isi \`questionText\`:
     *"Dengarkan audio percakapan berikut secara seksama!\\n\\n[AUDIO_STIMULUS]\\n\\nWhat is the main topic discussed by the speakers?"*
2. **DILARANG KERAS MENULISKAN NASKAH DI questionText (SANGAT KRUSIAL):**
   - **DILARANG KERAS** menuliskan teks naskah percakapan, transkrip dialog (seperti "Speaker A: ... Speaker B: ..."), monolog, atau bacaan listening di dalam kolom \`questionText\`!
3. **NASKAH AUDIO WAJIB DISIMPAN EKSKLUSIF DI listeningScript:**
   - Seluruh teks percakapan atau monolog **WAJIB dimasukkan ke dalam properti \`"listeningScript"\`**.
4. **Tautan Media Opsional (\`audioUrl\` / \`videoUrl\`):**
   - Isi string kosong \`""\` jika tidak memiliki tautan berkas audio/video publik langsung.\n`
    : "";

  const structureAndAntiDuplicationRules = `### 🚫 ATURAN KETAT STRUKTUR TEKS SOAL & ANTI-DUPLIKASI (SANGAT PENTING):
1. **DILARANG KERAS MENULISKAN OPSI JAWABAN (A, B, C, D) DI DALAM questionText:**
   - Pada soal Pilihan Ganda & Pilihan Ganda Kompleks: Kolom \`questionText\` HANYA berisi narasi stimulus, gambar/tabel, dan kalimat pertanyaan penutup. Seluruh teks opsi HANYA dimasukkan ke dalam array \`options\`.
2. **DILARANG KERAS MENULISKAN BUTIR PERNYATAAN (1, 2, 3...) DI DALAM questionText UNTUK SOAL BENAR/SALAH:**
   - Pada soal Benar/Salah (\`TRUE_FALSE\`): Seluruh butir pernyataan HANYA dimasukkan ke dalam array \`trueFalseRows\`.
3. **DILARANG KERAS MENULISKAN TEKS DIALOG LISTENING DI DALAM questionText:**
   - Pada soal menyimak/listening: Transkrip WAJIB disimpan di properti terpisah \`"listeningScript"\`.
4. **KONSISTENSI NOTASI MATEMATIKA & SATUAN:**
   - Gunakan format KaTeX yang konsisten antara badan soal, visual, dan opsi jawaban.`;

  const formattingRules = `### 🔤 ATURAN WAJIB FORMAT TEKS & TIPOGRAFI (DILARANG MENGGUNAKAN SIMBOL MARKDOWN!):
1. **DILARANG KERAS** menggunakan simbol markdown seperti tanda bintang (\`**kata**\`, \`*kata*\`) atau garis bawah (\`_kata_\`, \`__kata__\`) untuk memformat teks.
2. **WAJIB MENGGUNAKAN TAG HTML BAKU:** \`<b>teks</b>\`, \`<i>teks</i>\`, \`<u>teks</u>\`.
3. Rumus Matematika/KaTeX: Gunakan pasangan tanda dollar \`$...$\` untuk inline math dan \`$$...$$\` untuk baris rumus mandiri.`;

  const diversityRules = `### 🌟 ATURAN KEUNIKAN, VARIASI LENGKAP & ANTI-DUPLIKASI SOAL (SANGAT KETAT):
1. **Variasi Stimulus & Skenario Riil:** Setiap butir soal WAJIB menghadirkan konteks kehidupan nyata yang berbeda (latar, objek, studi kasus).
2. **Variasi Angka & Data Hitung:** DILARANG memakai angka atau rasio yang identik berulang antar soal.
3. **Variasi Pembuka Soal (Anti-Monoton):** Hindari mengulang frasa klise yang sama pada setiap soal.
4. **Bebas Kloning:** Seluruh butir soal harus orisinal dan menguji sudut pandang kognitif yang beragam.`;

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
  if (hasPgTunggal) {
    markerRuleLines.push(`- **\`MULTIPLE_CHOICE\`:** ${QUESTION_TYPE_MARKER_META.MULTIPLE_CHOICE.promptRule}`);
  }
  if (hasPgKompleks) {
    markerRuleLines.push(`- **\`COMPLEX_MULTIPLE_CHOICE\`:** ${QUESTION_TYPE_MARKER_META.COMPLEX_MULTIPLE_CHOICE.promptRule}`);
  }
  if (hasBenarSalah) {
    markerRuleLines.push(`- **\`TRUE_FALSE\`:** ${QUESTION_TYPE_MARKER_META.TRUE_FALSE.promptRule}`);
  }
  if (hasMenjodohkan) {
    markerRuleLines.push(`- **\`MATCHING\`:** ${QUESTION_TYPE_MARKER_META.MATCHING.promptRule}`);
  }
  if (hasIsian) {
    markerRuleLines.push(`- **\`FILL_IN_THE_BLANK\`:** ${QUESTION_TYPE_MARKER_META.FILL_IN_THE_BLANK.promptRule}`);
  }
  if (hasEsai) {
    markerRuleLines.push(`- **\`ESSAY\`:** ${QUESTION_TYPE_MARKER_META.ESSAY.promptRule}`);
  }
  if (hasKuisioner) {
    markerRuleLines.push(`- **\`QUESTIONNAIRE\`:** ${QUESTION_TYPE_MARKER_META.QUESTIONNAIRE.promptRule}`);
  }

  const specialTypeTaggingRules =
    markerRuleLines.length > 0
      ? `### 🏷️ ATURAN PENANDAAN & TEKS KHUSUS TIAP BENTUK SOAL (WAJIB DIPATUHI):
Agar sistem impor dan siswa langsung mengenali soal khusus, beri penanda tipe yang tepat dan **WAJIB tuliskan teks instruksi khusus di akhir \`questionText\`** memakai tag \`<i>(...)</i>\` (bukan di \`hint\`, karena \`hint\` bisa disembunyikan guru). Anda juga boleh mengisi properti opsional \`"questionInstruction"\` tanpa tanda kurung:
${markerRuleLines.join("\n")}
- **Catatan Penting:** Jangan menaruh tag kurung siku mentah seperti \`[PGK]\` di dalam kalimat untuk siswa; gunakan kolom \`"questionType"\` dan kalimat instruksi \`<i>(...)</i>\` di atas.`
      : "";

  const weightingRules = config.enableScoreWeighting
    ? `### ⚖️ ATURAN WAJIB PEMBOBOTAN PER OPSI JAWABAN (AKTIF):
Sertakan \`"useCustomWeights": true\` serta \`"optionWeights"\` (untuk PG/PGK/Kuisioner), \`"trueWeight"/"falseWeight"\` (untuk Benar/Salah), atau \`"weight"\` per pasangan (untuk Menjodohkan), dengan \`"scoreWeight": 1\`.\n`
    : "";

  const scene3dExampleSnippet = isVisual3dActive
    ? is3dAnimated
      ? `,\n    "visualStimulusType": "scene_3d",\n    "scene3d": {\n      "title": "Model 3D Bangun Ruang / Konsep (Animasi)",\n      "caption": "Amati animasi dan putar objek untuk melihat setiap sisi.",\n      "subjectContext": "geometry",\n      "environment": "studio",\n      "background": "light_studio",\n      "autoRotate": true,\n      "objects": [\n        { "type": "box", "position": [0, 0, 0], "dimensions": { "width": 3, "height": 2, "depth": 2 }, "material": { "preset": "glass", "color": "#4F46E5", "opacity": 0.28 }, "showEdges": true, "edgeColor": "#0F172A", "animation": { "type": "rotate_y", "speed": 0.5 } },\n        { "type": "tube_curve", "dimensions": { "points": [[-1.5, -1, -1], [1.5, 1, 1]], "tube": 0.05 }, "material": { "preset": "glossy", "color": "#DC2626" } }\n      ],\n      "labels": [\n        { "text": "p = 12 cm", "position": [0, -1.25, 1.15], "color": "#1E293B" },\n        { "text": "Diagonal Ruang", "position": [0.2, 0.2, 0.2], "color": "#DC2626" }\n      ]\n    }`
      : `,\n    "visualStimulusType": "scene_3d",\n    "scene3d": {\n      "title": "Model 3D Bangun Ruang / Konsep",\n      "caption": "Putar objek secara manual untuk mengamati rusuk dan ukuran.",\n      "subjectContext": "geometry",\n      "environment": "studio",\n      "background": "light_studio",\n      "autoRotate": false,\n      "objects": [\n        { "type": "box", "position": [0, 0, 0], "dimensions": { "width": 3, "height": 2, "depth": 2 }, "material": { "preset": "glass", "color": "#4F46E5", "opacity": 0.28 }, "showEdges": true, "edgeColor": "#0F172A" },\n        { "type": "tube_curve", "dimensions": { "points": [[-1.5, -1, -1], [1.5, 1, 1]], "tube": 0.05 }, "material": { "preset": "glossy", "color": "#DC2626" } }\n      ],\n      "labels": [\n        { "text": "p = 12 cm", "position": [0, -1.25, 1.15], "color": "#1E293B" },\n        { "text": "Diagonal Ruang", "position": [0.2, 0.2, 0.2], "color": "#DC2626" }\n      ]\n    }`
    : isVisual2dActive
      ? `,\n    "visualStimulusType": "ai_svg",\n    "svgContent": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 480 320\\"><defs><linearGradient id=\\"g1\\" x1=\\"0\\" y1=\\"0\\" x2=\\"0\\" y2=\\"1\\"><stop offset=\\"0%\\" stop-color=\\"#EEF2FF\\"/><stop offset=\\"100%\\" stop-color=\\"#C7D2FE\\"/></linearGradient></defs><rect x=\\"0\\" y=\\"0\\" width=\\"480\\" height=\\"320\\" rx=\\"14\\" fill=\\"#FFFFFF\\" stroke=\\"#E2E8F0\\" stroke-width=\\"1.5\\"/>...</svg>"`
      : "";

  const jsonExamples: string[] = [];

  if (hasPgTunggal) {
    const defaultPgText = isVisual2dActive || isVisual3dActive
      ? `Perhatikan stimulus visual berikut dengan saksama!\\n\\n[STIMULUS]\\n\\nBerdasarkan stimulus tersebut, pernyataan atau jawaban yang paling tepat adalah ....`
      : `Tuliskan stimulus narasi & pertanyaan penutup di sini (DILARANG menuliskan pilihan A, B, C, D di sini!).`;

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
    "optionWeights": [4, 3, 2, 1]${scene3dExampleSnippet},
    "listeningScript": "",
    "audioUrl": "",
    "videoUrl": "",
    "category": "${topic}",
    "level": "${cognitiveLevels[0] || "Level 2 - Penerapan"}",
    "kisiKisi": "Indikator capaian butir soal ini",
    "explanation": "Pembahasan lengkap mengapa kunci benar dan opsi pengecoh salah.",
    "solutionSteps": "Langkah 1: ... Langkah 2: ... Langkah 3: ...",
    "hint": "Petunjuk pengerjaan singkat untuk siswa"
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
    "explanation": "Instrumen refleksi siswa."
  }`);
  }

  const dynamicJsonBlock = `[\n${jsonExamples.join(",\n")}\n]`;

  return `${standardIntro}

Tolong buatkan **TOTAL TEPAT ${count} butir soal** berkualitas tinggi dengan spesifikasi berikut:

### 📋 SPESIFIKASI SOAL:
- **Standar Acuan:** ${standard === "kurikulum_merdeka" ? "Kurikulum Merdeka (Capaian Pembelajaran CP/TP)" : "Tes Kemampuan Akademik (TKA) BSKAP No. 047/H/AN/2025"}
- **Mata Pelajaran:** ${subject}
- **Jenjang / Kelas:** ${gradeClass}
- **Materi Pokok / Topik:** ${topic}
- **Kerangka & Tingkat Kognitif:** ${cognitiveFramework === "TKA" ? "Standar TKA" : "Taksonomi Bloom"} (${levelsFormatted})
- **Ragam Jenis Soal yang Diminta:** ${typesFormatted}
${kisiKisi ? `- **Kisi-kisi / Indikator Capaian:** ${kisiKisi}` : ""}
- **Konfigurasi Stimulus Visual:** Visual 2D SVG (${isVisual2dActive ? "AKTIF" : "NONAKTIF"})${isVisual2dActive ? ` | Animasikan 2D / SMIL (${isSmilActive ? "AKTIF" : "NONAKTIF"})` : ""} | Visual 3D Three.js (${isVisual3dActive ? "AKTIF" : "NONAKTIF"})${isVisual3dActive ? ` | Animasikan 3D (${is3dAnimated ? "AKTIF" : "NONAKTIF"})` : ""}

${strictTypeRules}

${specialTypeTaggingRules}

${weightingRules}

${structureAndAntiDuplicationRules}

${standardPrinciples}

${formattingRules}

${diversityRules}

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
