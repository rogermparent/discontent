"use client";

import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Copy } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { FieldWrapper } from "@discontent/component-library/components/Form";
import { Input } from "@discontent/component-library/components/ui/input";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { When } from "@/curator/time";
import {
  makeLinkAction,
  type MakeLinkState,
} from "recipe-editor/controller/actions/accountLinks";

/** An address that means "this computer" wherever it is opened. */
export function onlyThisComputer(hostname: string): boolean {
  return (
    /^(?:.+\.)?localhost$/i.test(hostname) ||
    /^127\./.test(hostname) ||
    hostname === "[::1]"
  );
}

const never = () => () => {};

/** The address this page is open at, which the link is made with. */
function useAddress(): URL | undefined {
  const origin = useSyncExternalStore(
    never,
    () => window.location.origin,
    () => "",
  );
  return origin ? new URL(origin) : undefined;
}

/**
 * The link, once, as a new API token is shown (48d): until "Done" or the page
 * is left. It carries the address this page is open at, since the editor has
 * no one address of its own, and says what that means for whoever gets it.
 */
function NewLink({
  made: { path, link },
  onDone,
}: {
  made: Required<Pick<MakeLinkState, "path" | "link">>;
  onDone: () => void;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const address = useAddress();
  const url = address ? `${address.origin}${path}` : "";
  useEffect(() => field.current?.focus(), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      /* Plain http has no clipboard: the old way, from the field. */
      field.current?.select();
      setCopied(document.execCommand("copy"));
    }
  }

  return (
    <div
      className="flex flex-col gap-2 rounded-md border border-success/50 bg-success/10 p-3"
      data-testid="new-link"
    >
      <p className="text-sm font-semibold">
        {link.kind === "invite" ? "Invite" : "Reset link"} for{" "}
        <span className="[overflow-wrap:anywhere]">{link.email}</span>. Copy it
        now: this is the only time it is shown.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="sr-only">
          Link to send
        </label>
        <input
          ref={field}
          id={id}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 font-mono text-sm"
          spellCheck={false}
          autoComplete="off"
        />
        <Button type="button" size="sm" variant="secondary" onClick={copy}>
          <Copy aria-hidden="true" />
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          Done
        </Button>
      </div>
      {address &&
        (onlyThisComputer(address.hostname) ? (
          <p
            role="alert"
            className="border-l-2 border-destructive pl-3 text-sm font-medium"
          >
            This link only opens on this computer. For anyone else, open the
            editor at the address your phone uses and make it there.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            It opens at{" "}
            <span className="font-mono [overflow-wrap:anywhere] text-foreground">
              {address.host}
            </span>
            , so their device has to be able to reach that address, as when
            it&apos;s on your home network. Anyone who has the link can use it,
            so send it only to them.
          </p>
        ))}
      <p className="text-sm text-muted-foreground">
        Works once, until <When epoch={link.expiresAt} />.
      </p>
    </div>
  );
}

function useMakeLink() {
  const [state, action] = useActionState<MakeLinkState, FormData>(
    makeLinkAction,
    {},
  );
  const [dismissed, setDismissed] = useState<string>();
  const { path, link } = state;
  const made =
    path && link && link.id !== dismissed ? { path, link } : undefined;
  return { state, action, made, dismiss: () => setDismissed(link?.id) };
}

/** Your own password again, and why. */
function YourPassword({ id, wrong }: { id: string; wrong: boolean }) {
  return (
    <FieldWrapper label="Your password" id={id}>
      <Input
        id={id}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        aria-invalid={wrong || undefined}
        aria-describedby={wrong ? `${id}-error` : undefined}
      />
    </FieldWrapper>
  );
}

function Problem({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p
      id={id}
      role="alert"
      className="border-l-2 border-destructive pl-3 text-sm font-medium"
    >
      {children}
    </p>
  );
}

export function InviteForm() {
  const { state, action, made, dismiss } = useMakeLink();
  const id = useId();
  if (made) return <NewLink made={made} onDone={dismiss} />;
  const wrongEmail = state.field === "email";
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="kind" value="invite" />
      <Problem id={`${id}-password-error`}>{state.error}</Problem>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldWrapper label="Their email" id={`${id}-email`}>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            autoComplete="off"
            required
            defaultValue={state.email}
            aria-invalid={wrongEmail || undefined}
            aria-describedby={wrongEmail ? `${id}-password-error` : undefined}
          />
        </FieldWrapper>
        <YourPassword
          id={`${id}-password`}
          wrong={state.field === "password"}
        />
      </div>
      <div>
        <SubmitButton pendingChildren="Making…">Make invite link</SubmitButton>
      </div>
    </form>
  );
}

/** One account's row, and its reset link's form when asked for. */
export function ResetForm({ email, you }: { email: string; you: boolean }) {
  const { state, action, made, dismiss } = useMakeLink();
  const [asking, setAsking] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 font-mono text-sm [overflow-wrap:anywhere]">
          {email}
          {you && (
            <span className="ml-2 inline-flex items-center rounded-full bg-accent px-1.5 font-sans text-xs font-medium text-accent-foreground">
              you
            </span>
          )}
        </p>
        {!asking && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Make a reset link for ${email}`}
            onClick={() => setAsking(true)}
          >
            Reset link
          </Button>
        )}
      </div>
      {asking &&
        (made ? (
          <NewLink
            made={made}
            onDone={() => {
              dismiss();
              setAsking(false);
            }}
          />
        ) : (
          <form action={action} className="flex flex-col gap-3">
            <input type="hidden" name="kind" value="reset" />
            <input type="hidden" name="email" value={email} />
            <Problem id={`${id}-password-error`}>{state.error}</Problem>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1">
                <YourPassword
                  id={`${id}-password`}
                  wrong={state.field === "password"}
                />
              </div>
              <SubmitButton pendingChildren="Making…">
                Make reset link
              </SubmitButton>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAsking(false)}
              >
                Never mind
              </Button>
            </div>
          </form>
        ))}
    </div>
  );
}
