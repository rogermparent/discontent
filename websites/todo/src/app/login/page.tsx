import { redirect } from "next/navigation";
import { REMEMBER_ME_SECONDS } from "@discontent/auth/config";
import { safeRedirectPath } from "@discontent/auth/redirect";
import { usersFolder } from "../../auth";
import { SignIn } from "../../components/SignIn";
import { visitorPlace } from "../../todo/place";
import { signInAction } from "./actions";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { redirectTo: asked } = await searchParams;
  const redirectTo = safeRedirectPath(asked, "/");
  if (await visitorPlace()) redirect(redirectTo);
  return (
    <main className="space-y-4">
      <h1 className="text-3xl font-extrabold">Sign in</h1>
      {usersFolder() ? (
        <SignIn
          action={signInAction}
          redirectTo={redirectTo}
          rememberDays={Math.round(REMEMBER_ME_SECONDS / 86_400)}
        />
      ) : (
        <p className="text-lg">
          These lists open only on the computer they are on. To open them from
          elsewhere, say who may sign in (TODO_USERS, in the README).
        </p>
      )}
    </main>
  );
}
