import React, { useEffect, useMemo, useState } from "react";
import { processTransparentImage } from "../utils/imageProcessor";
import { CertificateTemplateBackdrop } from "./certificate/CertificateTemplate";
import {
  getAdaptiveStudentNameFontSize,
  getCertificateVerticalLayout,
  normalizeCertificateSettings,
} from "./certificate/certificatePresets";

export interface CertificateDOMProps {
  studentName: string;
  score: number | string;
  examType: string;
  subject: string;
  classLevel: string;
  date: string;
  qrLink: string;
  verifyCode: string;
  config: Record<string, any>;
  onRendered: () => void;
  schoolName?: string;
}

export const CertificateDOM: React.FC<CertificateDOMProps> = ({
  studentName,
  score,
  examType,
  subject,
  classLevel,
  date,
  qrLink,
  verifyCode,
  config,
  onRendered,
  schoolName = "Platform Ujian Cerdas",
}) => {
  const settings = useMemo(() => normalizeCertificateSettings(config), [config]);
  const signers = useMemo(() => settings.signers || [], [settings.signers]);

  const assetKey = useMemo(() => {
    const sigKey = signers
      .map((s) => `${s.id}:${s.signatureUrl ? s.signatureUrl.length : 0}:${s.signatureTransparent !== false ? 1 : 0}`)
      .join(",");
    return `${settings.backgroundUrl}|${sigKey}`;
  }, [settings.backgroundUrl, signers]);

  const [loadedAssetKey, setLoadedAssetKey] = useState<string>("");
  const [processedMap, setProcessedMap] = useState<Record<string, string | null>>({});

  const imagesLoaded = loadedAssetKey === assetKey;
  const hasAnyAsset =
    Boolean(settings.backgroundUrl) ||
    signers.some((s) => Boolean(s.signatureUrl));

  useEffect(() => {
    let active = true;

    const loadImages = async () => {
      const promises: Promise<void>[] = [];
      const nextMap: Record<string, string | null> = {};

      if (settings.backgroundUrl) {
        promises.push(
          new Promise((resolve) => {
            const img = new window.Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve();
            img.onerror = () => {
              console.error("Failed to load background certificate image");
              resolve();
            };
            img.src = settings.backgroundUrl;
          }),
        );
      }

      for (const signer of signers) {
        if (!signer.signatureUrl) continue;
        if (signer.signatureTransparent !== false) {
          promises.push(
            processTransparentImage(signer.signatureUrl).then((url) => {
              nextMap[signer.id] = url;
            }),
          );
        } else {
          nextMap[signer.id] = signer.signatureUrl;
        }
      }

      await Promise.all(promises);
      if (!active) return;

      setProcessedMap(nextMap);
      setLoadedAssetKey(assetKey);
      window.setTimeout(() => {
        if (active) onRendered();
      }, 150);
    };

    void loadImages();

    return () => {
      active = false;
    };
  }, [assetKey, settings.backgroundUrl, signers, onRendered]);

  if (hasAnyAsset && !imagesLoaded) {
    return (
      <div className="relative w-[1000px] h-[707px] shrink-0 bg-white select-none opacity-0" />
    );
  }

  const { positions } = settings;
  const vLayout = getCertificateVerticalLayout(settings);
  const studentNameFontSize = getAdaptiveStudentNameFontSize(
    positions.studentName.fontSize,
    studentName,
  );
  const displayScore = typeof score === "number" ? Math.round(score) || 0 : score;

  const primarySigner = signers[0];
  const primarySignatureSrc = primarySigner?.signatureUrl
    ? primarySigner.signatureTransparent !== false
      ? processedMap[primarySigner.id] || null
      : primarySigner.signatureUrl
    : null;

  return (
    <div
      className="relative w-[1000px] h-[707px] shrink-0 bg-white select-none overflow-hidden"
      style={{
        backgroundImage: settings.backgroundUrl
          ? `url(${settings.backgroundUrl})`
          : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        fontFamily: '"Plus Jakarta Sans", "Segoe UI", Arial, sans-serif',
      }}
    >
      <CertificateTemplateBackdrop
        settings={settings}
        examType={examType}
        subject={subject}
        classLevel={classLevel}
        date={date}
        qrLink={qrLink}
        verifyCode={verifyCode}
        schoolName={schoolName}
        processedSignatures={processedMap}
      />

      {positions.studentName?.visible && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 max-w-[82%] text-center whitespace-nowrap overflow-hidden text-ellipsis leading-tight"
          style={{
            left: `${positions.studentName.x}%`,
            top: `${positions.studentName.y + vLayout.studentNameShiftY}%`,
            fontSize: `${studentNameFontSize}px`,
            color: positions.studentName.color,
            fontWeight: 700,
            fontFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
            letterSpacing: "0.02em",
            zIndex: 10,
          }}
        >
          {studentName}
        </div>
      )}

      {positions.score?.visible && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap leading-none tabular-nums"
          style={{
            left: `${positions.score.x}%`,
            top: `${positions.score.y + vLayout.scoreShiftY}%`,
            fontSize: `${positions.score.fontSize * 1.12}px`,
            color: positions.score.color,
            fontWeight: 700,
            fontFamily: '"JetBrains Mono", "Courier New", monospace',
            letterSpacing: "0.04em",
            zIndex: 10,
          }}
        >
          {displayScore}
        </div>
      )}

      {/* Draggable signature overlay applies strictly on custom backgrounds; built-in template embeds each signer's signature inside its own aligned footer slot */}
      {Boolean(settings.backgroundUrl) && positions.signature?.visible && primarySignatureSrc && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{
            left: `${positions.signature.x}%`,
            top: `${positions.signature.y}%`,
            zIndex: 10,
          }}
        >
          <img
            src={primarySignatureSrc}
            alt="Tanda Tangan"
            style={{
              height: `${positions.signature.fontSize * 3.8}px`,
              maxWidth: "220px",
              objectFit: "contain",
            }}
          />
        </div>
      )}
    </div>
  );
};
