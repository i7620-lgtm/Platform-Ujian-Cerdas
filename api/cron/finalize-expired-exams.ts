// Self-contained Vercel ESM Serverless Handler (Zero relative .ts imports)
import crypto from "node:crypto";

export const config = {
  maxDuration: 60,
};

function isValidSupabaseKey(val?: string): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  return trimmed.length > 30 && !/your_.*here/i.test(trimmed) && !/\s/.test(trimmed);
}

export function verifyCronAuthorization(authHeader: unknown, cronSecret: string): boolean {
  if (!cronSecret) return false;
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const headerStr = String(raw || "").trim();
  if (!/^Bearer\s+/i.test(headerStr)) return false;
  const token = headerStr.replace(/^Bearer\s+/i, "").trim();
  if (!token) return false;

  const expectedDigest = crypto.createHash("sha256").update(cronSecret, "utf8").digest();
  const actualDigest = crypto.createHash("sha256").update(token, "utf8").digest();
  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

export default async function handler(req: any, res: any) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ success: false, error: "METHOD_NOT_ALLOWED" });
  }

  const cronSecret = String(process.env.CRON_SECRET || "").trim();
  if (!cronSecret) {
    return res.status(503).json({
      success: false,
      error: "CRON_SECRET_NOT_CONFIGURED",
    });
  }

  const authHeader = req?.headers?.authorization ?? req?.headers?.Authorization;
  if (!verifyCronAuthorization(authHeader, cronSecret)) {
    return res.status(401).json({
      success: false,
      error: "UNAUTHORIZED",
    });
  }

  const supabaseUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "",
  )
    .trim()
    .replace(/\/+$/, "");
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (!supabaseUrl || !isValidSupabaseKey(serviceRoleKey)) {
    return res.status(503).json({
      success: false,
      error: "SUPABASE_SERVER_CONFIG_MISSING",
    });
  }

  const reqUrl = new URL(String(req?.url || "/"), "http://localhost");
  const rawExamCode = String(
    req?.query?.examCode || reqUrl.searchParams.get("examCode") || "",
  )
    .trim()
    .toUpperCase();
  const rawLimit = parseInt(
    String(req?.query?.limit || reqUrl.searchParams.get("limit") || "200"),
    10,
  );
  const safeLimit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(rawLimit, 1000))
    : 200;

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/auto_finalize_expired_exams`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_exam_code: rawExamCode || null,
        p_limit: safeLimit,
      }),
    });

    const text = await response.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = { raw: text };
    }

    if (!response.ok) {
      return res.status(response.status).json({
        success: false,
        error: "RPC_EXECUTION_FAILED",
        details: payload,
      });
    }

    return res.status(200).json({
      success: true,
      result: payload,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "INTERNAL_SERVER_ERROR",
    });
  }
}
