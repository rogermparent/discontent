import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";

/** A subject, typed or picked from those in use. */
export function SubjectInput({
  subject,
  subjects,
  hint,
}: {
  subject?: string;
  subjects: string[];
  hint?: string;
}) {
  return (
    <div>
      <TextInput
        label="Subject"
        name="subject"
        defaultValue={subject}
        list="subjects"
        describedBy={hint && "subject-hint"}
      />
      {hint && (
        <p id="subject-hint" className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      <datalist id="subjects">
        {subjects.map((one) => (
          <option key={one} value={one} />
        ))}
      </datalist>
    </div>
  );
}
