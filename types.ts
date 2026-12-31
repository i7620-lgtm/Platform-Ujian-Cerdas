
export type QuestionType = 'MULTIPLE_CHOICE' | 'COMPLEX_MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'MATCHING' | 'ESSAY' | 'FILL_IN_THE_BLANK' | 'INFO' | 'QUESTIONNAIRE';

export interface QuizConfig {
  count: number;
  type?: string;
  types?: string[];
  subject: string;
  difficulty?: string;
  difficulties?: string[];
  blueprint: string;
  includeImages: boolean;
  category?: string;
  kisiKisi?: string;
  scoreWeight?: number;
}

export interface CartesianConfig {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xStep: number;
  yStep: number;
  showGrid?: boolean;
  showAxisNumbers?: boolean;
  showProjections?: boolean;
  showCoordinates?: boolean;
  xLabel?: string;
  yLabel?: string;
}

export interface ChartPoint {
  x: number;
  y: number;
  label?: string;
  pointStyle?: 'solid' | 'hollow' | 'cross' | 'none';
  color?: string;
}

export interface ChartDataset {
  label: string;
  data: (number | string | ChartPoint)[];
  backgroundColor?: string[];
  borderColor?: string[];
  showLine?: boolean;
  fill?: boolean;
  fillColor?: string;
  isPolygon?: boolean;
  shapeType?: string;
  closed?: boolean;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  lineWidth?: number;
  showArrows?: boolean;
  isFunction?: boolean;
  functionStr?: string;
  domainMin?: number;
  domainMax?: number;
  isCircle?: boolean;
  circleRadius?: number;
  kind?: 'point' | 'line' | 'polygon' | 'function' | 'circle';
  icon?: string;
}

export interface ChartData {
  type: 'bar' | 'line' | 'pie' | 'venn' | 'relation' | 'cartesian';
  title?: string;
  labels: string[];
  datasets: ChartDataset[];
  showTooltip?: boolean;
  showLegend?: boolean;
  cartesianConfig?: CartesianConfig;
}

export type Scene3DMaterialPreset =
  | 'matte'
  | 'glossy'
  | 'metallic'
  | 'glass'
  | 'wood'
  | 'wireframe';

export type Scene3DPrimitiveType =
  | 'box'
  | 'cylinder'
  | 'cone'
  | 'sphere'
  | 'torus'
  | 'prism'
  | 'pyramid'
  | 'capsule'
  | 'tube_curve'
  | 'plane'
  | 'wireframe_edges'
  | 'axis_helper'
  | 'grid_floor'
  | 'vector_arrow'
  | 'orbit_ring';

export type Scene3DAnimationType =
  | 'none'
  | 'rotate_y'
  | 'rotate_x'
  | 'orbit'
  | 'oscillate'
  | 'pulse_scale';

export interface Scene3DObjectDimensions {
  width?: number;
  height?: number;
  depth?: number;
  radius?: number;
  radiusTop?: number;
  radiusBottom?: number;
  tube?: number;
  sides?: number;
  points?: [number, number, number][];
  length?: number;
  direction?: [number, number, number];
}

export interface Scene3DObjectSpec {
  id?: string;
  name?: string;
  type: Scene3DPrimitiveType;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  dimensions?: Scene3DObjectDimensions;
  material?: {
    preset?: Scene3DMaterialPreset;
    color?: string;
    opacity?: number;
    wireframe?: boolean;
    emissive?: string;
    emissiveIntensity?: number;
  };
  animation?: {
    type: Scene3DAnimationType;
    speed?: number;
    amplitude?: number;
    axis?: 'x' | 'y' | 'z';
    phase?: number;
    syncGroup?: string;
    orbitRadius?: number;
    center?: [number, number, number];
  };
  showEdges?: boolean;
  edgeColor?: string;
  dashedEdges?: boolean;
}

export interface Scene3DLabelSpec {
  text: string;
  position: [number, number, number];
  color?: string;
}

export interface Scene3DCameraPreset {
  label: string;
  position: [number, number, number];
  target?: [number, number, number];
}

