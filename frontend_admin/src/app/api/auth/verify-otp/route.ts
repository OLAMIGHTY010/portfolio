import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getCookieOptions,
  getOtpConfig,
  MAX_OTP_ATTEMPTS,
  normalizeEmail,
  OTP_CHALLENGE_COOKIE,
  OTP_TTL_MS,
  OTP_VERIFIED_COOKIE,
  signCookiePayload,
  verifyCookiePayload,
  verifyOtpHash,
  type OtpChallengePayload,
  type OtpVerifiedPayload,
} from "@/lib/auth/otp";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = typeof body?.email === "string" ? body.email : "";
    const rawCode = typeof body?.code === "string" ? body.code : "";
    const email = normalizeEmail(rawEmail);
    const code = rawCode.replace(/\s+/g, "");

    if (!email || !/^\d{6}$/.test(code)) {
      return NextResponse.json(
        { error: "Please enter the 6-digit verification code." },
        { status: 400 }
      );
    }

    const { serviceRoleKey } = getOtpConfig();
    if (!serviceRoleKey) {
      return NextResponse.json(
        { error: "Server auth configuration is missing." },
        { status: 500 }
      );
    }

    const cookieStore = await cookies();
    const challengeCookie = cookieStore.get(OTP_CHALLENGE_COOKIE)?.value;
    const challenge = verifyCookiePayload<OtpChallengePayload>(
      challengeCookie,
      serviceRoleKey
    );

    if (!challenge || challenge.email !== email) {
      return NextResponse.json(
        {
          error:
            "Verification session not found or expired. Please request a new code.",
        },
        { status: 400 }
      );
    }

    if (Date.now() > challenge.expiresAt) {
      const expiredRes = NextResponse.json(
        { error: "Verification code has expired. Please request a new one." },
        { status: 400 }
      );
      expiredRes.cookies.set(OTP_CHALLENGE_COOKIE, "", getCookieOptions(0));
      return expiredRes;
    }

    if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
      const lockedRes = NextResponse.json(
        {
          error:
            "Too many incorrect attempts. Please request a new verification code.",
        },
        { status: 429 }
      );
      lockedRes.cookies.set(OTP_CHALLENGE_COOKIE, "", getCookieOptions(0));
      return lockedRes;
    }

    const isValid = verifyOtpHash(
      challenge.email,
      code,
      challenge.expiresAt,
      challenge.codeHash,
      serviceRoleKey
    );

    if (!isValid) {
      const nextAttempts = challenge.attempts + 1;
      const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
      const failRes = NextResponse.json(
        {
          error:
            remaining > 0
              ? `Invalid verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
              : "Too many incorrect attempts. Please request a new verification code.",
        },
        { status: remaining > 0 ? 400 : 429 }
      );

      if (remaining > 0) {
        const updatedChallenge: OtpChallengePayload = {
          ...challenge,
          attempts: nextAttempts,
        };
        const remainingSeconds = Math.max(
          1,
          Math.floor((challenge.expiresAt - Date.now()) / 1000)
        );
        failRes.cookies.set(
          OTP_CHALLENGE_COOKIE,
          signCookiePayload(updatedChallenge, serviceRoleKey),
          getCookieOptions(remainingSeconds)
        );
      } else {
        failRes.cookies.set(OTP_CHALLENGE_COOKIE, "", getCookieOptions(0));
      }

      return failRes;
    }

    const verifiedPayload: OtpVerifiedPayload = {
      email: challenge.email,
      userId: challenge.userId,
      expiresAt: Date.now() + OTP_TTL_MS,
    };

    const response = NextResponse.json({ success: true });
    response.cookies.set(OTP_CHALLENGE_COOKIE, "", getCookieOptions(0));
    response.cookies.set(
      OTP_VERIFIED_COOKIE,
      signCookiePayload(verifiedPayload, serviceRoleKey),
      getCookieOptions(Math.floor(OTP_TTL_MS / 1000))
    );
    return response;
  } catch (err) {
    console.error("Verify OTP error:", err);
    return NextResponse.json(
      { error: "Unable to verify code. Please try again." },
      { status: 500 }
    );
  }
}
