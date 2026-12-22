import { useEffect, useRef, useCallback, useState, useMemo } from "react";
import type {
  CertificateSettings,
  CertificateSigner,
  CertificateThemeId,
} from "../../types";
import { processTransparentImage } from "../../utils/imageProcessor";
import { showAlertModal } from "../../stores/feedbackStore";
import {
  DEFAULT_CERTIFICATE_POSITIONS,
  createEmptyCertificateSigner,
  getCertificateTheme,
  getCertificateVerticalLayout,
  getMaxCertificateSigners,
  isValidCertificateImageFile,
  normalizeCertificateSettings,
  syncLegacySignerFields,
} from "../certificate/certificatePresets";

export type {
  CertificateSettings,
  CertificatePositionDef,
  CertificateSigner,
} from "../../types";

interface UseCertificateEditorModalProps {
  isOpen: boolean;
  settings?: CertificateSettings;
}

export const useCertificateEditorModal = ({
  isOpen,
  settings,
}: UseCertificateEditorModalProps) => {
  const [current, setCurrent] = useState<CertificateSettings>(() =>
    normalizeCertificateSettings(settings),
  );
  const [activeItem, setActiveItem] = useState<
    keyof CertificateSettings["positions"] | null
  >(null);
  const [bgImageSize, setBgImageSize] = useState({ width: 0, height: 0 });
  const [scale, setScale] = useState(1);

  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const signers = useMemo(() => current.signers || [], [current.signers]);

  useEffect(() => {
    if (!isOpen || !wrapperRef.current) return;

    let rafId = 0;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const availW = Math.max(200, width - 24);
      const availH = Math.max(150, height - 24);
      const nextScale = Math.min(availW / 1000, availH / 707, 1);
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        setScale(nextScale);
      });
    });

    observer.observe(wrapperRef.current);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [isOpen]);

  const [processedSignatures, setProcessedSignatures] = useState<
    Record<string, string | null>
  >({});

  useEffect(() => {
    let isMounted = true;
    const run = async () => {
      const nextMap: Record<string, string | null> = {};
      await Promise.all(
        signers.map(async (signer) => {
          if (!signer.signatureUrl) {
            nextMap[signer.id] = null;
            return;
          }
          if (signer.signatureTransparent !== false) {
            nextMap[signer.id] = await processTransparentImage(signer.signatureUrl);
          } else {
            nextMap[signer.id] = signer.signatureUrl;
          }
        }),
      );
      if (isMounted) setProcessedSignatures(nextMap);
    };
    void run();
    return () => {
      isMounted = false;
    };
  }, [signers]);

  const backgroundUrl = current.backgroundUrl;

  useEffect(() => {
    if (backgroundUrl) {
      const img = new Image();
      img.onload = () => {
        setBgImageSize({ width: img.width, height: img.height });
      };
      img.src = backgroundUrl;
    } else {
      Promise.resolve().then(() => setBgImageSize({ width: 0, height: 0 }));
    }
  }, [backgroundUrl]);

  const updateSigner = useCallback(
    (signerId: string, patch: Partial<CertificateSigner>) => {
      setCurrent((prev) => {
        const nextSigners = (prev.signers || []).map((s) =>
          s.id === signerId ? { ...s, ...patch } : s,
        );
        return syncLegacySignerFields({ ...prev, signers: nextSigners });
      });
    },
    [],
  );

  const addSigner = useCallback((): string | null => {
    const currentList = current.signers || [];
    const maxAllowed = getMaxCertificateSigners(current.showQrCode);
    if (currentList.length >= maxAllowed) return null;
    const newSigner = createEmptyCertificateSigner(currentList.length);
    setCurrent((prev) => {
      const list = prev.signers || [];
      if (list.length >= getMaxCertificateSigners(prev.showQrCode)) return prev;
      return syncLegacySignerFields({ ...prev, signers: [...list, newSigner] });
    });
    return newSigner.id;
  }, [current.showQrCode, current.signers]);

  const removeSigner = useCallback((signerId: string) => {
    setCurrent((prev) => {
      const list = prev.signers || [];
      if (list.length <= 1) return prev;
      const nextList = list.filter((s) => s.id !== signerId);
      return syncLegacySignerFields({ ...prev, signers: nextList });
    });
  }, []);

  const handleSignerSignatureUpload = useCallback(
    (signerId: string, e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;

      if (!isValidCertificateImageFile(file)) {
        void showAlertModal({
          title: "Format Gambar Tidak Didukung",
          message: "Gunakan berkas gambar PNG, JPEG, atau WebP.",
          tone: "warning",
        });
        return;
      }
      if (file.size > 1 * 1024 * 1024) {
        void showAlertModal({
          title: "Ukuran Gambar Terlalu Besar",
          message: "Ukuran gambar tanda tangan maksimal 1MB.",
          tone: "warning",
        });
        return;
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        const url = event.target?.result as string;
        if (!url) return;
        setCurrent((prev) => {
          const nextSigners = (prev.signers || []).map((s) =>
            s.id === signerId ? { ...s, signatureUrl: url } : s,
          );
          return syncLegacySignerFields({
            ...prev,
            signers: nextSigners,
            positions: {
              ...prev.positions,
              signature: {
                ...prev.positions.signature,
                visible: true,
              },
            },
          });
        });
      };
      reader.readAsDataURL(file);
    },
    [],
  );

  const clearSignerSignature = useCallback(
    (signerId: string) => {
      updateSigner(signerId, { signatureUrl: "" });
    },
    [updateSigner],
  );

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!isValidCertificateImageFile(file)) {
      void showAlertModal({
        title: "Format Gambar Tidak Didukung",
        message: "Gunakan berkas gambar PNG, JPEG, atau WebP.",
        tone: "warning",
      });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      void showAlertModal({
        title: "Ukuran Gambar Terlalu Besar",
        message: "Ukuran gambar latar belakang sertifikat maksimal 2MB.",
        tone: "warning",
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const url = event.target?.result as string;
      if (!url) return;
      setCurrent((prev) => ({ ...prev, backgroundUrl: url }));
    };
    reader.readAsDataURL(file);
  };

  const clearBackground = useCallback(() => {
    setCurrent((prev) => ({ ...prev, backgroundUrl: "" }));
  }, []);

  const applyTheme = useCallback((themeId: CertificateThemeId) => {
    const theme = getCertificateTheme(themeId);
    setCurrent((prev) => ({
      ...prev,
      theme: themeId,
      positions: {
        ...prev.positions,
        studentName: {
          ...prev.positions.studentName,
          color: theme.primaryText,
        },
        score: {
          ...prev.positions.score,
          color: theme.scoreColor,
        },
      },
    }));
  }, []);

  const resetPositions = useCallback(() => {
    setCurrent((prev) => {
      const theme = getCertificateTheme(prev.theme);
      return {
        ...prev,
        positions: {
          studentName: {
            ...DEFAULT_CERTIFICATE_POSITIONS.studentName,
            color: theme.primaryText,
          },
          score: {
            ...DEFAULT_CERTIFICATE_POSITIONS.score,
            color: theme.scoreColor,
          },
          signature: {
            ...DEFAULT_CERTIFICATE_POSITIONS.signature,
          },
        },
      };
    });
  }, []);

  const handleDragStart = useCallback(
    (item: keyof CertificateSettings["positions"]) => {
      setActiveItem(item);
    },
    [],
  );

  const handleDrag = useCallback(
    (
      e: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>,
    ) => {
      if (!activeItem || !containerRef.current) return;

      if (e.type === "touchmove" && e.cancelable) {
        e.preventDefault();
      }

      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
      const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;

      const rawX = ((clientX - rect.left) / rect.width) * 100;
      const rawY = ((clientY - rect.top) / rect.height) * 100;
      const x = Math.round(Math.min(98, Math.max(2, rawX)) * 10) / 10;

      setCurrent((prev) => {
        const vLayout = getCertificateVerticalLayout(prev);
        const shiftY =
          activeItem === "studentName"
            ? vLayout.studentNameShiftY
            : activeItem === "score"
              ? vLayout.scoreShiftY
              : 0;
        const y = Math.round(Math.min(98, Math.max(2, rawY - shiftY)) * 10) / 10;

        return {
          ...prev,
          positions: {
            ...prev.positions,
            [activeItem]: {
              ...prev.positions[activeItem],
              x,
              y,
            },
          },
        };
      });
    },
    [activeItem],
  );

  const handleDragEnd = useCallback(() => {
    setActiveItem(null);
  }, []);

  const updatePosition = useCallback(
    <K extends keyof CertificateSettings["positions"]>(
      key: K,
      field: keyof CertificateSettings["positions"][K],
      value: CertificateSettings["positions"][K][typeof field],
    ) => {
      setCurrent((prev) => {
        let nextValue = value;
        if (field === "fontSize") {
          const parsed = Number(value);
          nextValue = (Number.isFinite(parsed)
            ? Math.min(120, Math.max(8, parsed))
            : prev.positions[key].fontSize) as typeof value;
        } else if (field === "x" || field === "y") {
          const parsed = Number(value);
          nextValue = (Number.isFinite(parsed)
            ? Math.min(100, Math.max(0, Math.round(parsed * 10) / 10))
            : prev.positions[key][field]) as typeof value;
        }

        return {
          ...prev,
          positions: {
            ...prev.positions,
            [key]: {
              ...prev.positions[key],
              [field]: nextValue,
            },
          },
        };
      });
    },
    [],
  );

  const primarySigner = signers[0];
  const processedSignatureUrl = primarySigner
    ? processedSignatures[primarySigner.id] ?? null
    : null;

  return {
    current,
    signers,
    processedSignatures,
    processedSignatureUrl,
    activeItem,
    bgImageSize,
    scale,
    updateCurrent: setCurrent,
    containerRef,
    wrapperRef,
    addSigner,
    updateSigner,
    removeSigner,
    handleSignerSignatureUpload,
    clearSignerSignature,
    handleImageUpload,
    clearBackground,
    applyTheme,
    resetPositions,
    handleDragStart,
    handleDrag,
    handleDragEnd,
    updatePosition,
  };
};
