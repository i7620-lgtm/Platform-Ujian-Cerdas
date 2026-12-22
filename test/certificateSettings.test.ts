// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CERTIFICATE_POSITIONS,
  DEFAULT_CERTIFICATE_QUOTE,
  computeCertificateSignerSlots,
  formatCertificateDate,
  formatCertificateSignerId,
  getAdaptiveStudentNameFontSize,
  getCertificateTheme,
  getCertificateVerticalLayout,
  getMaxCertificateSigners,
  normalizeCertificateSettings,
  syncLegacySignerFields,
} from "../components/certificate/certificatePresets";

describe("certificatePresets helpers", () => {
  it("normalizes empty or legacy partial settings with official right-aligned signer defaults", () => {
    const normalized = normalizeCertificateSettings(undefined);
    expect(normalized.enabled).toBe(true);
    expect(normalized.theme).toBe("navy-gold");
    expect(normalized.signerRole).toBe("Guru Mata Pelajaran");
    expect(normalized.signerIdType).toBe("NONE");
    expect(normalized.showQrCode).toBe(true);
    expect(normalized.subtitleText).toBe(DEFAULT_CERTIFICATE_QUOTE);
    expect(normalized.positions.signature).toEqual(DEFAULT_CERTIFICATE_POSITIONS.signature);
    expect(normalized.positions.studentName.x).toBe(50);
    expect(normalized.positions.score.y).toBe(57.8);
  });

  it("preserves custom coordinates without overriding center x=50", () => {
    const normalized = normalizeCertificateSettings({
      enabled: true,
      backgroundUrl: "data:image/png;base64,abc",
      signerRole: "Kepala Sekolah",
      signerName: "Drs. Made Wijaya, M.Pd.",
      signerIdType: "NIP",
      signerIdNumber: "19680512 199403 1 008",
      positions: {
        studentName: { x: 48, y: 40, fontSize: 42, color: "#111111", visible: true },
        score: { x: 52, y: 60, fontSize: 34, color: "#222222", visible: true },
        signature: { x: 50, y: 82, fontSize: 18, color: "#000000", visible: true },
      },
    });

    expect(normalized.positions.signature.x).toBe(50);
    expect(normalized.positions.signature.y).toBe(82);
    expect(normalized.signerRole).toBe("Kepala Sekolah");
    expect(normalized.signerIdType).toBe("NIP");
    expect(normalized.signerIdNumber).toBe("19680512 199403 1 008");
  });

  it("clamps invalid coordinates and font sizes safely", () => {
    const normalized = normalizeCertificateSettings({
      positions: {
        studentName: { x: 150, y: -10, fontSize: 999, color: "", visible: true },
        score: { x: Number.NaN, y: 50, fontSize: 2, color: "#333333", visible: false },
        signature: { x: 75, y: 83, fontSize: -5, color: "#000000", visible: true },
      },
    });

    expect(normalized.positions.studentName.x).toBe(100);
    expect(normalized.positions.studentName.y).toBe(0);
    expect(normalized.positions.studentName.fontSize).toBe(120);
    expect(normalized.positions.studentName.color).toBe(DEFAULT_CERTIFICATE_POSITIONS.studentName.color);
    expect(normalized.positions.score.x).toBe(DEFAULT_CERTIFICATE_POSITIONS.score.x);
    expect(normalized.positions.score.fontSize).toBe(8);
    expect(normalized.positions.score.visible).toBe(false);
    expect(normalized.positions.signature.fontSize).toBe(8);
  });

  it("formats NIP, NIPPPK, and NUPTK lines cleanly and hides when empty or NONE", () => {
    expect(formatCertificateSignerId("NIP", "19850101 201001 1 001")).toBe(
      "NIP. 19850101 201001 1 001",
    );
    expect(formatCertificateSignerId("NIPPPK", "19900202 202321 2 015")).toBe(
      "NIPPPK. 19900202 202321 2 015",
    );
    expect(formatCertificateSignerId("NUPTK", "1234567890123456")).toBe(
      "NUPTK. 1234567890123456",
    );
    expect(formatCertificateSignerId("NONE", "19850101 201001 1 001")).toBe("");
    expect(formatCertificateSignerId("NIP", "   ")).toBe("");
  });

  it("scales long student names down proportionally so they never overflow the frame", () => {
    const shortSize = getAdaptiveStudentNameFontSize(38, "Budi Santoso");
    const mediumSize = getAdaptiveStudentNameFontSize(38, "Ni Luh Putu Ayu Widya Lestari");
    const longSize = getAdaptiveStudentNameFontSize(
      38,
      "Anak Agung Ngurah Made Bagus Mahendra Putra Wijaya",
    );
    expect(mediumSize).toBeLessThan(shortSize);
    expect(longSize).toBeLessThan(mediumSize);
  });

  it("falls back to navy-gold theme for unknown IDs and safely formats invalid dates", () => {
    expect(getCertificateTheme("unknown" as any).id).toBe("navy-gold");
    expect(getCertificateTheme("emerald-gold").id).toBe("emerald-gold");
    const formatted = formatCertificateDate("invalid-date");
    expect(formatted.day.length).toBeGreaterThan(0);
    expect(formatted.dateFormatted.length).toBeGreaterThan(0);
  });

  it("enforces max signer count based on QR Code visibility", () => {
    expect(getMaxCertificateSigners(true)).toBe(2);
    expect(getMaxCertificateSigners(undefined)).toBe(2);
    expect(getMaxCertificateSigners(false)).toBe(3);
  });

  it("hydrates legacy single-signer fields into signers[0] when signers array is absent", () => {
    const normalized = normalizeCertificateSettings({
      signerRole: "Kepala Sekolah",
      signerName: "Drs. Hendra Gunawan",
      signerIdType: "NIP",
      signerIdNumber: "19700101 199501 1 001",
      signatureUrl: "data:image/png;base64,sig1",
      signatureTransparent: false,
    });

    expect(normalized.signers).toHaveLength(1);
    expect(normalized.signers?.[0]).toEqual({
      id: "signer-1",
      role: "Kepala Sekolah",
      name: "Drs. Hendra Gunawan",
      idType: "NIP",
      idNumber: "19700101 199501 1 001",
      signatureUrl: "data:image/png;base64,sig1",
      signatureTransparent: false,
    });
  });

  it("mirrors signers[0] back to top-level legacy fields via syncLegacySignerFields", () => {
    const base = normalizeCertificateSettings(undefined);
    const synced = syncLegacySignerFields({
      ...base,
      signers: [
        {
          id: "s1",
          role: "Wali Kelas",
          name: "Ibu Sari",
          idType: "NIPPPK",
          idNumber: "19920303 202321 2 009",
          signatureUrl: "data:image/png;base64,sari",
          signatureTransparent: false,
        },
        {
          id: "s2",
          role: "Kepala Sekolah",
          name: "Bapak Budi",
          idType: "NIP",
          idNumber: "19690404 199302 1 002",
          signatureUrl: "",
          signatureTransparent: true,
        },
      ],
    });

    expect(synced.signerRole).toBe("Wali Kelas");
    expect(synced.signerName).toBe("Ibu Sari");
    expect(synced.signerIdType).toBe("NIPPPK");
    expect(synced.signerIdNumber).toBe("19920303 202321 2 009");
    expect(synced.signatureUrl).toBe("data:image/png;base64,sari");
    expect(synced.signatureTransparent).toBe(false);
  });

  it("places signers cleanly for all QR ON/OFF combinations and caps at 2 when QR is ON", () => {
    const s1 = { id: "1", role: "Guru", name: "Satu" };
    const s2 = { id: "2", role: "Kepala Sekolah", name: "Dua" };
    const s3 = { id: "3", role: "Wali Kelas", name: "Tiga" };

    // QR ON + 1 signer => #1 on right (75%)
    const qrOn1 = computeCertificateSignerSlots([s1], true);
    expect(qrOn1.map((p) => [p.signer.id, p.centerX, p.showDateLine])).toEqual([
      ["1", 75, true],
    ]);

    // QR ON + 2 signers => #1 exact center (50%), #2 right (80%), same bottom baseline
    const qrOn2 = computeCertificateSignerSlots([s1, s2], true);
    expect(qrOn2.map((p) => [p.signer.id, p.centerX, p.bottomPct, p.showDateLine])).toEqual([
      ["1", 50, 6.2, false],
      ["2", 80, 6.2, true],
    ]);

    // QR ON + 3 signers saved => caps rendered list to first 2 without deleting s3
    const qrOn3 = computeCertificateSignerSlots([s1, s2, s3], true);
    expect(qrOn3.map((p) => [p.signer.id, p.centerX, p.bottomPct])).toEqual([
      ["1", 50, 6.2],
      ["2", 80, 6.2],
    ]);

    // QR OFF + 1 signer => #1 centered (50%)
    const qrOff1 = computeCertificateSignerSlots([s1], false);
    expect(qrOff1.map((p) => [p.signer.id, p.centerX, p.bottomPct, p.showDateLine])).toEqual([
      ["1", 50, 6.2, true],
    ]);

    // QR OFF + 2 signers => #2 left (31%), #1 right (69%)
    const qrOff2 = computeCertificateSignerSlots([s1, s2], false);
    expect(qrOff2.map((p) => [p.signer.id, p.centerX, p.bottomPct, p.showDateLine])).toEqual([
      ["2", 31, 6.2, false],
      ["1", 69, 6.2, true],
    ]);

    // QR OFF + 3 signers => inverted triangle: #2 left-upper, #1 center-lower, #3 right-upper (date on #3)
    const qrOff3 = computeCertificateSignerSlots([s1, s2, s3], false);
    expect(qrOff3.map((p) => [p.signer.id, p.centerX, p.bottomPct, p.showDateLine])).toEqual([
      ["2", 22, 16.5, false],
      ["1", 50, 4.8, false],
      ["3", 78, 16.5, true],
    ]);
  });

  it("shifts body content upward only for built-in 3-signer inverted triangle layout", () => {
    const s1 = { id: "1", role: "Guru", name: "Satu" };
    const s2 = { id: "2", role: "Kepala Sekolah", name: "Dua" };
    const s3 = { id: "3", role: "Wali Kelas", name: "Tiga" };

    const normal = getCertificateVerticalLayout({
      backgroundUrl: "",
      showQrCode: true,
      signers: [s1, s2],
    });
    expect(normal.isTriangleLayout).toBe(false);
    expect(normal.studentNameShiftY).toBe(0);
    expect(normal.scoreShiftY).toBe(0);

    const triangle = getCertificateVerticalLayout({
      backgroundUrl: "",
      showQrCode: false,
      signers: [s1, s2, s3],
    });
    expect(triangle.isTriangleLayout).toBe(true);
    expect(triangle.leadInTopPct).toBeLessThan(normal.leadInTopPct);
    expect(triangle.underlineTopPct).toBeLessThan(normal.underlineTopPct);
    expect(triangle.descriptionTopPct).toBeLessThan(normal.descriptionTopPct);
    expect(triangle.scoreBadgeTopPct).toBeLessThan(normal.scoreBadgeTopPct);
    expect(triangle.quoteTopPct).toBeLessThan(normal.quoteTopPct);
    expect(triangle.studentNameShiftY).toBeLessThan(0);
    expect(triangle.scoreShiftY).toBeLessThan(0);

    const customBg = getCertificateVerticalLayout({
      backgroundUrl: "data:image/png;base64,custom",
      showQrCode: false,
      signers: [s1, s2, s3],
    });
    expect(customBg.isTriangleLayout).toBe(false);
    expect(customBg.studentNameShiftY).toBe(0);
  });
});
