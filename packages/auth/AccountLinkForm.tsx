"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { FieldWrapper } from "@discontent/component-library/components/Form";
import { FormCheckbox } from "@discontent/component-library/components/Form/inputs/Checkbox";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import type { AccountLinkKind } from "./links";

export interface AccountLinkView {
  kind: AccountLinkKind;
  email: string;
  /** A reset's: how many API tokens the account has. */
  tokens: number;
}

/** What opening a link answers. A dead link is `gone`, with no word on why. */
export type OpenLinkState =
  { link: AccountLinkView } | { gone: true } | { error: string };

export interface RedeemLinkState {
  error?: string;
  /** The field the error is about. */
  field?: "next" | "repeat";
  gone?: true;
}

function watchHash(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

/**
 * The page an account link opens (`links.ts`): it reads the token after the
 * `#`, asks the editor what the link is for, and takes the new password.
 * The token is sent in a form's body, never in an address, and opening the
 * page uses nothing up: only pressing the button does.
 */
export function AccountLinkForm({
  open,
  action,
  signedInAs,
  signOut,
  signIn,
  rememberDays,
}: {
  open: (form: FormData) => Promise<OpenLinkState>;
  action: (state: RedeemLinkState, form: FormData) => Promise<RedeemLinkState>;
  /** Whoever this browser is signed in as already. */
  signedInAs?: string;
  /** The app's own Sign out, for a link that is somebody else's. */
  signOut: ReactNode;
  /** The app's link to its sign-in page. */
  signIn: ReactNode;
  rememberDays: number;
}) {
  const token = useSyncExternalStore(
    watchHash,
    () => window.location.hash.slice(1),
    () => null,
  );
  const [opened, setOpened] = useState<{
    token: string;
    state: OpenLinkState;
  }>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!token) return;
    let current = true;
    const form = new FormData();
    form.set("token", token);
    open(form)
      .catch(() => ({ error: "Couldn't reach the editor." }))
      .then((state) => {
        if (current) setOpened({ token, state });
      });
    return () => {
      current = false;
    };
  }, [token, open, tries]);

  if (token === "") return <Gone signIn={signIn} />;
  const state = opened && opened.token === token ? opened.state : undefined;
  if (!token || !state) {
    return (
      <>
        <Title>Opening your link…</Title>
        <noscript>This page needs JavaScript turned on.</noscript>
      </>
    );
  }
  if ("gone" in state) return <Gone signIn={signIn} />;
  if ("error" in state) {
    return (
      <>
        <Title>That didn&apos;t load</Title>
        <p role="alert">{state.error}</p>
        <div>
          <Button type="button" onClick={() => setTries((n) => n + 1)}>
            Try again
          </Button>
        </div>
      </>
    );
  }
  const { link } = state;
  if (signedInAs && signedInAs.toLowerCase() !== link.email.toLowerCase()) {
    return (
      <>
        <Title>This link is for {link.email}</Title>
        <p>
          This browser is signed in as{" "}
          <span className="font-mono text-sm">{signedInAs}</span>. Send the link
          on to them, or sign out here and open it again.
        </p>
        {signOut}
      </>
    );
  }
  return (
    <PasswordForm
      key={token}
      token={token}
      link={link}
      action={action}
      signIn={signIn}
      rememberDays={rememberDays}
    />
  );
}

function Title({ children }: { children: ReactNode }) {
  return (
    <h1 className="font-display text-3xl font-bold tracking-tight [overflow-wrap:anywhere]">
      {children}
    </h1>
  );
}

function Gone({ signIn }: { signIn: ReactNode }) {
  return (
    <>
      <Title>This link doesn&apos;t work</Title>
      <p>
        A link works once, for a few days at most, and only at the address it
        was made for. Ask whoever sent it for a new one.
      </p>
      <p>If you have used it already, {signIn}.</p>
    </>
  );
}

function PasswordForm({
  token,
  link,
  action,
  signIn,
  rememberDays,
}: {
  token: string;
  link: AccountLinkView;
  action: (state: RedeemLinkState, form: FormData) => Promise<RedeemLinkState>;
  signIn: ReactNode;
  rememberDays: number;
}) {
  const [state, formAction] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.field) return;
    form.current
      ?.querySelector<HTMLInputElement>(`[name="${state.field}"]`)
      ?.focus();
  }, [state]);
  if (state.gone) return <Gone signIn={signIn} />;
  const invite = link.kind === "invite";
  const described = (field: RedeemLinkState["field"], also?: string) => {
    const wrong = state.field === field;
    const ids = [wrong && "link-error", also].filter(Boolean).join(" ");
    return {
      ...(wrong ? { "aria-invalid": true } : {}),
      ...(ids ? { "aria-describedby": ids } : {}),
    };
  };
  return (
    <>
      <header className="flex flex-col gap-1.5">
        <Title>{invite ? "Make your account" : "Choose a new password"}</Title>
        <p className="text-sm text-muted-foreground">
          For{" "}
          <span className="font-mono [overflow-wrap:anywhere] text-foreground">
            {link.email}
          </span>
        </p>
      </header>
      <form ref={form} action={formAction} className="flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        {/* For a password manager: whose password this is. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={link.email}
          readOnly
          hidden
        />
        <div aria-live="polite" aria-atomic="true">
          {state.error && (
            <p
              id="link-error"
              role="alert"
              className="border-l-2 border-destructive pl-3 text-sm font-medium"
            >
              {state.error}
            </p>
          )}
        </div>
        <FieldWrapper
          label={invite ? "Password" : "New password"}
          id="link-next"
        >
          <Input
            id="link-next"
            name="next"
            type="password"
            autoComplete="new-password"
            required
            {...described("next", "link-rules")}
          />
          <p id="link-rules" className="mt-1 text-sm text-muted-foreground">
            At least 8 characters, with an uppercase letter, a lowercase letter
            and a number.
          </p>
        </FieldWrapper>
        <FieldWrapper
          label={invite ? "Password again" : "New password again"}
          id="link-repeat"
        >
          <Input
            id="link-repeat"
            name="repeat"
            type="password"
            autoComplete="new-password"
            required
            {...described("repeat")}
          />
        </FieldWrapper>
        {link.tokens > 0 && (
          <Tick
            name="dropTokens"
            label={`Stop ${link.tokens === 1 ? "the API token" : `all ${link.tokens} API tokens`} too`}
            hint="For when someone else may have got in. Scripts and agents that use one stop working until they have a new one."
          />
        )}
        <Tick
          name="remember"
          label="Remember this device"
          hint={`Stay signed in on this browser for ${rememberDays} days. Leave it off on a shared computer.`}
        />
        <div>
          <SubmitButton pendingChildren="Saving…">
            {invite ? "Make account" : "Save and sign in"}
          </SubmitButton>
        </div>
        {!invite && (
          <p className="text-sm text-muted-foreground">
            Every device signed in to this account is signed out.
          </p>
        )}
      </form>
    </>
  );
}

function Tick({
  name,
  label,
  hint,
}: {
  name: string;
  label: string;
  hint: string;
}) {
  const id = `link-${name}`;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <FormCheckbox id={id} name={name} aria-describedby={`${id}-hint`} />
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}
