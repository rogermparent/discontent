"use client";

import Link from "next/link";
import { useActionState, useId } from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { FormCheckbox } from "@discontent/component-library/components/Form/inputs/Checkbox";
import { updateSettings } from "../settings/actions";
import { SettingsCard } from "../SettingsCard";

/**
 * "Put the year pages on the public site", off by default. On, the next
 * Build has `/year/<year>` for every year with something in it, linked from
 * Holidays (`SITE_YEAR_PAGES`, see `controller/exportEnv.ts`). Off, the pages
 * are only here, for whoever is signed in. Saved through the shared
 * `updateSettings`, as the inventory's switch above it is.
 */
export function ShareYearForm({ enabled }: { enabled: boolean }) {
  const [state, formAction] = useActionState(updateSettings, null);
  const id = useId();
  const hintId = useId();
  return (
    <form action={formAction} className="p-2" data-testid="share-year">
      <SettingsCard
        title="Your year in the kitchen"
        description={
          <>
            <Link href="/year" className="underline underline-offset-4">
              The year page
            </Link>{" "}
            looks back at the recipes you added and the plans you made. Only you
            see it, signed in here.
          </>
        }
      >
        <input type="hidden" name="shareYearOnExport.present" value="1" />
        <div className="flex items-start gap-3">
          <FormCheckbox
            id={id}
            name="shareYearOnExport"
            aria-describedby={hintId}
            className="mt-1"
            defaultChecked={enabled}
          />
          <span className="flex flex-col gap-1">
            <label htmlFor={id} className="font-medium">
              Put the year pages on the public site
            </label>
            <span id={hintId} className="text-sm text-muted-foreground">
              Off by default. When on, the next build has a page for each year,
              linked from Holidays: anyone can see how many recipes you added
              each month, where they came from and the plans you made.
            </span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>Save</SubmitButton>
          {state && (
            <span
              role="status"
              className={`text-sm ${state.success ? "text-primary" : "text-destructive"}`}
            >
              {state.message}
            </span>
          )}
        </div>
      </SettingsCard>
    </form>
  );
}