export interface Scene3DSpec {
  title?: string;
  caption?: string;
  subjectContext?: 'geometry' | 'chemistry' | 'physics' | 'astronomy' | 'biology' | 'general';
  environment?: 'studio' | 'science_lab' | 'solar_space';
  background?: 'light_studio' | 'neutral_grid' | 'space_dark';
  autoRotate?: boolean;
  camera?: {
    position?: [number, number, number];
    target?: [number, number, number];
    minDistance?: number;
    maxDistance?: number;
    presets?: Scene3DCameraPreset[];
  };
  objects: Scene3DObjectSpec[];
  labels?: Scene3DLabelSpec[];
  fallbackSvg?: string;
}

export interface Question {
  id: string;
  questionText: string;
  questionType: QuestionType;
  options?: string[];
  correctAnswer?: string; 
  imageUrl?: string; 
  audioUrl?: string; // URL Audio
  listeningScript?: string; // Naskah percakapan / narasi listening audio (Text-to-Speech)
  videoUrl?: string; // URL Video stimulus jika tersedia
  maxMediaPlays?: number; // Batas maksimal jumlah pemutaran audio/video oleh siswa (kosong/0 = tanpa batas)
  optionImages?: (string | null)[];
  chartData?: ChartData; 
  optionCharts?: (ChartData | null)[];
  correctAnswerChart?: ChartData;
  scene3d?: Scene3DSpec; // Spesifikasi adegan 3D deklaratif Three.js untuk stimulus spasial
  
  // Metadata Baru
  category?: string; // e.g., "Teks Prosedur", "Aljabar"
  level?: string;    // e.g., "1", "HOTS", "LOTS"
  scoreWeight?: number; // Bobot Nilai (Default: 1)
  kisiKisi?: string; // NEW: Kisi-kisi materi per soal
  imagePrompt?: string; // Prompt deskripsi visual AI untuk stimulus gambar
  imageSearchKeyword?: string;
  visualStimulusType?: 'none' | 'geometry' | 'chart' | 'table' | 'wikimedia_photo' | 'ai_svg' | 'scene_3d';
  svgPrompt?: string;
  svgStyle?: string;

  matchingPairs?: {
    left: string;
    right: string; 
    leftChart?: ChartData;
    rightChart?: ChartData;
    weight?: number; // Bobot skor khusus per pasangan
  }[];

  trueFalseRows?: {
    text: string;
    answer: boolean; 
    chartData?: ChartData;
    trueWeight?: number; // Bobot skor jika pilih Benar
    falseWeight?: number; // Bobot skor jika pilih Salah
  }[];

  useCustomWeights?: boolean; // Aktifkan pembobotan skor per jawaban
  optionWeights?: number[]; // Bobot skor per opsi (untuk MC / CMC)

  categoryLabels?: [string, string] | string[]; // Label pilihan untuk soal kategori (misal: ["Benar", "Salah"], ["Sesuai", "Tidak Sesuai"]), default: ["Benar", "Salah"]

  // Kuisioner / Angket (Non-Skor)
  isReflective?: boolean;
  questionnaireFormat?: 'scale' | 'rating' | 'choice' | 'text';
  scaleMin?: number;
  scaleMax?: number;
  scaleLabels?: [string, string];
  ratingIcon?: 'star' | 'number';

  // Petunjuk Pengerjaan & Langkah Pengerjaan
  hint?: string;          // Petunjuk pengerjaan (clue non-jawaban, scaffolding konsep/rumus)
  explanation?: string;   // Pembahasan / penjelasan konseptual
  solutionSteps?: string; // Langkah pengerjaan (penjabaran cara menjawab dari awal sampai ketemu jawaban)
}

export interface RegisteredStudentConfig {
  id?: string;
  student_name: string;
  fullName?: string;
  absent_number: string;
  absentNumber?: string;
  class_name: string;
  className?: string;
  school_name?: string;
  schoolName?: string;
}

export type IndonesianTimezone = 'WIB' | 'WITA' | 'WIT';

