"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { FieldWrapper } from "@discontent/component-library/components/Form";
import { Input } from "@discontent/component-library/components/ui/input";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import {
  changePasswordAction,
  type ChangePasswordState,
} from "recipe-editor/controller/actions/account";

/**
 * Change password's form (71h): the current one, then the new one twice. A
 * server action, as `/login`'s is, so it works before hydration too. Nothing
 * typed comes back with an error: the fields start empty again, and the one
 * the error is about has focus.
 */
export function ChangePasswordForm({ email }: { email: string }) {
  const [state, action] = useActionState<ChangePasswordState, FormData>(
    changePasswordAction,
    {},
  );
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.error) return;
    form.current
      ?.querySelector<HTMLInputElement>(`[name="${state.field ?? "current"}"]`)
      ?.focus();
  }, [state]);
  const wrong = (field: ChangePasswordState["field"]) =>
    state.field === field
      ? { "aria-invalid": true, "aria-describedby": "password-error" }
      : {};
  return (
    <form ref={form} action={action} className="flex flex-col gap-4">
      {/* For a password manager: whose password this is. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        hidden
      />
      <div aria-live="polite" aria-atomic="true">
        {state.error && (
          <p
            id="password-error"
            role="alert"
            className="border-l-2 border-destructive pl-3 text-sm font-medium"
          >
            {state.error}
          </p>
        )}
      </div>
      <FieldWrapper label="Current password" id="password-current">
        <Input
          id="password-current"
          name="current"
          type="password"
          autoComplete="current-password"
          required
          {...wrong("current")}
        />
      </FieldWrapper>
      <FieldWrapper label="New password" id="password-next">
        <Input
          id="password-next"
          name="next"
          type="password"
          autoComplete="new-password"
          required
          {...(state.field === "next"
            ? {
                "aria-invalid": true,
                "aria-describedby": "password-error password-rules",
              }
            : { "aria-describedby": "password-rules" })}
        />
        <p id="password-rules" className="mt-1 text-sm text-muted-foreground">
          At least 8 characters, with an uppercase letter, a lowercase letter
          and a number.
        </p>
      </FieldWrapper>
      <FieldWrapper label="New password again" id="password-repeat">
        <Input
          id="password-repeat"
          name="repeat"
          type="password"
          autoComplete="new-password"
          required
          {...wrong("repeat")}
        />
      </FieldWrapper>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pendingChildren="Changing…">Change password</SubmitButton>
        <Button asChild variant="outline">
          <Link href="/settings/account">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
