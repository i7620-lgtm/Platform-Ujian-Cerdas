import type {
  CertificatePositionDef,
  CertificateSettings,
  CertificateSigner,
  CertificateSignerIdType,
  CertificateThemeId,
} from "../../types";

export interface CertificateThemeSpec {
  id: CertificateThemeId;
  label: string;
  paperBg: string;
  outerBorder: string;
  innerBorder: string;
  ornamentColor: string;
  primaryText: string;
  accentText: string;
  scoreColor: string;
  scoreBg: string;
  scoreBorder: string;
  dividerColor: string;
  swatchPrimary: string;
  swatchAccent: string;
}

export const CERTIFICATE_THEMES: Record<CertificateThemeId, CertificateThemeSpec> = {
  "navy-gold": {
    id: "navy-gold",
    label: "Navy & Emas",
    paperBg: "#fffdf8",
    outerBorder: "#172554",
    innerBorder: "#c49a45",
    ornamentColor: "#b88c32",
    primaryText: "#172554",
    accentText: "#8a6620",
    scoreColor: "#172554",
    scoreBg: "#f8f4e8",
    scoreBorder: "#d9c28b",
    dividerColor: "#c49a45",
    swatchPrimary: "#172554",
    swatchAccent: "#c49a45",
  },
  "emerald-gold": {
    id: "emerald-gold",
    label: "Emerald & Emas",
    paperBg: "#fbfefc",
    outerBorder: "#064e3b",
    innerBorder: "#b89648",
    ornamentColor: "#9f7e34",
    primaryText: "#064e3b",
    accentText: "#047857",
    scoreColor: "#064e3b",
    scoreBg: "#eff7f2",
    scoreBorder: "#a7cfb9",
    dividerColor: "#b89648",
    swatchPrimary: "#064e3b",
    swatchAccent: "#b89648",
  },
  "slate-indigo": {
    id: "slate-indigo",
    label: "Slate & Indigo",
    paperBg: "#fcfdff",
    outerBorder: "#1e293b",
    innerBorder: "#4f46e5",
    ornamentColor: "#4338ca",
    primaryText: "#1e293b",
    accentText: "#3730a3",
    scoreColor: "#312e81",
    scoreBg: "#eef2ff",
    scoreBorder: "#c7d2fe",
    dividerColor: "#6366f1",
    swatchPrimary: "#1e293b",
    swatchAccent: "#4f46e5",
  },
};

export const CERTIFICATE_THEME_LIST: CertificateThemeSpec[] = [
  CERTIFICATE_THEMES["navy-gold"],
  CERTIFICATE_THEMES["emerald-gold"],
  CERTIFICATE_THEMES["slate-indigo"],
];

export const SIGNER_ROLE_PRESETS = [
  "Guru Mata Pelajaran",
  "Kepala Sekolah",
  "Wali Kelas",
  "Ketua Panitia",
  "Administrator",
] as const;

export const SIGNER_ID_OPTIONS: { value: CertificateSignerIdType; label: string }[] = [
  { value: "NONE", label: "Tidak ditampilkan" },
  { value: "NIP", label: "NIP" },
  { value: "NIPPPK", label: "NIPPPK" },
  { value: "NUPTK", label: "NUPTK" },
];

export const DEFAULT_CERTIFICATE_QUOTE =
  "Atas ketekunan, kejujuran, dan usaha terbaik dalam mengikuti evaluasi pembelajaran ini. Semoga capaian ini menjadi pijakan untuk prestasi yang lebih tinggi di masa mendatang.";

export const DEFAULT_CERTIFICATE_POSITIONS: CertificateSettings["positions"] = {
  studentName: {
    x: 50,
    y: 38.5,
    fontSize: 38,
    color: "#172554",
    visible: true,
  },
  score: {
    x: 50,
    y: 57.8,
    fontSize: 36,
    color: "#172554",
    visible: true,
  },
  signature: {
    x: 75,
    y: 83.2,
    fontSize: 16,
    color: "#0f172a",
    visible: true,
  },
};

