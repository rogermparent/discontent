import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { listAccountLinks } from "@discontent/auth/links";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { accountLinkStore, auth, redirectToLogin } from "@/auth";
import { When } from "@/curator/time";
import { listAccounts } from "recipe-editor/controller/account/accounts";
import { cancelLinkAction } from "recipe-editor/controller/actions/accountLinks";
import { otherEditorName } from "../account/otherEditor";
import { InviteForm, ResetForm } from "./MakeLink";

export const dynamic = "force-dynamic";

export const metadata = { title: "People" };

const card = "flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5";
const hint = "text-sm text-muted-foreground";

/**
 * Settings › People: who has an account, a link that invites someone new, one
 * that resets a forgotten password, and the links still waiting. Accounts are
 * in the content, so the other editor has them too; links are this editor's
 * own (`@discontent/auth/links`), and the page says so.
 */
export default async function PeoplePage() {
  const owner = await auth();
  if (!owner) return redirectToLogin("/settings/people");
  const [accounts, links, otherEditor] = await Promise.all([
    listAccounts(getContentDirectory()),
    listAccountLinks(accountLinkStore()),
    otherEditorName(),
  ]);

  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow className="flex flex-col gap-6">
        <header className="flex flex-col gap-1.5">
          <p className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">
            System
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            People
          </h1>
          <p className={hint}>
            Everyone with an account can do everything here: change or delete
            recipes, change settings, and invite others.
          </p>
        </header>

        <section aria-labelledby="people-invite" className={card}>
          <div className="flex flex-col gap-1">
            <h2
              id="people-invite"
              className="font-display text-lg font-semibold"
            >
              Invite someone
            </h2>
            <p className={hint}>
              Makes a link for you to send. They open it, choose a password, and
              they&apos;re in. It works once, for 7 days.
            </p>
          </div>
          <InviteForm />
        </section>

        <section aria-labelledby="people-accounts" className={card}>
          <div className="flex flex-col gap-1">
            <h2
              id="people-accounts"
              className="font-display text-lg font-semibold"
            >
              Accounts
            </h2>
            <p className={hint}>
              Someone who forgot their password can choose another with a reset
              link. It works once, for 24 hours.
            </p>
          </div>
          <ul className="flex flex-col" data-testid="account-list">
            {accounts.map(({ id, email }) => (
              <li
                key={id}
                className="border-t py-3 first:border-t-0 first:pt-0"
              >
                <ResetForm email={email} you={id === owner.user.id} />
              </li>
            ))}
          </ul>
          <p className={hint}>
            A new account or password works on {otherEditor} after the next
            sync.
          </p>
        </section>

        {links.length > 0 && (
          <section aria-labelledby="people-links" className={card}>
            <div className="flex flex-col gap-1">
              <h2
                id="people-links"
                className="font-display text-lg font-semibold"
              >
                Links not used yet
              </h2>
              <p className={hint}>
                Made on this editor, and they work only here.
              </p>
            </div>
            <ul className="flex flex-col" data-testid="link-list">
              {links.map((link) => (
                <li
                  key={link.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t py-3 first:border-t-0 first:pt-0"
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-mono text-sm [overflow-wrap:anywhere]">
                      {link.email}
                    </p>
                    <p className={hint}>
                      {link.kind === "invite" ? "Invite" : "Password reset"},
                      until <When epoch={link.expiresAt} />
                    </p>
                  </div>
                  <form action={cancelLinkAction}>
                    <input type="hidden" name="id" value={link.id} />
                    <SubmitButton
                      size="sm"
                      variant="outline"
                      aria-label={`Cancel the link for ${link.email}`}
                      pendingChildren="Cancelling…"
                    >
                      Cancel link
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        )}
      </PageSection>
    </PageMain>
  );
}