export interface DailyExamSession {
  id: string; // ID unik sesi
  name?: string; // e.g. "Sesi 1: Kelas 8A"
  dateMode?: 'ALL_DAYS' | 'SPECIFIC_DATE'; // Mode tanggal: setiap hari atau tanggal kalender tertentu
  date?: string; // Tanggal spesifik pelaksanaan (YYYY-MM-DD), jika dateMode === 'SPECIFIC_DATE'
  startTime: string; // HH:mm e.g. "08:00"
  endTime: string; // HH:mm e.g. "10:00"
  targetClasses?: string[]; // Array kelas yang ditautkan, e.g. ["8A"]
  isGeneral?: boolean; // True jika berlaku untuk semua kelas (Kelas Umum)
}

export interface ExamConfig {
  examMode: 'PR' | 'UJIAN'; // NEW: Mode PR atau Ujian
  timezone?: IndonesianTimezone; // NEW: Zona waktu acuan pembuat ujian ('WIB' | 'WITA' | 'WIT')
  startDate?: string; // NEW: Tanggal mulai (hanya untuk Ujian)
  endDate?: string; // NEW: Tanggal selesai (untuk PR dan Ujian)
  enableDailyWindow?: boolean; // NEW: Batas jam pengerjaan harian aktif
  dailySessions?: DailyExamSession[]; // NEW: Daftar dinamis sesi jam harian
  dailyStartTime?: string; // Fallback kompatibilitas konfigurasi tunggal "HH:mm"
  dailyEndTime?: string; // Fallback kompatibilitas konfigurasi tunggal "HH:mm"
  useBankSoal?: boolean; // NEW: Gunakan sistem bank soal
  bankSoalCount?: number; // NEW: Jumlah soal yang ditampilkan dari bank
  bankSoalProportions?: {
    mudah: number; // Persentase soal mudah
    sedang: number; // Persentase soal sedang
    sulit: number; // Persentase soal sulit
  };
  timeLimit: number; // in minutes
  date: string; // (Deprecated, use startDate/endDate)
  startTime: string; // HH:mm (Deprecated, use startDate/endDate)
  endTime?: string; // HH:mm (NEW: End time for the exam)
  allowRetakes: boolean;
  allowOvertime?: boolean; // Izinkan siswa menyelesaikan durasi penuh meski melewati jam selesai ujian/sesi
  detectBehavior: boolean;
  autoSubmitInactive: boolean;
  autoSaveInterval: number; // in seconds
  shuffleQuestions: boolean;
  shuffleAnswers: boolean;
  continueWithPermission: boolean;
  unlockMode?: "WITH_CODE" | "WITHOUT_CODE"; // Izin lanjut siswa terkunci: dengan kode 4 angka (default) atau langsung tanpa kode
  showResultToStudent: boolean;
  showCorrectAnswer: boolean;
  showHints?: boolean; // NEW: Checkbox tampilkan petunjuk pengerjaan (saat ujian & ulasan)
  showSolutionSteps?: boolean; // NEW: Checkbox tampilkan langkah pengerjaan (halaman hasil/ulasan)
  enableCertificate?: boolean;
  enablePublicStream: boolean;
  disableRealtime: boolean; // NEW: Untuk mode skala besar >200 siswa
  trackLocation: boolean;
  isFinished?: boolean; // NEW: Untuk menghentikan ujian secara paksa
  subject: string;
  classLevel: string;
  targetClasses?: string[]; 
  removedTargetClasses?: string[];
  registeredStudents?: RegisteredStudentConfig[];
  examType: string;
  description: string;
  manualParticipantCount?: number; // Added for manual override in archives
  collaborators?: Collaborator[]; // Moved here for JSONB persistence
  kkm?: number; // Nilai KKM (Kriteria Ketuntasan Minimal)
  // Mode Olimpiade (Sistem Skor Penalti / Pengali Kustom)
  isOlympiadMode?: boolean;
  olympiadScoring?: OlympiadScoringConfig;
  scorableQuestionCount?: number;
  totalQuestionCount?: number;
  version?: number;
  certificateSettings?: CertificateSettings;
}

export type CertificateThemeId = "navy-gold" | "emerald-gold" | "slate-indigo";
export type CertificateSignerIdType = "NONE" | "NIP" | "NIPPPK" | "NUPTK";