export const DEFAULT_CERTIFICATE_SETTINGS: CertificateSettings = {
  enabled: true,
  backgroundUrl: "",
  signatureUrl: "",
  signatureTransparent: true,
  theme: "navy-gold",
  headerTitle: "",
  subtitleText: DEFAULT_CERTIFICATE_QUOTE,
  cityName: "",
  showQrCode: true,
  signerRole: "Guru Mata Pelajaran",
  signerName: "",
  signerIdType: "NONE",
  signerIdNumber: "",
  signers: [
    {
      id: "signer-1",
      role: "Guru Mata Pelajaran",
      name: "",
      idType: "NONE",
      idNumber: "",
      signatureUrl: "",
      signatureTransparent: true,
    },
  ],
  positions: {
    studentName: { ...DEFAULT_CERTIFICATE_POSITIONS.studentName },
    score: { ...DEFAULT_CERTIFICATE_POSITIONS.score },
    signature: { ...DEFAULT_CERTIFICATE_POSITIONS.signature },
  },
};

export function getMaxCertificateSigners(showQrCode?: boolean): 2 | 3 {
  return showQrCode === false ? 3 : 2;
}

export function createEmptyCertificateSigner(index: number): CertificateSigner {
  const defaultRoles = ["Guru Mata Pelajaran", "Kepala Sekolah", "Wali Kelas"];
  return {
    id: `signer-${Date.now()}-${index}`,
    role: defaultRoles[index] || "Ketua Panitia",
    name: "",
    idType: "NONE",
    idNumber: "",
    signatureUrl: "",
    signatureTransparent: true,
  };
}

function normalizeSignerIdType(raw: unknown): CertificateSignerIdType {
  return raw === "NIP" || raw === "NIPPPK" || raw === "NUPTK" || raw === "NONE"
    ? raw
    : "NONE";
}

function normalizeSigner(
  raw: Partial<CertificateSigner> | undefined,
  fallbackId: string,
): CertificateSigner {
  return {
    id: typeof raw?.id === "string" && raw.id.trim() ? raw.id.trim() : fallbackId,
    role:
      typeof raw?.role === "string" && raw.role.trim()
        ? raw.role
        : "Guru Mata Pelajaran",
    name: typeof raw?.name === "string" ? raw.name : "",
    idType: normalizeSignerIdType(raw?.idType),
    idNumber: typeof raw?.idNumber === "string" ? raw.idNumber : "",
    signatureUrl: typeof raw?.signatureUrl === "string" ? raw.signatureUrl : "",
    signatureTransparent:
      typeof raw?.signatureTransparent === "boolean"
        ? raw.signatureTransparent
        : true,
  };
}

export function syncLegacySignerFields(
  settings: CertificateSettings,
): CertificateSettings {
  const primary = settings.signers?.[0];
  if (!primary) return settings;
  return {
    ...settings,
    signerRole: primary.role,
    signerName: primary.name || "",
    signerIdType: normalizeSignerIdType(primary.idType),
    signerIdNumber: primary.idNumber || "",
    signatureUrl: primary.signatureUrl || "",
    signatureTransparent: primary.signatureTransparent ?? true,
  };
}

export interface PlacedCertificateSigner {
  signer: CertificateSigner;
  index: number;
  centerX: number;
  bottomPct: number;
  widthPx: number;
  lineWidthPx: number;
  showDateLine: boolean;
}

export interface CertificateVerticalLayout {
  isTriangleLayout: boolean;
  leadInTopPct: number;
  studentNameShiftY: number;
  underlineTopPct: number;
  descriptionTopPct: number;
  scoreShiftY: number;
  scoreBadgeTopPct: number;
  scoreBadgeHeightPx: number;
  quoteTopPct: number;
  signerImgSlotHeightPx: number;
}

/**
 * Shared vertical spacing for the 1000x707 built-in certificate template.
 * When 3 signers are displayed without QR, lifts the body content upward so the
 * primary signer can drop noticeably lower in an inverted triangle footer layout.
 */
export function getCertificateVerticalLayout(
  settings: Pick<CertificateSettings, "backgroundUrl" | "showQrCode" | "signers">,
): CertificateVerticalLayout {
  const showQr = settings.showQrCode !== false;
  const signerCount = Array.isArray(settings.signers) ? settings.signers.length : 0;
  const isTriangleLayout = !settings.backgroundUrl && !showQr && signerCount >= 3;

  if (isTriangleLayout) {
    return {
      isTriangleLayout: true,
      leadInTopPct: 24.8,
      studentNameShiftY: -5.8,
      underlineTopPct: 37.5,
      descriptionTopPct: 39.8,
      scoreShiftY: -7.0,
      scoreBadgeTopPct: 52.2,
      scoreBadgeHeightPx: 70,
      quoteTopPct: 58.6,
      signerImgSlotHeightPx: 54,
    };
  }

  return {
    isTriangleLayout: false,
    leadInTopPct: 30.5,
    studentNameShiftY: 0,
    underlineTopPct: 43.3,
    descriptionTopPct: 45.8,
    scoreShiftY: 0,
    scoreBadgeTopPct: 59.2,
    scoreBadgeHeightPx: 74,
    quoteTopPct: 66.2,
    signerImgSlotHeightPx: 68,
  };
}

