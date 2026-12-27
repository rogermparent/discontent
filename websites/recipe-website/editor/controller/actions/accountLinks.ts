"use server";

/**
 * Account links' actions: a signed-in person makes and cancels them (People),
 * and whoever holds one opens and uses it (`/account-link`, signed out).
 *
 * A link's address comes back in `makeLinkAction`'s answer **only**, as a new
 * API token does (48d), and nothing here logs a token or a password.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cancelAccountLink, type AccountLink } from "@discontent/auth/links";
import { checkLinkLimit } from "@discontent/auth/limits";
import type {
  OpenLinkState,
  RedeemLinkState,
} from "@discontent/auth/AccountLinkForm";
import { verifyPassword } from "@discontent/auth/password";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { MergeInProgressError } from "@discontent/cms/git/commit";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import {
  accountLinkStore,
  auth,
  currentPasswordAccepted,
  currentPasswordRefusal,
  endSignIns,
  signInWithPassword,
} from "@/auth";
import {
  NewPasswordError,
  makeLink,
  openLink,
  readNewPassword,
  redeemLink,
} from "../account/accountLinks";
import { AccountError, findAccount } from "../account/accounts";

const PEOPLE_PATH = "/settings/people";

export interface MakeLinkState {
  /** The link from its path on, this once. The page adds its own address. */
  path?: string;
  link?: AccountLink;
  error?: string;
  /** The field the error is about. */
  field?: "email" | "password";
  /** What was typed, kept on an error. */
  email?: string;
}

function said(what: string, error: unknown): void {
  console.error(
    `[account] ${what}:`,
    error instanceof Error ? error.message : String(error),
  );
}

export async function makeLinkAction(
  _previous: MakeLinkState,
  formData: FormData,
): Promise<MakeLinkState> {
  const session = await auth();
  if (!session?.user?.email) return { error: "Sign in first." };
  const madeBy = session.user.email;
  const email = String(formData.get("email") ?? "");
  const password = formData.get("password");
  const kind = formData.get("kind") === "reset" ? "reset" : "invite";
  if (typeof password !== "string" || !password) {
    return { error: "Enter your own password.", field: "password", email };
  }
  const content = getContentDirectory();
  try {
    /* A try at the password counts as a sign-in's does (71h). */
    const refusal = await currentPasswordRefusal(madeBy);
    if (refusal) return { error: refusal, email };
    const maker = await findAccount(content, madeBy);
    if (!(await verifyPassword({ hash: maker?.password, password }))) {
      return {
        error: "That isn't your password.",
        field: "password",
        email,
      };
    }
    await currentPasswordAccepted(madeBy);
    const made = await makeLink(content, accountLinkStore(), {
      kind,
      email,
      madeBy,
    });
    revalidatePath(PEOPLE_PATH);
    return made;
  } catch (error) {
    if (error instanceof AccountError) {
      return { error: error.message, field: "email", email };
    }
    said("a link wasn't made", error);
    return { error: "Couldn't make the link. Try again.", email };
  }
}

export async function cancelLinkAction(formData: FormData): Promise<void> {
  const session = await auth();
  if (!session?.user?.email) return;
  await cancelAccountLink(accountLinkStore(), formData.get("id"));
  revalidatePath(PEOPLE_PATH);
}

const SLOW_DOWN = "Too many tries just now. Try again in a minute.";

/** What the link in the form is for. Uses nothing up. */
export async function openLinkAction(
  formData: FormData,
): Promise<OpenLinkState> {
  try {
    const store = accountLinkStore();
    if ((await checkLinkLimit(store)) !== null) return { error: SLOW_DOWN };
    const link = await openLink(
      getContentDirectory(),
      store,
      formData.get("token"),
    );
    if (!link) return { gone: true };
    const { kind, email, tokens } = link;
    return { link: { kind, email, tokens } };
  } catch (error) {
    said("a link couldn't be read", error);
    return { error: "Couldn't read the link." };
  }
}

/**
 * Use a link: the account made, or its password replaced and every sign-in of
 * it ended; then this browser signed in, and home.
 */
export async function redeemLinkAction(
  _previous: RedeemLinkState,
  formData: FormData,
): Promise<RedeemLinkState> {
  let password: string;
  try {
    password = readNewPassword(formData.get("next"), formData.get("repeat"));
  } catch (error) {
    if (!(error instanceof NewPasswordError)) throw error;
    return { error: error.message, field: error.field };
  }
  let used: Awaited<ReturnType<typeof redeemLink>>;
  try {
    const store = accountLinkStore();
    if ((await checkLinkLimit(store)) !== null) return { error: SLOW_DOWN };
    used = await redeemLink(
      getContentDirectory(),
      store,
      formData.get("token"),
      { password, dropTokens: formData.get("dropTokens") === "on" },
    );
  } catch (error) {
    if (
      error instanceof RepositoryBusyError ||
      error instanceof MergeInProgressError
    ) {
      return {
        error:
          "The editor is in the middle of another change. Your link still works: try again in a few minutes.",
      };
    }
    said("a link's change wasn't saved", error);
    return { error: "Couldn't save that. Your link still works: try again." };
  }
  if (!used) return { gone: true };
  /* Done. What follows can fail without undoing that. */
  if (used.kind === "reset") {
    await endSignIns(used.userId).catch((error) =>
      said("the old sign-ins weren't cleared", error),
    );
    await currentPasswordAccepted(used.email).catch(() => undefined);
  }
  const signIn = new FormData();
  signIn.set("email", used.email);
  signIn.set("password", password);
  signIn.set("redirectTo", "/");
  if (formData.get("remember") === "on") signIn.set("remember", "on");
  /* Goes home when it signs in, by throwing Next's redirect. */
  await signInWithPassword({}, signIn);
  redirect("/login?account=ready");
}
