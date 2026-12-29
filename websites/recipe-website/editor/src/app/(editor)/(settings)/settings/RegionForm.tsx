"use client";

import { useActionState } from "react";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import {
  REGIONS,
  regionOf,
  type RegionKey,
} from "recipe-website-common/util/produceSeasons";
import { updateSettings } from "./actions";
import { SettingsCard } from "../SettingsCard";

const OPTIONS = (Object.keys(REGIONS) as RegionKey[]).map((key) => ({
  value: key,
  label: regionOf(key).name,
}));

/**
 * Where the owner shops: whose seasons `/in-season` shows, here, on mirrors
 * and on the public site. The page's "Change region" lands on `#region`.
 */
export function RegionForm({
  region,
  readOnly = false,
}: {
  region: RegionKey;
  readOnly?: boolean;
}) {
  const [state, formAction] = useActionState(updateSettings, null);
  return (
    <form
      action={formAction}
      className="mt-6 scroll-mt-24"
      id="region"
      data-testid="region"
    >
      <fieldset disabled={readOnly} className="min-w-0">
        <SettingsCard
          title="Region"
          description="Whose seasons In season goes by. The public site follows at its next Build."
        >
          <SelectInput
            label="Region"
            name="region"
            id="region-select"
            defaultValue={region}
            options={OPTIONS}
          />
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton>Save region</SubmitButton>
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
