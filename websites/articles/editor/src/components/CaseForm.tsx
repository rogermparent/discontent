"use client";

import { useActionState, useState } from "react";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { FormCheckbox } from "@discontent/component-library/components/Form/inputs/Checkbox";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { FieldWrapper } from "@discontent/component-library/components/Form";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { Button } from "@discontent/component-library/components/ui/button";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import type { CaseFormState } from "@/actions/cases";
import type { CaseFields, Source } from "../../controller/cases";
import type { Choice } from "../../controller/settings";
import { Said } from "./Said";
import { SubjectInput } from "./SubjectInput";

const SELECT =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-base md:text-sm";

function Area(props: { label: string; name: string; defaultValue?: string }) {
  return (
    <FieldWrapper label={props.label} id={props.name}>
      <Textarea
        id={props.name}
        name={props.name}
        defaultValue={props.defaultValue}
      />
    </FieldWrapper>
  );
}

/** The sources, a row of three fields each; an empty row is none. */
function Sources({ sources }: { sources: Source[] }) {
  const [rows, setRows] = useState(() =>
    (sources.length > 0 ? sources : [undefined]).map((source, id) => ({
      id,
      source,
    })),
  );
  return (
    <fieldset className="space-y-3">
      <legend className="font-semibold">Sources</legend>
      {rows.map(({ id, source }, at) => (
        <div
          key={id}
          role="group"
          aria-label={`Source ${at + 1}`}
          className="space-y-1 rounded-lg border border-border p-3"
        >
          <TextInput
            label="What it is"
            name="sourceTitle"
            id={`source-${id}-title`}
            defaultValue={source?.title}
          />
          <TextInput
            label="Link"
            name="sourceUrl"
            id={`source-${id}-url`}
            defaultValue={source?.url}
          />
          <TextInput
            label="Archived copy"
            name="sourceArchive"
            id={`source-${id}-archive`}
            defaultValue={source?.archive}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setRows(rows.filter((row) => row.id !== id))}
          >
            Remove source {at + 1}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          setRows([
            ...rows,
            {
              id: Math.max(-1, ...rows.map(({ id }) => id)) + 1,
              source: undefined,
            },
          ])
        }
      >
        Add a source
      </Button>
    </fieldset>
  );
}

export function CaseForm({
  save,
  stored,
  version,
  evidence,
  statuses,
  subjects,
  articles,
}: {
  save: (state: CaseFormState, form: FormData) => Promise<CaseFormState>;
  stored?: CaseFields;
  version?: string;
  evidence: Choice[];
  statuses: Choice[];
  subjects: string[];
  articles: { slug: string; name: string }[];
}) {
  const [state, action] = useActionState(save, {});
  const [attempt, setAttempt] = useState({ state, count: 0 });
  if (attempt.state !== state) setAttempt({ state, count: attempt.count + 1 });
  /* After a save that was refused: what was typed, in fresh fields. */
  const shown: Partial<CaseFields> = state.typed ?? stored ?? {};
  const gone =
    shown.article && !articles.some(({ slug }) => slug === shown.article);
  return (
    <form action={action} className="max-w-2xl">
      <input
        type="hidden"
        name={BASE_VERSION_FIELD}
        value={state.version ?? version ?? ""}
      />
      <div key={attempt.count} className="space-y-4">
        <TextInput label="Title" name="title" defaultValue={shown.title} />
        <SubjectInput subject={shown.subject} subjects={subjects} />
        <fieldset>
          <legend className="font-semibold">Evidence there is</legend>
          <div className="mt-1 flex flex-wrap gap-x-6 gap-y-2">
            {evidence.map(({ id, label }) => (
              <div key={id} className="flex min-h-8 items-center gap-2">
                <FormCheckbox
                  id={`evidence-${id}`}
                  name="evidence"
                  value={id}
                  defaultChecked={shown.evidence?.includes(id)}
                />
                <label htmlFor={`evidence-${id}`}>{label}</label>
              </div>
            ))}
          </div>
        </fieldset>
        <FieldWrapper label="Status" id="status">
          <select
            id="status"
            name="status"
            defaultValue={shown.status ?? ""}
            className={SELECT}
          >
            <option value="">Not given</option>
            {statuses.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </FieldWrapper>
        <Area
          label="What would back it up"
          name="corroborate"
          defaultValue={shown.corroborate}
        />
        <Area
          label="Where someone already looked"
          name="looked"
          defaultValue={shown.looked}
        />
        <Sources sources={shown.sources ?? []} />
        <Area label="Notes" name="notes" defaultValue={shown.notes} />
        <FieldWrapper label="Article that uses it" id="article">
          <select
            id="article"
            name="article"
            defaultValue={shown.article ?? ""}
            className={SELECT}
          >
            <option value="">None</option>
            {gone && (
              <option value={shown.article}>
                {shown.article} (no such article)
              </option>
            )}
            {articles.map(({ slug, name }) => (
              <option key={slug} value={slug}>
                {name}
              </option>
            ))}
          </select>
        </FieldWrapper>
      </div>
      <div className="mt-4 space-y-3">
        <Said message={state.message} />
        <SubmitButton pendingChildren="Saving…">Save</SubmitButton>
      </div>
    </form>
  );
}
