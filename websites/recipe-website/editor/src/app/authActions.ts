"use server";

import type { LoginState } from "@discontent/auth/next";
import {
  auth,
  signInWithPassword,
  signOut,
  signOutEverywhere,
  startSignIn,
} from "@/auth";

/*
 * The sign-in surfaces' server actions (47e). Next checks a server action's
 * Origin against its Host before any of these run.
 */

export async function signInAction(
  state: LoginState,
  formData: FormData,
): Promise<LoginState> {
  return signInWithPassword(state, formData);
}

/** The footer's and ⌘K's Sign In: `/login`, then back to this page. */
export async function startSignInAction(): Promise<void> {
  await startSignIn();
}

/**
 * 69n: the devices this sign-in turned push on for get nothing more —
 * dropped here, on the server, whatever the page managed before it.
 */
async function forgetSessionDevices(): Promise<void> {
  const { pushEnabled } = await import("recipe-editor/controller/push/config");
  if (!pushEnabled()) return;
  const session = await auth();
  if (!session?.session?.id) return;
  const { removeDevices, sessionHash } =
    await import("recipe-editor/controller/push/store");
  await removeDevices({ sessions: [sessionHash(session.session.id)] }).catch(
    () => 0,
  );
}

export async function signOutAction(redirectTo?: string): Promise<void> {
  await forgetSessionDevices();
  await signOut(redirectTo);
}

/**
 * Settings → Account & devices. 69n: no device of this account gets push
 * notifications any more — signed out everywhere, none would be signed in.
 */
export async function signOutEverywhereAction(): Promise<void> {
  const session = await auth();
  if (session?.user?.email) {
    const { pushEnabled } =
      await import("recipe-editor/controller/push/config");
    if (pushEnabled()) {
      const { removeDevices } =
        await import("recipe-editor/controller/push/store");
      await removeDevices({ user: session.user.email }).catch(() => 0);
    }
  }
  await signOutEverywhere();
}
