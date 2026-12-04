import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";

export const OTP_CHALLENGE_COOKIE = "portfolio_otp_challenge";
export const OTP_VERIFIED_COOKIE = "portfolio_otp_verified";
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_OTP_ATTEMPTS = 5;

export interface OtpChallengePayload {
  email: string;
  userId: string;
  expiresAt: number;
  attempts: number;
  codeHash: string;
}

export interface OtpVerifiedPayload {
  email: string;
  userId: string;
  expiresAt: number;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getOtpConfig() {
  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resendApiKey = process.env.RESEND_API_KEY;
  const adminEmail = process.env.ADMIN_EMAIL
    ? normalizeEmail(process.env.ADMIN_EMAIL)
    : null;
  const fromEmail =
    process.env.RESEND_FROM_EMAIL || "Portfolio Security <onboarding@resend.dev>";

  return {
    supabaseUrl,
    serviceRoleKey,
    resendApiKey,
    adminEmail,
    fromEmail,
  };
}

export function createSupabaseAdminClient(
  supabaseUrl: string,
  serviceRoleKey: string
) {
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function findAuthUserByEmail(
  supabaseUrl: string,
  serviceRoleKey: string,
  email: string
) {
  const adminClient = createSupabaseAdminClient(supabaseUrl, serviceRoleKey);
  const target = normalizeEmail(email);

  let page = 1;
  const perPage = 100;

  while (page <= 10) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error) {
      throw new Error(error.message);
    }

    const match = data.users.find(
      (user) => user.email && normalizeEmail(user.email) === target
    );
    if (match) {
      return match;
    }

    if (data.users.length < perPage) {
      break;
    }
    page += 1;
  }

  return null;
}

function deriveSigningKey(secret: string): Buffer {
  return crypto
    .createHmac("sha256", secret)
    .update("portfolio-admin-otp-v1")
    .digest();
}

export function hashOtpCode(
  email: string,
  code: string,
  expiresAt: number,
  secret: string
): string {
  return crypto
    .createHmac("sha256", deriveSigningKey(secret))
    .update(`otp:${normalizeEmail(email)}:${code}:${expiresAt}`)
    .digest("hex");
}

export function verifyOtpHash(
  email: string,
  code: string,
  expiresAt: number,
  expectedHash: string,
  secret: string
): boolean {
  const actualHash = hashOtpCode(email, code, expiresAt, secret);
  const actualBuf = Buffer.from(actualHash, "hex");
  const expectedBuf = Buffer.from(expectedHash, "hex");

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signCookiePayload(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = crypto
    .createHmac("sha256", deriveSigningKey(secret))
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyCookiePayload<T>(
  cookieValue: string | undefined,
  secret: string
): T | null {
  if (!cookieValue) return null;

  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;

  const [encoded, signature] = parts;
  const expectedSig = crypto
    .createHmac("sha256", deriveSigningKey(secret))
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const json = Buffer.from(encoded, "base64url").toString("utf8");
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function getCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function sendOtpEmail(params: {
  apiKey: string;
  from: string;
  to: string;
  code: string;
}) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      subject: "Your Portfolio Admin Password Reset Code",
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
          <h2 style="color: #0f172a; margin-top: 0;">Password Reset Verification</h2>
          <p style="color: #475569; font-size: 14px; line-height: 1.6;">
            Use the one-time verification code below to confirm it's you before changing your portfolio admin password. This code expires in <strong>10 minutes</strong>.
          </p>
          <div style="margin: 24px 0; padding: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; text-align: center;">
            <span style="font-family: monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a;">
              ${params.code}
            </span>
          </div>
          <p style="color: #64748b; font-size: 12px; margin-bottom: 0;">
            If you did not request a password reset, you can safely ignore this email.
          </p>
        </div>
      `,
    }),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData?.message || "Failed to send OTP email via Resend.");
  }
}
