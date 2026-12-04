"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { UpdatePasswordForm } from "@/components/auth/update-password-form";
import { SITE_CONFIG } from "@/lib/constants";
import { AlertCircle, KeyRound, Loader2 } from "lucide-react";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const errorParam = searchParams.get("error");
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function verifyRecoverySession() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();

        const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
          if (!active) return;
          if (event === "PASSWORD_RECOVERY" || session?.user) {
            setHasSession(true);
            setChecking(false);
          }
        });
        unsubscribe = () => authListener.subscription.unsubscribe();

        const { data } = await supabase.auth.getUser();
        if (!active) return;

        if (data.user) {
          setHasSession(true);
        }
      } catch {
        // Leave hasSession as false on error
      } finally {
        if (active) {
          setChecking(false);
        }
      }
    }

    verifyRecoverySession();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <KeyRound className="h-6 w-6 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">Reset Password</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Set a new password for {SITE_CONFIG.name.split(" ")[0]}&apos;s portfolio
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-6">
          {checking ? (
            <div className="flex flex-col items-center justify-center py-6 gap-3">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Verifying reset session...</p>
            </div>
          ) : hasSession && !errorParam ? (
            <UpdatePasswordForm redirectTo="/admin" />
          ) : (
            <div className="space-y-4 text-center">
              <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive text-sm text-left">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>
                  This verification link is invalid or has expired. Please request a new verification code.
                </span>
              </div>
              <Button className="w-full" render={<Link href="/login?mode=forgot" />}>
                Request New Code
              </Button>
              <Button variant="ghost" className="w-full" render={<Link href="/login" />}>
                Back to Sign In
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