export interface CertificatePositionDef {
  x: number;
  y: number;
  fontSize: number;
  color: string;
  visible: boolean;
}

export interface CertificateSigner {
  id: string;
  role: string;
  name?: string;
  idType?: CertificateSignerIdType;
  idNumber?: string;
  signatureUrl?: string;
  signatureTransparent?: boolean;
}

export interface CertificateSettings {
  enabled: boolean;
  backgroundUrl: string;
  signatureUrl?: string;
  signatureTransparent?: boolean;
  theme?: CertificateThemeId;
  headerTitle?: string;
  subtitleText?: string;
  cityName?: string;
  showQrCode?: boolean;
  signerRole?: string;
  signerName?: string;
  signerIdType?: CertificateSignerIdType;
  signerIdNumber?: string;
  signers?: CertificateSigner[];
  positions: {
    studentName: CertificatePositionDef;
    score: CertificatePositionDef;
    signature: CertificatePositionDef;
  };
}

export interface OlympiadScoringConfig {
  correctMultiplier: number; // default: 4
  wrongMultiplier: number;   // default: -1
  emptyMultiplier: number;   // default: 0
}

export interface Exam {
  code: string;
  authorId?: string; 
  authorName?: string; // Added to store creator's real name
  authorSchool?: string; 
  questions: Question[];
  questionsDeferred?: boolean;
  config: ExamConfig;
  isSynced?: boolean; 
  createdAt?: string; 
  status?: 'DRAFT' | 'PUBLISHED' | 'closed';
  version?: number; 
}

export interface Collaborator {
    token: string;
    label: string; // e.g. "Pak Budi"
    role: 'editor' | 'viewer' | 'public';
    createdAt: number;
}

export interface Student {
  fullName: string;
  class: string;
  absentNumber: string; 
  studentId: string; 
  schoolName?: string;
  resultId?: number; // Added to track DB Primary Key
}

export type ResultStatus = 'in_progress' | 'completed' | 'force_closed' | 'pending_grading';

export interface Result {
    id?: number; // Primary Key from DB
    student: Student;
    examCode: string;
    answers: Record<string, string>;
    score: number;
    totalQuestions: number;
    correctAnswers: number;
    wrongAnswers?: number;
    unansweredQuestions?: number;
    maxScore?: number;
    minScore?: number;
    isOlympiadMode?: boolean;
    completionTime?: number; 
    activityLog?: string[];
    status?: ResultStatus;
    isSynced?: boolean; 
    timestamp?: number;
    location?: { lat: number; lng: number } | string;
    device_id?: string;
    isPlaceholder?: boolean;
}

export type AccountType = 'super_admin' | 'admin_sekolah' | 'guru' | 'collaborator';
export type NipType = 'NIP' | 'NIPPPK';

export interface TeacherProfile {
    id: string; 
    fullName: string;
    accountType: AccountType;
    school: string;
    regency?: string; // Added for Kabupaten/Kota
    nip?: string; // Nomor NIP / NIPPPK Guru
    nipType?: NipType; // Pilihan label: 'NIP' atau 'NIPPPK'
    headmasterName?: string; // Nama Kepala Sekolah untuk tanda tangan dokumen
    headmasterNip?: string; // Nomor NIP / NIPPPK Kepala Sekolah
    headmasterNipType?: NipType; // Pilihan label: 'NIP' atau 'NIPPPK'
    avatarUrl?: string;
    email?: string; // Added for user management display
    isPremium?: boolean; // Added for Premium Tier

