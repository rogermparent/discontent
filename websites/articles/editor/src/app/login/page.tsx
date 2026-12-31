import { redirect } from "next/navigation";
import { REMEMBER_ME_SECONDS } from "@discontent/auth/config";
import { LoginForm } from "@discontent/auth/LoginForm";
import { safeRedirectPath } from "@discontent/auth/redirect";
import { auth } from "@/auth";
import { signInAction } from "@/actions/site";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { redirectTo: asked } = await searchParams;
  const redirectTo = safeRedirectPath(asked, "/");
  if (await auth()) redirect(redirectTo);
  return (
    <main className="mx-auto w-full max-w-xl p-4">
      <h1 className="my-4 font-display text-3xl font-bold">Sign in</h1>
      <LoginForm
        action={signInAction}
        redirectTo={redirectTo}
        rememberDays={Math.round(REMEMBER_ME_SECONDS / 86_400)}
      />
    </main>
  );
}
