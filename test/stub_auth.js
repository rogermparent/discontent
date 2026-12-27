import { vi } from "vitest";

export const auth = vi.fn();
/* What a signed-out page or server action answers with: off to `/login`. */
export const redirectToLogin = vi.fn();
export const startSignIn = vi.fn();
export const signOut = vi.fn();
export const signOutEverywhere = vi.fn();
export const signInWithPassword = vi.fn();
/* 69n: the sign-ins push follows (`controller/push/send.ts`). */
export const liveSessionIds = vi.fn(async () => []);
/* 71h: Change password (`controller/actions/account.ts`). */
export const signOutOtherSessions = vi.fn(async () => 0);
export const currentPasswordRefusal = vi.fn(async () => null);
export const currentPasswordAccepted = vi.fn(async () => {});
/* Invites and password resets by link (`controller/actions/accountLinks.ts`). */
export const accountLinkStore = vi.fn();
export const endSignIns = vi.fn(async () => {});
