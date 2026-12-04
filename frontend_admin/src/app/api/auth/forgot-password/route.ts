import { NextResponse } from "next/server";
import {
  findAuthUserByEmail,
  generateSixDigitOtp,
  getCookieOptions,
  getOtpConfig,
  hashOtpCode,
  normalizeEmail,
  OTP_CHALLENGE_COOKIE,
  OTP_TTL_MS,
  OTP_VERIFIED_COOKIE,
  sendOtpEmail,
  signCookiePayload,
  type OtpChallengePayload,
} from "@/lib/auth/otp";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = typeof body?.email === "string" ? body.email : "";
    const email = normalizeEmail(rawEmail);

    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const { supabaseUrl, serviceRoleKey, resendApiKey, adminEmail, fromEmail } =
      getOtpConfig();

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        {
          error:
            "Server auth config is incomplete. Add SUPABASE_SERVICE_ROLE_KEY in your Vercel Environment Variables.",
        },
        { status: 500 }
      );
    }

    if (!resendApiKey) {
      return NextResponse.json(
        {
          error:
            "Email config is missing. Add RESEND_API_KEY in your Vercel Environment Variables.",
        },
        { status: 500 }
      );
    }

    // Do not leak whether an email is registered or matches ADMIN_EMAIL
    if (adminEmail && email !== adminEmail) {
      return NextResponse.json({ success: true });
    }

    const user = await findAuthUserByEmail(supabaseUrl, serviceRoleKey, email);
    if (!user) {
      return NextResponse.json({ success: true });
    }

    const code = generateSixDigitOtp();
    const expiresAt = Date.now() + OTP_TTL_MS;
    const codeHash = hashOtpCode(email, code, expiresAt, serviceRoleKey);

    await sendOtpEmail({
      apiKey: resendApiKey,
      from: fromEmail,
      to: email,
      code,
    });

    const challenge: OtpChallengePayload = {
      email,
      userId: user.id,
      expiresAt,
      attempts: 0,
      codeHash,
    };

    const response = NextResponse.json({ success: true });
    response.cookies.set(
      OTP_CHALLENGE_COOKIE,
      signCookiePayload(challenge, serviceRoleKey),
      getCookieOptions(Math.floor(OTP_TTL_MS / 1000))
    );
    response.cookies.set(OTP_VERIFIED_COOKIE, "", getCookieOptions(0));
    return response;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to send verification code.";
    console.error("Forgot password OTP error:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
