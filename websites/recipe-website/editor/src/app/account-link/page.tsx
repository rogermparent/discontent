import Link from "next/link";
import { AccountLinkForm } from "@discontent/auth/AccountLinkForm";
import { REMEMBER_ME_SECONDS } from "@discontent/auth/config";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth } from "@/auth";
import {
  openLinkAction,
  redeemLinkAction,
} from "recipe-editor/controller/actions/accountLinks";
import { signOutAction } from "../authActions";
import { SignOutForm } from "../SignOutForm";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Your account",
  robots: { index: false },
};

/**
 * Where an invite or a password reset link lands, signed out
 * (`docs/account-links.md`). The token is after the address's `#`, so this
 * page, on the server, never sees it: the form reads it in the browser.
 */
export default async function AccountLinkPage() {
  const owner = await auth();
  return (
    <PageMain>
      <PageSection maxWidth="xl" grow className="flex flex-col gap-6">
        <AccountLinkForm
          open={openLinkAction}
          action={redeemLinkAction}
          signedInAs={owner?.user.email}
          rememberDays={Math.round(REMEMBER_ME_SECONDS / 86_400)}
          signIn={
            <Link href="/login" className="font-medium underline">
              sign in
            </Link>
          }
          signOut={
            <SignOutForm action={signOutAction.bind(null, "/login")}>
              <SubmitButton pendingChildren="Signing out…">
                Sign out
              </SubmitButton>
            </SignOutForm>
          }
        />
      </PageSection>
    </PageMain>
  );
}
