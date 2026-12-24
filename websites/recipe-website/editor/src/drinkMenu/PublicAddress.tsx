"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { readSiteAddress } from "recipe-website-common/config/siteAddress";

/**
 * Where the code points: the public site's address. Settings › Export › Site
 * address when it is set; this device's own when it isn't (a mirror has no
 * such setting) or when the reader changes it here.
 */
export function PublicAddress({
  address,
  setting,
  onChange,
}: {
  address: string | undefined;
  /** The one in Settings, to go back to. */
  setting: string | undefined;
  /** Undefined goes back to the setting. */
  onChange: (address: string | undefined) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();

  const save = (event: FormEvent) => {
    event.preventDefault();
    const reading = readSiteAddress(typed);
    if (reading.problem !== undefined) {
      setProblem(reading.problem);
      return;
    }
    setProblem(undefined);
    setOpen(false);
    onChange(reading.address === setting ? undefined : reading.address);
  };

  if (address && !open) {
    return (
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
        <span>
          Guests open{" "}
          <strong
            className="font-semibold break-all text-foreground"
            data-testid="menu-address"
          >
            {new URL(address).host}
          </strong>
        </span>
        <Button
          type="button"
          variant="link"
          className="h-10 px-1"
          onClick={() => {
            setTyped(address);
            setProblem(undefined);
            setOpen(true);
          }}
        >
          Change
          <span className="sr-only"> the public site&apos;s address</span>
        </Button>
      </p>
    );
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        Your public site&apos;s address
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="https://recipes.example.com"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={problem ? true : undefined}
          aria-describedby={`${id}-hint`}
          className="bg-card"
        />
        <Button type="submit" variant="outline">
          Save
        </Button>
      </div>
      <p
        id={`${id}-hint`}
        role={problem ? "alert" : undefined}
        className={
          problem
            ? "m-0 text-sm text-destructive"
            : "m-0 text-sm text-muted-foreground"
        }
      >
        {problem ??
          "Guests open the menu there, never in this app. Kept on this device; Settings › Export sets it for every device."}
      </p>
      {address && setting && address !== setting && (
        <Button
          type="button"
          variant="link"
          className="h-10 self-start px-0"
          onClick={() => {
            setOpen(false);
            onChange(undefined);
          }}
        >
          Use {new URL(setting).host} from Settings
        </Button>
      )}
    </form>
  );
}