/**
 * Computes exact footer slots on the 1000x707 certificate canvas:
 * - QR ON  (max 2): 1 => #1 right (75%);
 *                   2 => #1 exact center (50%), #2 right (80%) — full QR description stays on left
 * - QR OFF (max 3): 1 => #1 center (50%);
 *                   2 => #2 left (31%), #1 right (69%);
 *                   3 => inverted triangle: #2 left-upper (22%, bottom 16.5%),
 *                        #3 right-upper (78%, bottom 16.5%), #1 center-lower (50%, bottom 4.8%)
 */
export function computeCertificateSignerSlots(
  signers: CertificateSigner[] | undefined,
  showQrCode?: boolean,
): PlacedCertificateSigner[] {
  const list = Array.isArray(signers) ? signers : [];
  if (list.length === 0) return [];

  const qrActive = showQrCode !== false;
  const visible = list.slice(0, getMaxCertificateSigners(qrActive));

  if (qrActive) {
    if (visible.length === 1) {
      return [
        {
          signer: visible[0],
          index: 0,
          centerX: 75,
          bottomPct: 6.2,
          widthPx: 265,
          lineWidthPx: 215,
          showDateLine: true,
        },
      ];
    }
    return [
      {
        signer: visible[0],
        index: 0,
        centerX: 50,
        bottomPct: 6.2,
        widthPx: 220,
        lineWidthPx: 184,
        showDateLine: false,
      },
      {
        signer: visible[1],
        index: 1,
        centerX: 80,
        bottomPct: 6.2,
        widthPx: 220,
        lineWidthPx: 184,
        showDateLine: true,
      },
    ];
  }

  // QR OFF — up to 3 signers
  if (visible.length === 1) {
    return [
      {
        signer: visible[0],
        index: 0,
        centerX: 50,
        bottomPct: 6.2,
        widthPx: 280,
        lineWidthPx: 225,
        showDateLine: true,
      },
    ];
  }

  if (visible.length === 2) {
    return [
      {
        signer: visible[1],
        index: 1,
        centerX: 31,
        bottomPct: 6.2,
        widthPx: 250,
        lineWidthPx: 205,
        showDateLine: false,
      },
      {
        signer: visible[0],
        index: 0,
        centerX: 69,
        bottomPct: 6.2,
        widthPx: 250,
        lineWidthPx: 205,
        showDateLine: true,
      },
    ];
  }

  return [
    {
      signer: visible[1],
      index: 1,
      centerX: 22,
      bottomPct: 16.5,
      widthPx: 232,
      lineWidthPx: 186,
      showDateLine: false,
    },
    {
      signer: visible[0],
      index: 0,
      centerX: 50,
      bottomPct: 4.8,
      widthPx: 232,
      lineWidthPx: 186,
      showDateLine: false,
    },
    {
      signer: visible[2],
      index: 2,
      centerX: 78,
      bottomPct: 16.5,
      widthPx: 232,
      lineWidthPx: 186,
      showDateLine: true,
    },
  ];
}

function sanitizePosition(
  raw: Partial<CertificatePositionDef> | undefined,
  fallback: CertificatePositionDef,
): CertificatePositionDef {
  const x = typeof raw?.x === "number" && Number.isFinite(raw.x)
    ? Math.min(100, Math.max(0, raw.x))
    : fallback.x;
  const y = typeof raw?.y === "number" && Number.isFinite(raw.y)
    ? Math.min(100, Math.max(0, raw.y))
    : fallback.y;
  const fontSize = typeof raw?.fontSize === "number" && Number.isFinite(raw.fontSize)
    ? Math.min(120, Math.max(8, Math.round(raw.fontSize)))
    : fallback.fontSize;
  const color = typeof raw?.color === "string" && raw.color.trim()
    ? raw.color.trim()
    : fallback.color;
  const visible = typeof raw?.visible === "boolean" ? raw.visible : fallback.visible;

  return { x, y, fontSize, color, visible };
}

