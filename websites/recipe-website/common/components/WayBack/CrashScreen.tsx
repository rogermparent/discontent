"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import {
  MODE_STORAGE_KEY,
  THEME_VARS_STORAGE_KEY,
} from "@discontent/component-library/theming";
import { Button } from "@discontent/component-library/components/ui/button";
import { fontVariables } from "../AppLayout/fonts";
import { WayBack } from ".";
import { ErrorNumber, type CrashProps } from "./ErrorScreen";

/** How the app looked, or would have. */
export interface Look {
  mode: "light" | "dark";
  /** The owner's colours, as the page had them (`data-theme-default`). */
  css: string;
}

/**
 * Read from the page as it was, while it is still there: this screen is drawn
 * before the crashed one is taken down. When the app never drew at all, from
 * what this device has saved, else dark, both apps' default.
 */
export function readLook(): Look {
  const look: Look = { mode: "dark", css: "" };
  try {
    look.css =
      document.querySelector("style[data-theme-default]")?.textContent ?? "";
    const { classList } = document.documentElement;
    const saved = localStorage.getItem(MODE_STORAGE_KEY);
    if (classList.contains("dark")) look.mode = "dark";
    else if (classList.contains("light")) look.mode = "light";
    else if (saved === "light") look.mode = "light";
    else if (saved === "system") {
      look.mode = window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
  } catch {
    /* No storage, or no page: the default. */
  }
  return look;
}

/** This device's own colours, as the pre-paint script sets them. */
function wearSavedColours(mode: Look["mode"]): void {
  try {
    const maps = JSON.parse(
      localStorage.getItem(THEME_VARS_STORAGE_KEY) ?? "null",
    ) as Partial<Record<Look["mode"], Record<string, string>>> | null;
    for (const [name, value] of Object.entries(maps?.[mode] ?? {})) {
      document.documentElement.style.setProperty(name, value);
    }
  } catch {
    /* The owner's colours, or the default ones, do. */
  }
}

/**
 * The whole app crashed (`global-error.tsx` in both apps): this is the
 * document, with none of the app around it, so it brings its own colours and
 * fonts and uses nothing of the app's but plain links. Each app's file
 * imports its own `globals.css`.
 */
export function CrashScreen({ error }: CrashProps) {
  const [look] = useState(readLook);
  useLayoutEffect(() => wearSavedColours(look.mode), [look]);
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html
      lang="en"
      className={`${fontVariables} ${look.mode}`}
      style={{ colorScheme: look.mode }}
      suppressHydrationWarning
    >
      <body className="flex flex-col items-center bg-background">
        <title>Something went wrong</title>
        {look.css && (
          <style
            data-theme-default
            dangerouslySetInnerHTML={{ __html: look.css }}
          />
        )}
        <WayBack
          alone
          title="Something went wrong"
          testId="crash-screen"
          action={
            <Button
              className="h-11 sm:self-start"
              onClick={() => window.location.reload()}
            >
              Try again
            </Button>
          }
        >
          <p role="alert">
            The app didn’t load. Try again, or start from another page.
          </p>
          <ErrorNumber error={error} />
        </WayBack>
      </body>
    </html>
  );
}
