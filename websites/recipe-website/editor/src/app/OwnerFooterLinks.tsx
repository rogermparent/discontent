import { auth } from "@/auth";
import { buttonVariants } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  FooterLink,
  footerColumnHeadingClass,
  footerLinkClass,
} from "recipe-website-common/components/AppLayout/nav";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import { signOutAction, startSignInAction } from "./authActions";
import { SignOutForm } from "./SignOutForm";

const manageLinks = [
  { name: "New Recipe", href: "/new-recipe" },
  { name: "Settings", href: "/settings" },
  { name: "Content Sync", href: "/git" },
];

const curatorLinks = [
  { name: "Curator", href: "/curator" },
  /* 66b: Suggestions; 66e: the curator's Build it panel, opened. */
  { name: "Suggestions", href: "/curator?build=plan" },
];

/** 72c: signed in only, like its page. */
const diaryLink = { name: "Kitchen diary", href: "/made" };

/**
 * The editor-only "Manage" footer column: owner destinations plus the Sign
 * In/Out control. Passed to AppLayout as `footerNavItems`, so the export
 * (reader) footer never renders it. The Sign In/Out control is a form submit
 * styled with `buttonVariants({ variant: "link" })` (padding/height stripped) so
 * it reads as a text link aligned with the column, not a boxed button.
 */
export async function OwnerFooterLinks() {
  const session = await auth();
  /* 44d: the curator, beside New Recipe — signed in, when its page exists
   * (`curatorSetup`, `/curator`'s own rule since 65f's review: a Claude key
   * beside no local model sets up Ask but not the curator). */
  const links = session
    ? manageLinks.flatMap((item) =>
        item.href === "/new-recipe"
          ? [item, ...(curatorSetup() ? curatorLinks : []), diaryLink]
          : [item],
      )
    : manageLinks;
  const linkClass = cn(
    buttonVariants({ variant: "link" }),
    "h-auto justify-start p-0",
    footerLinkClass,
  );
  return (
    <div>
      <h2 className={footerColumnHeadingClass}>Manage</h2>
      <div className="flex flex-col gap-2">
        {links.map((item) => (
          <FooterLink key={item.href} item={item} className={footerLinkClass} />
        ))}
        {/*
          47e: both go back to the page they were pressed on (its Referer,
          same host only) — Sign In by way of /login.
        */}
        {session ? (
          /* 64b (D8): the device's kept copies go before the session. */
          <SignOutForm
            className="contents"
            action={async () => {
              "use server";
              await signOutAction();
            }}
          >
            <button type="submit" className={linkClass}>
              Sign Out
            </button>
          </SignOutForm>
        ) : (
          <form className="contents" action={startSignInAction}>
            <button type="submit" className={linkClass}>
              Sign In
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
