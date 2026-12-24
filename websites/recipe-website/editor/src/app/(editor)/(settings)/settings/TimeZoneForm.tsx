"use client";

import { useActionState, useId } from "react";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { updateSettings } from "./actions";
import { SettingsCard } from "../SettingsCard";

/**
 * The owner's time zone: whose calendar the year pages count on. Blank is
 * this machine's own, and either way mirrors are sent it
 * (`controller/instance/siteSettings.ts`), so a recipe added on New Year's
 * Eve is in the same year on every editor. A form of its own, so a mistyped
 * zone never costs a half-typed footer note.
 */
export function TimeZoneForm({
  timeZone,
  machine,
  zones,
  readOnly = false,
}: {
  timeZone?: string;
  /** This machine's own zone. */
  machine: string;
  /** Every zone this server knows, for the field's suggestions. */
  zones: string[];
  readOnly?: boolean;
}) {
  const [state, formAction] = useActionState(updateSettings, null);
  const listId = useId();
  return (
    <form action={formAction} className="mt-6" data-testid="time-zone">
      <fieldset disabled={readOnly} className="min-w-0">
        <SettingsCard
          title="Time zone"
          description={`The year pages count days here, on every editor. Left blank, it is this computer's: ${machine}.`}
        >
          <TextInput
            label="Time zone"
            name="timeZone"
            defaultValue={timeZone ?? ""}
            placeholder={machine}
            list={listId}
          />
          <datalist id={listId}>
            {zones.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton>Save time zone</SubmitButton>
              {state && (
                <span
                  role="status"
                  className={`text-sm ${state.success ? "text-primary" : "text-destructive"}`}
                >
                  {state.message}
                </span>
              )}
            </div>
          )}
        </SettingsCard>
      </fieldset>
    </form>
  );
}
