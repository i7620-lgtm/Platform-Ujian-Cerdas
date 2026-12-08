// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { extractSafeKisiKisiItems } from "../shared/kisiKisiUtils";
import {
  handleExamKisiKisiRequest,
  handleExamMetaRequest,
  handleExamTestRequest,
} from "../shared/examContentCore";
import { handleExamKeyRequest } from "../shared/tursoServerCore";
import { syncUpdatedConfigIntoTursoExamBundle } from "../shared/tursoSchoolStore";
import { evaluateExamContentScheduleGate } from "../shared/examScheduleGate";
import {
  buildTursoSafeBundle,
  encryptTursoBundlePayload,
} from "../shared/tursoCryptoCore";

function restoreEnv(key: string, prev: string | undefined) {
  if (prev === undefined) delete process.env[key];
  else process.env[key] = prev;
}

describe("Public Kisi-Kisi Access & Sanitization", () => {
  it("extracts strictly non-sensitive blueprint fields and strips all stems/answers/stimuli", () => {
    const rawQuestions = [
      {
        id: "info-1",
        questionType: "INFO",
        questionText: "<p>Bacaan Rahasia Ujian Nasional</p>",
        category: "Wacana",
        kisiKisi: "Teks bacaan pengantar",
      },
      {
        id: "q-1",
        questionType: "MULTIPLE_CHOICE",
        level: "L2",
        category: "Bilangan Bulat",
        kisiKisi: "Peserta didik dapat menghitung hasil operasi hitung campuran bilangan bulat.",
        questionText: "<p>Berapa hasil 12 x (-3) + 8?</p>",
        options: ["-28", "28", "-44", "44"],
        correctAnswer: "-28",
        solutionSteps: "12 * -3 = -36; -36 + 8 = -28",
        explanation: "Perkalian dikerjakan lebih dulu.",
        hint: "Kalikan dulu",
        imageUrl: "https://example.com/secret.png",
        audioUrl: "https://example.com/secret.mp3",
        scene3d: { title: "Kubus Rahasia" },
        scoreWeight: 2,
      },
      {
        id: "q-2",
        questionType: "TRUE_FALSE",
        level: "HOTS",
        category: "Ide Pokok",
        kisiKisi: "Menentukan kesesuaian pernyataan dengan isi paragraf.",
        questionText: "Perhatikan pernyataan berikut...",
        trueFalseRows: [
          { text: "Pernyataan A", answer: true },
          { text: "Pernyataan B", answer: false },
        ],
      },
      {
        id: "info-2",
        questionType: "KETERANGAN",
        questionText: "Petunjuk khusus",
      },
    ];

    const items = extractSafeKisiKisiItems(rawQuestions);

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      id: "q-1",
      questionType: "MULTIPLE_CHOICE",
      level: "L2",
      category: "Bilangan Bulat",
      kisiKisi: "Peserta didik dapat menghitung hasil operasi hitung campuran bilangan bulat.",
    });
    expect(Object.keys(items[0]).sort()).toEqual([
      "category",
      "id",
      "kisiKisi",
      "level",
      "questionType",
    ]);

    const serialized = JSON.stringify(items);
    expect(serialized).not.toContain("correctAnswer");
    expect(serialized).not.toContain("questionText");
    expect(serialized).not.toContain("-28");
    expect(serialized).not.toContain("Bacaan Rahasia");
    expect(serialized).not.toContain("solutionSteps");
    expect(serialized).not.toContain("trueFalseRows");
    expect(serialized).not.toContain("secret.png");
    expect(serialized).not.toContain("Kubus Rahasia");
  });

  it("handles malformed, null, or missing fields gracefully", () => {
    expect(extractSafeKisiKisiItems(null as unknown as unknown[])).toEqual([]);
    expect(extractSafeKisiKisiItems([])).toEqual([]);

    const items = extractSafeKisiKisiItems([
      null,
      undefined,
      { type: "ESSAY" },
    ]);
    expect(items).toEqual([
      {
        id: "kisi_3",
        questionType: "ESSAY",
        level: "",
        category: "",
        kisiKisi: "",
      },
    ]);
  });

  it("rejects empty exam codes with 400 and no-store cache headers", async () => {
    const res = await handleExamKisiKisiRequest({ code: "   " });
    expect(res.status).toBe(400);
    expect(res.headers["Cache-Control"]).toBe("no-store");
    expect(res.body?.success).toBe(false);
  });

  it("reads unlocked Kisi-Kisi from separated turso_exam_kisi_kisi table without decryption or Supabase", async () => {
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevReadToken = process.env.VITE_TURSO_READ_TOKEN;
    const prevAuthToken = process.env.TURSO_AUTH_TOKEN;
    const prevSecret = process.env.TURSO_EXAM_SECRET;
    const originalFetch = globalThis.fetch;

    process.env.TURSO_DATABASE_URL = "https://turso-unit-test.turso.io";
    process.env.VITE_TURSO_READ_TOKEN = "ro-unit-token";
    delete process.env.TURSO_AUTH_TOKEN;
    delete process.env.TURSO_EXAM_SECRET; // Unlocked table must work WITHOUT encryption secret

    const kisiItems = [
      {
        id: "q-pub-1",
        questionType: "TRUE_FALSE",
        level: "MOTS",
        category: "Aljabar",
        kisiKisi: "Menentukan kebenaran persamaan linear satu variabel.",
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith("https://turso-unit-test.turso.io/v2/pipeline")) {
        throw new Error(`Unexpected external fetch outside Turso: ${url}`);
      }
      const bodyJson = JSON.parse(String(init?.body || "{}"));
      const sql = String(bodyJson?.requests?.[0]?.stmt?.sql || "");
      expect(sql).toContain("FROM turso_exam_kisi_kisi");

      return new Response(
        JSON.stringify({
          results: [
            {
              type: "ok",
              response: {
                result: {
                  rows: [
                    [
                      { type: "text", value: "PUB001" },
                      { type: "text", value: "PUBLISHED" },
                      { type: "integer", value: "3" },
                      { type: "text", value: "Matematika" },
                      { type: "text", value: JSON.stringify({ subject: "Matematika", startDate: "2099-12-10" }) },
                      { type: "text", value: JSON.stringify(kisiItems) },
                    ],
                  ],
                },
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const res = await handleExamKisiKisiRequest({ code: "PUB001", fresh: true });
      expect(res.status).toBe(200);
      expect(res.body?.success).toBe(true);
      expect(res.body?.source).toBe("turso_public_kisi_kisi");
      expect(res.body?.subject).toBe("Matematika");
      expect(res.body?.items).toEqual(kisiItems);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
      restoreEnv("TURSO_DATABASE_URL", prevUrl);
      restoreEnv("VITE_TURSO_READ_TOKEN", prevReadToken);
      restoreEnv("TURSO_AUTH_TOKEN", prevAuthToken);
      restoreEnv("TURSO_EXAM_SECRET", prevSecret);
    }
  });

  it("falls back cleanly to encrypted turso_exams row when separated turso_exam_kisi_kisi row misses", async () => {
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevReadToken = process.env.VITE_TURSO_READ_TOKEN;
    const prevSecret = process.env.TURSO_EXAM_SECRET;
    const originalFetch = globalThis.fetch;

    const secret = "test-turso-exam-secret-32-chars-minimum";
    const safeBundle = buildTursoSafeBundle({
      code: "TURSO01",
      status: "PUBLISHED",
      version: 4,
      config: { subject: "Matematika", version: 4 },
      questions: [
        {
          id: "q-turso-1",
          questionType: "MULTIPLE_CHOICE",
          level: "L3",
          category: "Pecahan",
          kisiKisi: "Menyelesaikan soal cerita penjumlahan pecahan berpenyebut berbeda.",
          questionText: "Ibu membeli 1/2 kg gula dan 3/4 kg tepung...",
          options: ["5/4 kg", "4/6 kg", "1 kg", "2 kg"],
          correctAnswer: "5/4 kg",
        },
      ],
    });
    const encrypted = encryptTursoBundlePayload(secret, "TURSO01", safeBundle);

    process.env.TURSO_DATABASE_URL = "https://turso-unit-test.turso.io";
    process.env.VITE_TURSO_READ_TOKEN = "ro-unit-token";
    process.env.TURSO_EXAM_SECRET = secret;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith("https://turso-unit-test.turso.io/v2/pipeline")) {
        throw new Error(`Unexpected external fetch outside Turso: ${url}`);
      }
      const bodyJson = JSON.parse(String(init?.body || "{}"));
      const sql = String(bodyJson?.requests?.[0]?.stmt?.sql || "");

      if (sql.includes("turso_exam_kisi_kisi")) {
        return new Response(
          JSON.stringify({ results: [{ type: "ok", response: { result: { rows: [] } } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          results: [
            {
              type: "ok",
              response: {
                result: {
                  rows: [
                    [
                      { type: "text", value: "TURSO01" },
                      { type: "text", value: "PUBLISHED" },
                      { type: "integer", value: "4" },
                      { type: "text", value: encrypted },
                    ],
                  ],
                },
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const res = await handleExamKisiKisiRequest({ code: "TURSO01", fresh: true });
      expect(res.status).toBe(200);
      expect(res.body?.success).toBe(true);
      expect(res.body?.source).toBe("turso_encrypted_server");
      expect(res.body?.subject).toBe("Matematika");
      expect(res.body?.items).toEqual([
        {
          id: "q-turso-1",
          questionType: "MULTIPLE_CHOICE",
          level: "L3",
          category: "Pecahan",
          kisiKisi: "Menyelesaikan soal cerita penjumlahan pecahan berpenyebut berbeda.",
        },
      ]);
      expect(JSON.stringify(res.body)).not.toContain("Ibu membeli");
      expect(JSON.stringify(res.body)).not.toContain("5/4 kg");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.fetch = originalFetch;
      restoreEnv("TURSO_DATABASE_URL", prevUrl);
      restoreEnv("VITE_TURSO_READ_TOKEN", prevReadToken);
      restoreEnv("TURSO_EXAM_SECRET", prevSecret);
    }
  });
});

describe("Pre-Exam Schedule Gate & Key/Test Protection", () => {
  it("enforces Indonesian timezone starts, dailySessions, PR bypass, and closed exam access", () => {
    // 2026-12-08 08:00 WITA (+08:00) == 2026-12-08T00:00:00Z
    const startUtcWita = Date.parse("2026-12-08T00:00:00Z");

    const blocked = evaluateExamContentScheduleGate(
      { startDate: "2026-12-08", startTime: "08:00", timezone: "WITA", examMode: "UJIAN" },
      "PUBLISHED",
      startUtcWita - 60_000
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("EXAM_NOT_STARTED_YET");
    expect(blocked.startsAt).toBe(startUtcWita);

    const opened = evaluateExamContentScheduleGate(
      { startDate: "2026-12-08", startTime: "08:00", timezone: "WITA", examMode: "UJIAN" },
      "PUBLISHED",
      startUtcWita
    );
    expect(opened.allowed).toBe(true);

    // SPECIFIC_DATE daily sessions should gate against earliest session start even if global startDate passed
    const sessionGate = evaluateExamContentScheduleGate(
      {
        startDate: "2026-12-01",
        startTime: "07:00",
        timezone: "WIB",
        enableDailyWindow: true,
        dailySessions: [
          { id: "s1", dateMode: "SPECIFIC_DATE", date: "2026-12-10", startTime: "09:00", endTime: "11:00" },
        ],
      },
      "PUBLISHED",
      Date.parse("2026-12-05T03:00:00Z")
    );
    expect(sessionGate.allowed).toBe(false);
    expect(sessionGate.reason).toBe("EXAM_NOT_STARTED_YET");

    // PR mode and closed exams bypass schedule blocking
    expect(
      evaluateExamContentScheduleGate(
        { startDate: "2099-01-01", startTime: "08:00", examMode: "PR" },
        "PUBLISHED",
        Date.parse("2026-01-01T00:00:00Z")
      ).allowed
    ).toBe(true);
    expect(
      evaluateExamContentScheduleGate(
        { startDate: "2099-01-01", startTime: "08:00", examMode: "UJIAN" },
        "closed",
        Date.parse("2026-01-01T00:00:00Z")
      ).allowed
    ).toBe(true);
  });

  it("blocks /key and /test with 403 EXAM_NOT_STARTED_YET before start while keeping kisi-kisi 200 unlocked", async () => {
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevAuth = process.env.TURSO_AUTH_TOKEN;
    const prevRead = process.env.VITE_TURSO_READ_TOKEN;
    const prevSecret = process.env.TURSO_EXAM_SECRET;
    const originalFetch = globalThis.fetch;

    process.env.TURSO_DATABASE_URL = "https://turso-unit-test.turso.io";
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.VITE_TURSO_READ_TOKEN = "ro-unit-token";
    process.env.TURSO_EXAM_SECRET = "test-turso-exam-secret-32-chars-minimum";

    const futureDate = "2099-12-20";
    const futureConfig = {
      examName: "Ujian Akhir Semester",
      subject: "IPA",
      startDate: futureDate,
      startTime: "08:00",
      timezone: "WIB",
      examMode: "UJIAN",
      version: 2,
    };
    const safeKisi = [
      {
        id: "q-lock-1",
        questionType: "MULTIPLE_CHOICE",
        level: "L1",
        category: "Ekosistem",
        kisiKisi: "Mengidentifikasi komponen biotik dan abiotik.",
      },
    ];
    const secretQuestions = [
      {
        id: "q-lock-1",
        questionType: "MULTIPLE_CHOICE",
        level: "L1",
        category: "Ekosistem",
        kisiKisi: "Mengidentifikasi komponen biotik dan abiotik.",
        questionText: "Manakah yang termasuk komponen abiotik?",
        options: ["Air", "Padi", "Katak", "Jamur"],
        correctAnswer: "Air",
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://turso-unit-test.turso.io/v2/pipeline")) {
        const bodyJson = JSON.parse(String(init?.body || "{}"));
        const sql = String(bodyJson?.requests?.[0]?.stmt?.sql || "");
        if (sql.includes("turso_exam_kisi_kisi")) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  type: "ok",
                  response: {
                    result: {
                      rows: [
                        [
                          { type: "text", value: "LOCK99" },
                          { type: "text", value: "PUBLISHED" },
                          { type: "integer", value: "2" },
                          { type: "text", value: "IPA" },
                          { type: "text", value: JSON.stringify(futureConfig) },
                          { type: "text", value: JSON.stringify(safeKisi) },
                        ],
                      ],
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({ results: [{ type: "ok", response: { result: { rows: [] } } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("/rest/v1/exams")) {
        return new Response(
          JSON.stringify({
            code: "LOCK99",
            author_id: "teacher-1",
            school: "SDN 1",
            status: "PUBLISHED",
            config: futureConfig,
            questions: secretQuestions,
            created_at: "2026-12-01T00:00:00Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("/rest/v1/registered_students")) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      throw new Error(`Unexpected fetch in test: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      // 1. Kisi-kisi must still be readable (200) without keys or questions
      const kisiRes = await handleExamKisiKisiRequest({ code: "LOCK99", fresh: true });
      expect(kisiRes.status).toBe(200);
      expect(kisiRes.body?.success).toBe(true);
      expect(kisiRes.body?.items).toEqual(safeKisi);
      expect(JSON.stringify(kisiRes.body)).not.toContain("komponen abiotik");

      // 2. Unauthenticated /key request (even spoofing preview=true) must be rejected 403
      const keyRes = await handleExamKeyRequest({ code: "LOCK99", isPreview: true });
      expect(keyRes.status).toBe(403);
      expect(keyRes.body?.success).toBe(false);
      expect(keyRes.body?.error).toBe("EXAM_NOT_STARTED_YET");
      expect(keyRes.body?.examKey).toBeUndefined();

      // 3. Unauthenticated /test request (even spoofing preview=true) must be rejected 403
      const testRes = await handleExamTestRequest({ code: "LOCK99", isPreview: true });
      expect(testRes.status).toBe(403);
      expect(testRes.body?.success).toBe(false);
      expect(testRes.body?.error).toBe("EXAM_NOT_STARTED_YET");
      expect(testRes.body?.questions).toBeUndefined();
      expect(JSON.stringify(testRes.body)).not.toContain("komponen abiotik");
      expect(JSON.stringify(testRes.body)).not.toContain("Katak");
    } finally {
      globalThis.fetch = originalFetch;
      restoreEnv("TURSO_DATABASE_URL", prevUrl);
      restoreEnv("TURSO_AUTH_TOKEN", prevAuth);
      restoreEnv("VITE_TURSO_READ_TOKEN", prevRead);
      restoreEnv("TURSO_EXAM_SECRET", prevSecret);
    }
  });

  it("reads /meta from separated turso_exam_kisi_kisi without Supabase and returns verified ro Turso hint", async () => {
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevAuth = process.env.TURSO_AUTH_TOKEN;
    const prevRead = process.env.VITE_TURSO_READ_TOKEN;
    const originalFetch = globalThis.fetch;

    const mockRoJwt = `eyJhbGciOiJFZERTQSJ9.${Buffer.from(JSON.stringify({ a: "ro" })).toString("base64url")}.sig`;
    process.env.TURSO_DATABASE_URL = "https://turso-meta-test.turso.io";
    delete process.env.TURSO_AUTH_TOKEN;
    process.env.VITE_TURSO_READ_TOKEN = mockRoJwt;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith("https://turso-meta-test.turso.io/v2/pipeline")) {
        throw new Error(`Unexpected non-Turso fetch during /meta: ${url}`);
      }
      const bodyJson = JSON.parse(String(init?.body || "{}"));
      const sql = String(bodyJson?.requests?.[0]?.stmt?.sql || "");
      expect(sql).toContain("FROM turso_exam_kisi_kisi");

      return new Response(
        JSON.stringify({
          results: [
            {
              type: "ok",
              response: {
                result: {
                  rows: [
                    [
                      { type: "text", value: "META01" },
                      { type: "text", value: "PUBLISHED" },
                      { type: "integer", value: "5" },
                      { type: "text", value: "Fisika" },
                      {
                        type: "text",
                        value: JSON.stringify({
                          subject: "Fisika",
                          authorName: "Pak Made",
                          authorSchool: "SMA Negeri 1",
                          startDate: "2026-12-20",
                          startTime: "08:00",
                          timezone: "WITA",
                          version: 5,
                        }),
                      },
                      { type: "text", value: "[]" },
                    ],
                  ],
                },
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const res = await handleExamMetaRequest({ code: "META01", isPreview: false, fresh: false });
      expect(res.status).toBe(200);
      expect(res.body?.success).toBe(true);
      expect(res.body?.source).toBe("turso_public_meta");
      expect(res.body?.authorName).toBe("Pak Made");
      expect(res.body?.authorSchool).toBe("SMA Negeri 1");
      expect(res.body?.version).toBe(5);
      expect(res.body?.tursoUrl).toBe("https://turso-meta-test.turso.io");
      expect(res.body?.tursoReadToken).toBe(mockRoJwt);
      expect(res.body?.questions).toBeUndefined();
      expect(res.body?.examKey).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
      restoreEnv("TURSO_DATABASE_URL", prevUrl);
      restoreEnv("TURSO_AUTH_TOKEN", prevAuth);
      restoreEnv("VITE_TURSO_READ_TOKEN", prevRead);
    }
  });

  it("backfills turso_exam_kisi_kisi from encrypted turso_exams and supports kisi-kisi-only updates in syncUpdatedConfigIntoTursoExamBundle", async () => {
    const prevUrl = process.env.TURSO_DATABASE_URL;
    const prevAuth = process.env.TURSO_AUTH_TOKEN;
    const prevSecret = process.env.TURSO_EXAM_SECRET;
    const originalFetch = globalThis.fetch;

    const secret = "test-turso-exam-secret-32-chars-minimum";
    process.env.TURSO_DATABASE_URL = "https://turso-sync-test.turso.io";
    process.env.TURSO_AUTH_TOKEN = "rw-test-token";
    process.env.TURSO_EXAM_SECRET = secret;

    const legacyBundle = buildTursoSafeBundle({
      code: "LEG01",
      status: "PUBLISHED",
      version: 1,
      config: { subject: "Biologi", startDate: "2026-12-08", version: 1 },
      questions: [
        {
          id: "q-leg-1",
          questionType: "MULTIPLE_CHOICE",
          level: "L2",
          category: "Sel",
          kisiKisi: "Mengidentifikasi fungsi mitokondria.",
          questionText: "Organel penghasil ATP pada sel eukariotik adalah...",
          options: ["Mitokondria", "Ribosom", "Lisosom", "Badan Golgi"],
          correctAnswer: "Mitokondria",
        },
      ],
    });
    const encryptedLegacy = encryptTursoBundlePayload(secret, "LEG01", legacyBundle);

    const executedSqls: string[] = [];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyJson = JSON.parse(String(init?.body || "{}"));
      const stmts = (bodyJson?.requests || [])
        .filter((r: any) => r.type === "execute")
        .map((r: any) => String(r.stmt?.sql || ""));
      executedSqls.push(...stmts);

      const firstSql = stmts[0] || "";
      if (firstSql.includes("CREATE TABLE IF NOT EXISTS")) {
        return new Response(
          JSON.stringify({ results: [{ type: "ok", response: { result: { rows: [] } } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (firstSql.includes("FROM turso_exams")) {
        const argCode = String(bodyJson?.requests?.[0]?.stmt?.args?.[0]?.value || "");
        if (argCode === "LEG01") {
          return new Response(
            JSON.stringify({
              results: [
                {
                  type: "ok",
                  response: {
                    result: {
                      rows: [
                        [
                          { type: "text", value: "PUBLISHED" },
                          { type: "text", value: encryptedLegacy },
                        ],
                      ],
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({ results: [{ type: "ok", response: { result: { rows: [] } } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (firstSql.includes("FROM turso_exam_kisi_kisi")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                type: "ok",
                response: {
                  result: {
                    rows: [[{ type: "text", value: "PUBLISHED" }]],
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Write pipeline (UPDATE turso_exams + INSERT ON CONFLICT turso_exam_kisi_kisi OR UPDATE turso_exam_kisi_kisi)
      const serializedBody = String(init?.body || "");
      expect(serializedBody).not.toContain("Organel penghasil ATP");
      expect(serializedBody).not.toContain("Ribosom");

      return new Response(
        JSON.stringify({
          results: stmts.map(() => ({ type: "ok", response: { result: { rows: [] } } })),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      // 1. Legacy exam in turso_exams -> should update turso_exams AND upsert/backfill turso_exam_kisi_kisi
      const okLegacy = await syncUpdatedConfigIntoTursoExamBundle(
        "LEG01",
        { subject: "Biologi", startDate: "2026-12-09", targetClasses: ["SMAN 1 - X 1"] },
        2
      );
      expect(okLegacy).toBe(true);
      expect(executedSqls.some((s) => s.includes("INSERT INTO turso_exam_kisi_kisi"))).toBe(true);

      // 2. Exam present only in turso_exam_kisi_kisi -> should update turso_exam_kisi_kisi directly
      executedSqls.length = 0;
      const okKisiOnly = await syncUpdatedConfigIntoTursoExamBundle(
        "KISI_ONLY_01",
        { subject: "Kimia", startDate: "2026-12-10", targetClasses: ["SMAN 2 - XI 1"] },
        3
      );
      expect(okKisiOnly).toBe(true);
      expect(executedSqls.some((s) => s.includes("UPDATE turso_exam_kisi_kisi"))).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
      restoreEnv("TURSO_DATABASE_URL", prevUrl);
      restoreEnv("TURSO_AUTH_TOKEN", prevAuth);
      restoreEnv("TURSO_EXAM_SECRET", prevSecret);
    }
  });
});