    // --- Data Instansi Pendidikan & Kop Sekolah ---
    dinasPendidikan?: string; // Nama Dinas Pendidikan (misal: Dinas Pendidikan Kepemudaan dan Olahraga)
    npsn?: string; // Nomor Pokok Sekolah Nasional
    alamatSekolah?: string; // Alamat Jalan Sekolah
    desaKelurahan?: string; // Desa atau Kelurahan
    kecamatan?: string; // Kecamatan
    provinsi?: string; // Provinsi
    kodePos?: string; // Kode Pos
    emailSekolah?: string; // Email Resmi Sekolah
    teleponSekolah?: string; // Telepon Sekolah
    websiteSekolah?: string; // Website Sekolah
    faksimile?: string; // Faksimile Sekolah
    logoSekolahUrl?: string; // URL Logo Sekolah (Cloudinary)
    logoDinasUrl?: string; // URL Logo Dinas / Pemda (Cloudinary)
    isAksaraBaliActive?: boolean; // Sakelar Aksara Bali Aktif / Nonaktif
    aksaraBaliPemda?: string; // Teks Aksara Bali baris 1 (Pemda/Pemerintah Kabupaten/Kota)
    aksaraBaliDinas?: string; // Teks Aksara Bali baris 2 (Dinas Pendidikan)
    aksaraBaliSekolah?: string; // Teks Aksara Bali baris 3 (Nama Sekolah)
    aksaraBaliAlamat?: string; // Teks Aksara Bali baris 4 (Alamat / Kontak)
    kopDividerStyle?: 'double' | 'single' | 'bold'; // Gaya garis kop surat
}

export interface UserProfile extends TeacherProfile {
    email: string;
    createdAt?: string;
}

export interface ExamSummary {
    id: string;
    school_name: string;
    exam_subject: string;
    exam_code: string;
    exam_type?: string;
    class_level?: string;
    exam_date: string;
    total_participants: number;
    average_score: number;
    highest_score: number;
    lowest_score: number;
    passing_rate: number;
    question_stats: Record<string, unknown>[]; // JSONB Statistical Snapshot
    tier_stats?: Record<string, unknown>;
    region?: string;
    author_id?: string;
}

export type ArchiveTab = 'DETAIL' | 'STUDENTS' | 'ANALYSIS' | 'CLASS_ANALYSIS' | 'AI_ANALYSIS';

export interface ArchiveMetadata {
    school?: string;
    subject?: string;
    classLevel?: string;
    examType?: string;
    targetClasses?: string[];
    date?: string | number;
    participantCount?: number;
    authorId?: string;
}

export interface ArchiveData {
    exam: Exam;
    results: Result[];
    version?: string;
    repairedAt?: string;
    ai_analyses?: Record<string, string>;
}

export interface ArchiveViewerProps {
    onReuseExam: (exam: Exam) => void;
    teacherProfile: any;
}

export type TeacherView =
  | "UPLOAD"
  | "ONGOING"
  | "UPCOMING_EXAMS"
  | "FINISHED_EXAMS"
  | "DRAFTS"
  | "ANALYTICS"
  | "ADMIN_USERS"
  | "ARCHIVE_VIEWER"
  | "BOOK_GENERATOR";

export interface ExamTelemetry {
  bandwidthBytes?: number;
  operatingSystem?: string;
  deviceType?: 'mobile' | 'tablet' | 'desktop';
  tabSwitchCount?: number;
  submissionHour?: number;
}

export interface AnalyticsFilter {
  dateRange: 'this_month' | 'last_month' | 'last_3_months' | 'this_year' | 'all' | 'custom';
  startDate?: string;
  endDate?: string;
  classLevel?: string;
  regency?: string;
  school?: string;
  teacherId?: string;
  searchQuery?: string;
}

export interface UsageStatistics {
  totalStudents: number;
  totalExamsConducted: number;
  totalQuestionsAnswered: number;
  totalTimeSpentSeconds: number;
  totalBandwidthBytes: number;
  avgBandwidthPerStudentKB: number;
  avgDurationMinutes: number;
  integrityViolationRate: number; // percentage of students with >=1 tab switch
  classBreakdown: Array<{ className: string; studentCount: number; questionCount: number }>;
  monthlyTrends: Array<{
    monthKey: string; // e.g. 'Jan 2026'
    rawKey: string;   // e.g. '2026-01'
    studentCount: number;
    questionCount: number;
    bandwidthMB: number;
    hoursSpent: number;
  }>;
  peakHourDistribution: Array<{ hour: number; label: string; count: number }>;
  osDistribution: Array<{ name: string; count: number; percentage: number }>;
  deviceDistribution: Array<{ name: string; count: number; percentage: number }>;
  regionalDistribution: Array<{ regency: string; schoolName: string; studentCount: number; examCount: number }>;
}
