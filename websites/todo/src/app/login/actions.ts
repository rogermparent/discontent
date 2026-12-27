"use server";

import type { LoginState } from "@discontent/auth/next";
import { signInWithPassword, signOut, usersFolder } from "../../auth";

export async function signInAction(
  state: LoginState,
  form: FormData,
): Promise<LoginState> {
  if (!usersFolder()) return { error: "Nobody is set up to sign in here." };
  return signInWithPassword(state, form);
}

export async function signOutAction() {
  if (usersFolder()) await signOut("/login");
}
