"use client";

import { useActionState, useId, useState } from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { updateSettings } from "../settings/actions";
import { SettingsCard } from "../SettingsCard";

/**
 * The published site's own address, baked into the next Build
 * (`common/config/siteAddress.ts`). The field is controlled, so an address
 * that is refused stays there to be fixed.
 */
export function SiteAddressForm({ address = "" }: { address?: string }) {
  const [state, formAction] = useActionState(updateSettings, null);
  const [typed, setTyped] = useState(address);
  const id = useId();
  const hintId = useId();
  const statusId = useId();
  const refused = state?.success === false;
  return (
    <form action={formAction} className="p-2" data-testid="site-address">
      <SettingsCard
        title="Site address"
        description="Where visitors open the published site. A shared link shows a photo only when this is set."
      >
        <div>
          <TextInput
            id={id}
            name="siteAddress"
            label="Address"
            placeholder="https://recipes.example.com"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            describedBy={refused ? `${hintId} ${statusId}` : hintId}
            invalid={refused}
          />
          <p id={hintId} className="mt-1 text-sm text-muted-foreground">
            The next Build uses it. If the site moves, change it here, then
            Build and Deploy again.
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
