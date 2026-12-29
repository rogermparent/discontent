"use client";

import { useSyncExternalStore, type ComponentProps } from "react";
import { LoginForm } from "@discontent/auth/LoginForm";

const never = () => () => {};

/**
 * The sign-in form both editors use. A list sent as a link is in the address
 * after the `#`, which only the browser sees, so it is put back here on the
 * way to where they were going.
 */
export function SignIn({
  redirectTo,
  ...rest
}: ComponentProps<typeof LoginForm>) {
  const hash = useSyncExternalStore(
    never,
    () => window.location.hash,
    () => "",
  );
  return <LoginForm {...rest} redirectTo={`${redirectTo}${hash}`} />;
}
