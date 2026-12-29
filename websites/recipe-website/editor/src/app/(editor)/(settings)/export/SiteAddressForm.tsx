"use client";

import { useActionState, useId, useState } from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { updateSettings } from "../settings/actions";
import { SettingsCard } from "../SettingsCard";

interface AddressFormProps {
  /** What is saved. */
  address?: string;
  /** The setting's name, and the form's `data-testid`. */
  field: "siteAddress" | "editorAddress";
  testId: string;
  title: string;
  description: string;
  placeholder: string;
  hint: string;
}

/**
 * One address and its Save. The field is controlled, so an address that is
 * refused stays there to be fixed.
 */
function AddressForm({
  address = "",
  field,
  testId,
  title,
  description,
  placeholder,
  hint,
}: AddressFormProps) {
  const [state, formAction] = useActionState(updateSettings, null);
  const [typed, setTyped] = useState(address);
  const id = useId();
  const hintId = useId();
  const statusId = useId();
  const refused = state?.success === false;
  return (
    <form action={formAction} className="p-2" data-testid={testId}>
      <SettingsCard title={title} description={description}>
        <div>
          <TextInput
            id={id}
            name={field}
            label="Address"
            placeholder={placeholder}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            describedBy={refused ? `${hintId} ${statusId}` : hintId}
            invalid={refused}
          />
          <p id={hintId} className="mt-1 text-sm text-muted-foreground">
            {hint}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>Save</SubmitButton>
          {state && (
            <span
              id={statusId}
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

/**
 * The published site's own address, baked into the next Build
 * (`common/config/siteAddress.ts`).
 */
export function SiteAddressForm({ address }: { address?: string }) {
  return (
    <AddressForm
      address={address}
      field="siteAddress"
      testId="site-address"
      title="Site address"
      description="Where visitors open the published site. A shared link shows a photo only when this is set."
      placeholder="https://recipes.example.com"
      hint="The next Build uses it. If the site moves, change it here, then Build and Deploy again."
    />
  );
}

/** Where the owner's other devices open this editor, for Share's link to it. */
export function EditorAddressForm({ address }: { address?: string }) {
  return (
    <AddressForm
      address={address}
      field="editorAddress"
      testId="editor-address"
      title="This editor’s address"
      description="Where your own devices open this editor. Share uses it for a link to the editor, and never as the public site."
      placeholder="https://kitchen.local"
      hint="Left empty, Share uses the address the editor is open at."
    />
  );
}
