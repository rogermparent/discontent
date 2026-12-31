"use client";

import { useActionState } from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { buildAction } from "@/actions/site";
import { Said } from "./Said";

export function BuildForm() {
  const [told, action] = useActionState<
    Awaited<ReturnType<typeof buildAction>>
  >(() => buildAction(), {});
  return (
    <form action={action} className="mt-4 space-y-4">
      <SubmitButton pendingChildren="Building… this takes a minute">
        Build the site
      </SubmitButton>
      <Said message={told.message} ok={told.ok} />
      {told.log && (
        <details open={!told.ok}>
          <summary className="cursor-pointer underline">
            What the build said
          </summary>
          <pre
            tabIndex={0}
            className="mt-2 max-h-96 overflow-auto bg-muted p-3 text-sm"
          >
            {told.log}
          </pre>
        </details>
      )}
    </form>
  );
}
