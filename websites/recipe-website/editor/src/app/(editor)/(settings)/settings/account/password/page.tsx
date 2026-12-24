import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth, listOwnSessions, redirectToLogin } from "@/auth";
import { otherEditorName } from "../otherEditor";
import { ChangePasswordForm } from "./ChangePasswordForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "Change password" };

/**
 * Change password (71h), where canvas B's link on Account & devices leads.
 * It says what the change does before it is made: the other devices on this
 * editor are signed out, this one stays, API tokens keep working, and the
 * other editor (its own sign-ins, 47e De13) takes the new password with the
 * next sync.
 */
export default async function ChangePasswordPage() {
  const owner = await auth();
  if (!owner) return redirectToLogin(`/settings/account/password`);
  const [listed, otherEditor] = await Promise.all([
    listOwnSessions(),
    otherEditorName(),
  ]);
  const others = Math.max(0, (listed?.sessions.length ?? 1) - 1);
  return (
    <PageMain>
      <PageSection maxWidth="xl" grow className="flex flex-col gap-6">
        <header className="flex flex-col gap-1.5">
          <p className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">
            Account &amp; devices
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            Change password
          </h1>
          <p className="text-sm text-muted-foreground">
            For{" "}
            <span className="font-mono text-foreground">
              {owner.user.email}
            </span>
          </p>
        </header>
        <ChangePasswordForm email={owner.user.email} />
        <ul
          className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground"
          data-testid="password-effects"
        >
          <li>
            {others === 0
              ? "This is the only device signed in on this editor, and it stays signed in."
              : `This device stays signed in. The other ${others === 1 ? "device" : `${others} devices`} on this editor ${others === 1 ? "is" : "are"} signed out.`}
          </li>
          <li>
            On {otherEditor}, the new password works after the next sync.
            Devices signed in there stay signed in until you sign them out
            there.
          </li>
          <li>API tokens keep working.</li>
        </ul>
      </PageSection>
    </PageMain>
  );
}