export function normalizeCertificateSettings(
  raw?: Partial<CertificateSettings> | Record<string, any> | null,
): CertificateSettings {
  const source = (raw || {}) as Partial<CertificateSettings>;
  const rawTheme = source.theme;
  const theme: CertificateThemeId =
    rawTheme && rawTheme in CERTIFICATE_THEMES ? rawTheme : "navy-gold";

  const rawIdType = source.signerIdType;
  const signerIdType = normalizeSignerIdType(rawIdType);

  const legacySigner: CertificateSigner = normalizeSigner(
    {
      id: "signer-1",
      role: source.signerRole,
      name: source.signerName,
      idType: signerIdType,
      idNumber: source.signerIdNumber,
      signatureUrl: source.signatureUrl,
      signatureTransparent: source.signatureTransparent,
    },
    "signer-1",
  );

  const normalizedSigners: CertificateSigner[] =
    Array.isArray(source.signers) && source.signers.length > 0
      ? source.signers
          .slice(0, 3)
          .map((s, idx) => normalizeSigner(s, `signer-${idx + 1}`))
      : [legacySigner];

  const primarySigner = normalizedSigners[0];

  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : true,
    backgroundUrl: typeof source.backgroundUrl === "string" ? source.backgroundUrl : "",
    signatureUrl: primarySigner.signatureUrl || "",
    signatureTransparent: primarySigner.signatureTransparent ?? true,
    theme,
    headerTitle: typeof source.headerTitle === "string" ? source.headerTitle : "",
    subtitleText:
      typeof source.subtitleText === "string"
        ? source.subtitleText
        : DEFAULT_CERTIFICATE_QUOTE,
    cityName: typeof source.cityName === "string" ? source.cityName : "",
    showQrCode: typeof source.showQrCode === "boolean" ? source.showQrCode : true,
    signerRole: primarySigner.role,
    signerName: primarySigner.name || "",
    signerIdType: normalizeSignerIdType(primarySigner.idType),
    signerIdNumber: primarySigner.idNumber || "",
    signers: normalizedSigners,
    positions: {
      studentName: sanitizePosition(
        source.positions?.studentName,
        DEFAULT_CERTIFICATE_POSITIONS.studentName,
      ),
      score: sanitizePosition(
        source.positions?.score,
        DEFAULT_CERTIFICATE_POSITIONS.score,
      ),
      signature: sanitizePosition(
        source.positions?.signature,
        DEFAULT_CERTIFICATE_POSITIONS.signature,
      ),
    },
  };
}

export function getCertificateTheme(themeId?: CertificateThemeId): CertificateThemeSpec {
  if (themeId && themeId in CERTIFICATE_THEMES) {
    return CERTIFICATE_THEMES[themeId];
  }
  return CERTIFICATE_THEMES["navy-gold"];
}

/**
 * Scales student name font size proportionally so long Indonesian full names stay cleanly inside the frame.
 */
export function getAdaptiveStudentNameFontSize(
  baseFontSize: number,
  studentName: string,
): number {
  const safeBase = Math.max(12, Math.min(120, Number(baseFontSize) || 38));
  const scaled = safeBase * 1.16;
  const len = (studentName || "").trim().length;
  if (len <= 22) return scaled;
  if (len <= 30) return scaled * 0.86;
  if (len <= 38) return scaled * 0.74;
  if (len <= 48) return scaled * 0.64;
  return scaled * 0.56;
}

/**
 * Formats official Indonesian educator identification line (NIP / NIPPPK / NUPTK).
 */
export function formatCertificateSignerId(
  idType?: CertificateSignerIdType,
  idNumber?: string,
): string {
  const cleanNumber = (idNumber || "").trim();
  if (!cleanNumber || !idType || idType === "NONE") return "";
  return `${idType}. ${cleanNumber}`;
}

export function formatCertificateDate(dateStr?: string): {
  day: string;
  dateFormatted: string;
} {
  const fallback = new Date();
  const parsed = dateStr ? new Date(dateStr) : fallback;
  const d = Number.isNaN(parsed.getTime()) ? fallback : parsed;
  return {
    day: d.toLocaleDateString("id-ID", { weekday: "long" }),
    dateFormatted: d.toLocaleDateString("id-ID", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
  };
}

export function isValidCertificateImageFile(file: File): boolean {
  const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
  return allowed.has(file.type);
}
