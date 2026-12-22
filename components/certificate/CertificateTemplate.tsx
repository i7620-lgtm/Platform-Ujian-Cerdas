import React from "react";
import { QRCodeSVG } from "qrcode.react";
import type { CertificateSettings } from "../../types";
import {
  computeCertificateSignerSlots,
  formatCertificateDate,
  formatCertificateSignerId,
  getCertificateTheme,
  getCertificateVerticalLayout,
} from "./certificatePresets";

interface CornerOrnamentProps {
  color: string;
  positionClass: string;
  transform?: string;
}

const CornerOrnament: React.FC<CornerOrnamentProps> = ({
  color,
  positionClass,
  transform,
}) => (
  <svg
    width="54"
    height="54"
    viewBox="0 0 54 54"
    fill="none"
    aria-hidden="true"
    className={`absolute ${positionClass} pointer-events-none`}
    style={transform ? { transform } : undefined}
  >
    <path d="M2 2H26V5H5V26H2V2Z" fill={color} fillOpacity="0.9" />
    <path d="M9 9H22V10.6H10.6V22H9V9Z" fill={color} fillOpacity="0.55" />
    <rect x="13" y="13" width="4" height="4" transform="rotate(45 15 15)" fill={color} fillOpacity="0.85" />
  </svg>
);

export interface CertificateTemplateBackdropProps {
  settings: CertificateSettings;
  examType: string;
  subject: string;
  classLevel: string;
  date: string;
  qrLink: string;
  verifyCode: string;
  schoolName?: string;
  processedSignatures?: Record<string, string | null>;
}

/**
 * Pure 1000x707 certificate backdrop shared identically between CertificateEditorModal preview
 * and CertificateDOM PDF export (true WYSIWYG).
 */
