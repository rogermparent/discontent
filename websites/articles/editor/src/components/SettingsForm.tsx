"use client";

import { useActionState } from "react";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { Input } from "@discontent/component-library/components/ui/input";
import { saveSettings, type Told } from "@/actions/site";
import type { Choice, Settings } from "../../controller/settings";
import { Said } from "./Said";

/** Labels to change, and room for two more. */
function Choices({
  legend,
  name,
  choices,
}: {
  legend: string;
  name: string;
  choices: Choice[];
}) {
  const rows = [...choices, { id: "", label: "" }, { id: "", label: "" }];
  return (
    <fieldset>
      <legend className="font-semibold">{legend}</legend>
      <div className="mt-1 space-y-2">
        {rows.map(({ id, label }, at) => (
          <div key={id || at}>
            <input type="hidden" name={`${name}Id`} value={id} />
            <Input
              name={`${name}Label`}
              aria-label={id ? `${legend} ${at + 1}` : `${legend}, a new one`}
              placeholder={id ? undefined : "Add one"}
              defaultValue={label}
            />
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function SettingsForm({ settings }: { settings: Settings }) {
  const [told, action] = useActionState<Told, FormData>(saveSettings, {});
  return (
    <form
      action={action}
      /* A refused save keeps what was typed: React empties a form's fields
         after its action, back to what they started with. */
      onReset={(event) => event.preventDefault()}
      className="mt-4 space-y-6"
    >
      <TextInput
        label="Name of the site"
        name="title"
        defaultValue={settings.title}
      />
      <TextInput
        label="What it is, under its name on the front page"
        name="description"
        defaultValue={settings.description}
      />
      <TextInput
        label="Address, once it has one"
        name="address"
        placeholder="https://example.org"
        defaultValue={settings.address}
      />
      <div
        key={JSON.stringify([settings.evidence, settings.statuses])}
        className="space-y-6"
      >
        <Choices
          legend="Kinds of evidence"
          name="evidence"
          choices={settings.evidence}
        />
        <Choices
          legend="Statuses"
          name="statuses"
          choices={settings.statuses}
        />
        <p className="text-sm text-muted-foreground">
          Only the cases use these. A new name changes it on every case; an
          empty one takes it away.
        </p>
      </div>
      <Said message={told.message} ok={told.ok} />
      <SubmitButton pendingChildren="Saving…">Save</SubmitButton>
    </form>
  );
}
