import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  getCookieOptions,
  getOtpConfig,
  OTP_VERIFIED_COOKIE,
  verifyCookiePayload,
  type OtpVerifiedPayload,
} from "@/lib/auth/otp";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const password = typeof body?.password === "string" ? body.password : "";

    if (password.length < 8) {
      return NextResponse.json(
        { error: "Password must be at least 8 characters long." },
        { status: 400 }
      );
    }

    const { supabaseUrl, serviceRoleKey, adminEmail } = getOtpConfig();
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: "Server auth configuration is missing." },
        { status: 500 }
      );
    }

    const cookieStore = await cookies();
    const verifiedCookie = cookieStore.get(OTP_VERIFIED_COOKIE)?.value;
    const verified = verifyCookiePayload<OtpVerifiedPayload>(
      verifiedCookie,
      serviceRoleKey
    );

    if (!verified || Date.now() > verified.expiresAt) {
      const expiredRes = NextResponse.json(
        {
          error:
            "Verification expired. Please verify your email with a new one-time code.",
        },
        { status: 401 }
      );
      expiredRes.cookies.set(OTP_VERIFIED_COOKIE, "", getCookieOptions(0));
      return expiredRes;
    }

    if (adminEmail && verified.email !== adminEmail) {
      return NextResponse.json(
        { error: "Unauthorized account." },
        { status: 403 }
      );
    }

    const adminClient = createSupabaseAdminClient(supabaseUrl, serviceRoleKey);
    const { error: updateError } = await adminClient.auth.admin.updateUserById(
      verified.userId,
      { password }
    );

    if (updateError) {
      return NextResponse.json(
        { error: updateError.message },
        { status: 400 }
      );
    }

    const response = NextResponse.json({ success: true });
    response.cookies.set(OTP_VERIFIED_COOKIE, "", getCookieOptions(0));
    return response;
  } catch (err) {
    console.error("Reset password error:", err);
    return NextResponse.json(
      { error: "Failed to update password. Please try again." },
      { status: 500 }
    );
  }
}
