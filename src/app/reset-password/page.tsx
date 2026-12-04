import { redirect } from "next/navigation";

export default function ResetPasswordRedirectPage() {
  redirect("/login?mode=forgot");
}