export const CertificateTemplateBackdrop: React.FC<CertificateTemplateBackdropProps> = ({
  settings,
  examType,
  subject,
  classLevel,
  date,
  qrLink,
  verifyCode,
  schoolName = "Platform Ujian Cerdas",
  processedSignatures,
}) => {
  if (settings.backgroundUrl) {
    return null;
  }

  const theme = getCertificateTheme(settings.theme);
  const { day, dateFormatted } = formatCertificateDate(date);
  const institutionTitle = (settings.headerTitle || "").trim() || schoolName || "Platform Ujian Cerdas";
  const quoteText = (settings.subtitleText ?? "").trim();
  const cityPrefix = (settings.cityName || "").trim();
  const issueLine = cityPrefix ? `${cityPrefix}, ${dateFormatted}` : dateFormatted;
  const showQr = settings.showQrCode !== false;
  const hasScoreBadge = settings.positions.score.visible;

  const placedSigners = computeCertificateSignerSlots(settings.signers, showQr);
  const vLayout = getCertificateVerticalLayout(settings);
  const isCompactQr = showQr && placedSigners.length >= 2;
  const showSignatureImages = settings.positions.signature.visible;
  const sigHeightPx = Math.min(
    vLayout.signerImgSlotHeightPx - 4,
    Math.max(
      26,
      (settings.positions.signature.fontSize || 16) * (vLayout.isTriangleLayout ? 3.1 : 3.6),
    ),
  );

  return (
    <div
      className="absolute inset-0 overflow-hidden pointer-events-none"
      style={{
        backgroundColor: theme.paperBg,
        fontFamily: '"Plus Jakarta Sans", "Segoe UI", Arial, sans-serif',
      }}
    >
      {/* Decorative double-hairline frame & corner ornaments */}
      <div
        className="absolute inset-[18px] pointer-events-none"
        style={{
          border: `3px solid ${theme.outerBorder}`,
        }}
      >
        <div
          className="absolute inset-[7px]"
          style={{
            border: `1px solid ${theme.innerBorder}`,
          }}
        />
        <CornerOrnament color={theme.ornamentColor} positionClass="top-[12px] left-[12px]" />
        <CornerOrnament
          color={theme.ornamentColor}
          positionClass="top-[12px] right-[12px]"
          transform="scaleX(-1)"
        />
        <CornerOrnament
          color={theme.ornamentColor}
          positionClass="bottom-[12px] left-[12px]"
          transform="scaleY(-1)"
        />
        <CornerOrnament
          color={theme.ornamentColor}
          positionClass="bottom-[12px] right-[12px]"
          transform="scale(-1, -1)"
        />
      </div>

      {/* Header: Institution + Title */}
      <div className="absolute top-[7.8%] left-0 right-0 flex flex-col items-center px-[11%] text-center">
        <p
          className="text-[13.5px] font-bold uppercase tracking-[0.22em] leading-tight"
          style={{ color: theme.accentText }}
        >
          {institutionTitle}
        </p>
        <p className="text-[10.5px] font-medium text-slate-500 tracking-[0.18em] uppercase mt-1">
          Laporan Hasil Evaluasi Pembelajaran
        </p>

        <div className="flex items-center justify-center gap-3 w-[44%] mt-3 mb-2.5">
          <div className="flex-1 h-px" style={{ backgroundColor: theme.dividerColor, opacity: 0.65 }} />
          <div
            className="w-2 h-2 rotate-45 shrink-0"
            style={{ backgroundColor: theme.dividerColor }}
          />
          <div className="flex-1 h-px" style={{ backgroundColor: theme.dividerColor, opacity: 0.65 }} />
        </div>

        <h1
          className="text-[38px] font-bold uppercase tracking-[0.12em] leading-none"
          style={{
            color: theme.primaryText,
            fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
          }}
        >
          Sertifikat Hasil Ujian
        </h1>
      </div>

      {/* Recipient Lead-in */}
      <div
        className="absolute left-0 right-0 text-center px-[10%]"
        style={{ top: `${vLayout.leadInTopPct}%` }}
      >
        <p className="text-[12.5px] font-medium text-slate-500 tracking-[0.06em]">
          Dengan ini menerangkan bahwa:
        </p>
      </div>

      {/* Hairline underline below draggable Student Name slot */}
      <div
        className="absolute left-1/2 -translate-x-1/2 w-[58%] flex flex-col items-center"
        style={{ top: `${vLayout.underlineTopPct}%` }}
      >
        <div
          className="w-full h-[1.5px]"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${theme.dividerColor} 18%, ${theme.dividerColor} 82%, transparent 100%)`,
          }}
        />
      </div>

      {/* Exam Context Description */}
      <div
        className="absolute left-0 right-0 px-[13%] text-center"
        style={{ top: `${vLayout.descriptionTopPct}%` }}
      >
        <p
          className={`text-[12.5px] font-medium text-slate-600 ${
            vLayout.isTriangleLayout ? "leading-[1.5]" : "leading-[1.6]"
          }`}
        >
          telah menyelesaikan evaluasi{" "}
          <span className="font-bold" style={{ color: theme.primaryText }}>
            {examType || "Ujian Akhir Semester"}
          </span>{" "}
          mata pelajaran{" "}
          <span className="font-bold" style={{ color: theme.primaryText }}>
            {subject || "Matematika"}
          </span>{" "}
          kelas{" "}
          <span className="font-bold" style={{ color: theme.primaryText }}>
            {classLevel || "-"}
          </span>{" "}
          pada {day}, {dateFormatted} dengan hasil nilai akhir:
        </p>
      </div>

      {/* Elegant Score Frame aligned behind draggable Score slot */}
      {hasScoreBadge && (
        <div
          className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-end pb-[5px]"
          style={{
            top: `${vLayout.scoreBadgeTopPct}%`,
            width: "168px",
            height: `${vLayout.scoreBadgeHeightPx}px`,
            backgroundColor: theme.scoreBg,
            border: `1.5px solid ${theme.scoreBorder}`,
            borderRadius: "12px",
          }}
        >
          <div
            className="absolute inset-[4px] rounded-[8px]"
            style={{ border: `1px solid ${theme.scoreBorder}`, opacity: 0.55 }}
          />
          <span
            className="text-[8.5px] font-bold uppercase tracking-[0.2em] opacity-85"
            style={{ color: theme.accentText }}
          >
            Nilai Akhir
          </span>
        </div>
      )}

      {/* Motivation / Appreciation Quote */}
      {quoteText && (
        <div
          className={`absolute left-0 right-0 text-center ${
            vLayout.isTriangleLayout ? "px-[14%]" : "px-[15%]"
          }`}
          style={{ top: `${vLayout.quoteTopPct}%` }}
        >
          <p
            className={`text-[11px] italic text-slate-500 ${
              vLayout.isTriangleLayout ? "leading-[1.45]" : "leading-[1.55]"
            }`}
            style={{ fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif' }}
          >
            “{quoteText}”
          </p>
        </div>
      )}

      {/* Footer — QR on Left (always preserves description text even with 2 signers) */}
      {showQr && (
        <div
          className={`absolute flex flex-row items-center ${
            isCompactQr ? "left-[6.8%] bottom-[7.8%] gap-2.5" : "left-[8.5%] bottom-[6.2%] gap-3"
          }`}
        >
          <div
            className={`${isCompactQr ? "w-[72px] h-[72px] p-[5px]" : "w-[84px] h-[84px] p-[6px]"} bg-white rounded-lg flex items-center justify-center shrink-0`}
            style={{ border: `1px solid ${theme.scoreBorder}` }}
          >
            <QRCodeSVG
              value={qrLink || "https://exam.app/verify"}
              size={isCompactQr ? 62 : 72}
              className="w-full h-full"
              fgColor={theme.primaryText}
            />
          </div>
          <div className="text-left leading-tight">
            <p
              className={`${isCompactQr ? "text-[8.5px] tracking-[0.12em]" : "text-[9.5px] tracking-[0.14em]"} font-bold uppercase`}
              style={{ color: theme.accentText }}
            >
              Verifikasi Keaslian
            </p>
            <p
              className={`${isCompactQr ? "text-[10.5px] mt-0.5" : "text-[11.5px] mt-1"} font-bold tabular-nums`}
              style={{
                color: theme.primaryText,
                fontFamily: '"JetBrains Mono", "Courier New", monospace',
              }}
            >
              {verifyCode || "0X98A"}
            </p>
            <p
              className={`${
                isCompactQr ? "text-[8.5px] max-w-[136px]" : "text-[9px] max-w-[130px]"
              } text-slate-400 mt-1 leading-snug`}
            >
              Pindai kode QR untuk memvalidasi hasil ujian.
            </p>
          </div>
        </div>
      )}

      {/* Adaptive Official Signer Blocks — level row for 1-2, inverted triangle for 3 */}
      {placedSigners.map((slot) => {
        const { signer, index, centerX, bottomPct, widthPx, lineWidthPx, showDateLine } = slot;
        const signerName = (signer.name || "").trim();
        const signerIdLine = formatCertificateSignerId(signer.idType, signer.idNumber);
        const topLineText = showDateLine
          ? issueLine
          : placedSigners.length === 3 ||
              index === 1 ||
              (placedSigners.length === 2 && index === 0)
            ? "Mengetahui,"
            : "";
        const rawSig = signer.signatureUrl || "";
        const sigSrc = rawSig
          ? signer.signatureTransparent !== false
            ? processedSignatures?.[signer.id] ?? null
            : rawSig
          : null;

        return (
          <div
            key={signer.id}
            className="absolute -translate-x-1/2 flex flex-col items-center text-center"
            style={{
              left: `${centerX}%`,
              bottom: `${bottomPct}%`,
              width: `${widthPx}px`,
            }}
          >
            <p className="text-[10.5px] font-medium text-slate-600 leading-tight min-h-[14px]">
              {topLineText || "\u00A0"}
            </p>
            <p
              className="text-[11.5px] font-bold mt-0.5 leading-tight truncate max-w-full"
              style={{ color: theme.primaryText }}
            >
              {signer.role || "Guru Mata Pelajaran"}
            </p>

            {/* Dedicated signature image slot */}
            <div
              className="w-full flex items-center justify-center"
              style={{ height: `${vLayout.signerImgSlotHeightPx}px` }}
            >
              {showSignatureImages && sigSrc && (
                <img
                  src={sigSrc}
                  alt={`Tanda Tangan ${signer.role}`}
                  style={{
                    height: `${sigHeightPx}px`,
                    maxWidth: `${lineWidthPx - 8}px`,
                    objectFit: "contain",
                  }}
                />
              )}
            </div>

            <div
              className="h-px mx-auto"
              style={{
                width: `${lineWidthPx}px`,
                backgroundColor: theme.outerBorder,
                opacity: 0.75,
              }}
            />

            <p
              className={`text-[11.5px] font-bold ${
                vLayout.isTriangleLayout ? "mt-1" : "mt-1.5"
              } leading-tight min-h-[15px] max-w-full px-1 truncate`}
              style={{ color: theme.primaryText }}
            >
              {signerName || (index === 0 ? schoolName : "\u00A0")}
            </p>
            <p className="text-[10px] font-medium text-slate-600 mt-0.5 tabular-nums tracking-[0.02em] min-h-[14px]">
              {signerIdLine ||
                (placedSigners.length === 1 && signerName ? institutionTitle : "\u00A0")}
            </p>
          </div>
        );
      })}
    </div>
  );
};
