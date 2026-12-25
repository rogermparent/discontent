// An error is tied to its field: the control that takes focus is marked
// `aria-invalid` (its red edge hangs off that too) and described by the
// message, in every shared input; and one with no error is neither.

import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { ChipsInput } from "@discontent/component-library/components/Form/ChipsInput";
import { Errors } from "@discontent/component-library/components/Form";
import { CheckboxInput } from "@discontent/component-library/components/Form/inputs/Checkbox";
import { DateInput } from "@discontent/component-library/components/Form/inputs/Date";
import { DateTimeInput } from "@discontent/component-library/components/Form/inputs/DateTime";
import { DurationInput } from "@discontent/component-library/components/Form/inputs/Duration";
import { FileInput } from "@discontent/component-library/components/Form/inputs/File";
import { LexicalMarkdownInput } from "@discontent/component-library/components/Form/inputs/LexicalMarkdown";
import { MarkdownInput } from "@discontent/component-library/components/Form/inputs/Markdown";
import { InlineMarkdownInput } from "@discontent/component-library/components/Form/inputs/Markdown/Inline";
import { PasswordInput } from "@discontent/component-library/components/Form/inputs/Password";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { TextAreaInput } from "@discontent/component-library/components/Form/inputs/TextArea";
import { VideoInput } from "@discontent/component-library/components/Form/inputs/Video";

type Field = { name: string; label: string; errors?: string[] };

const chips = { state: { value: [] }, pushValue() {}, removeValue() {} };

const INPUTS: Record<string, (field: Field) => ReactNode> = {
  Text: (field) => <TextInput {...field} />,
  TextArea: (field) => <TextAreaInput {...field} />,
  Date: (field) => <DateInput {...field} />,
  DateTime: (field) => <DateTimeInput {...field} />,
  Password: (field) => <PasswordInput {...field} />,
  File: (field) => <FileInput {...field} />,
  Checkbox: (field) => <CheckboxInput {...field} />,
  Select: (field) => (
    <SelectInput {...field} options={[{ value: "a", label: "A" }]} />
  ),
  Markdown: (field) => <MarkdownInput {...field} />,
  InlineMarkdown: (field) => <InlineMarkdownInput {...field} />,
  LexicalMarkdown: (field) => <LexicalMarkdownInput {...field} />,
  Chips: ({ name, label, errors }) => (
    <>
      <label htmlFor={name}>{label}</label>
      <Errors id={name} errors={errors} />
      <ChipsInput field={chips} name={name} id={name} errors={errors} />
    </>
  ),
};

/** The control itself: `getByLabelText` may also find a labelled wrapper. */
const control = (name: string, label: string) =>
  name === "Chips"
    ? screen.getByLabelText("Add a tag")
    : screen.getByLabelText(label);

describe("a field with an error", () => {
  for (const [kind, input] of Object.entries(INPUTS)) {
    it(`${kind}: is marked wrong and described by its message`, () => {
      const field = { name: "thing", label: "Thing" };
      const { rerender } = render(input(field));
      expect(control(kind, "Thing").getAttribute("aria-invalid")).not.toBe(
        "true",
      );
      expect(
        control(kind, "Thing").getAttribute("aria-describedby"),
      ).toBeNull();

      rerender(input({ ...field, errors: ["Thing is required"] }));
      const box = control(kind, "Thing");
      expect(box.getAttribute("aria-invalid")).toBe("true");
      const described = box.getAttribute("aria-describedby");
      expect(document.getElementById(described!)?.textContent).toBe(
        "Thing is required",
      );
    });
  }

  it("Duration: marks both boxes", () => {
    render(<DurationInput name="prep" label="Prep" errors={["Too long"]} />);
    for (const title of ["Prep Hours", "Prep Minutes"]) {
      const box = screen.getByTitle(title);
      expect(box.getAttribute("aria-invalid")).toBe("true");
      expect(box.getAttribute("aria-describedby")).toBe("prep-errors");
    }
  });

  it("Video: marks the URL box", () => {
    render(
      <VideoInput
        name="video"
        label="Video"
        initial={{ mode: "url", url: "nope" }}
        errors={["Invalid video"]}
      />,
    );
    const box = screen.getByLabelText("Video URL");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    const described = box.getAttribute("aria-describedby");
    expect(document.getElementById(described!)?.textContent).toBe(
      "Invalid video",
    );
  });

  it("reads the message before the field's own hint", () => {
    render(
      <TextInput
        name="slug"
        label="Slug"
        describedBy="slug-hint"
        errors={["Taken"]}
      />,
    );
    expect(screen.getByLabelText("Slug").getAttribute("aria-describedby")).toBe(
      "slug-errors slug-hint",
    );
  });

  it("takes an empty list as no error", () => {
    const { container } = render(
      <TextInput name="name" label="Name" errors={[]} />,
    );
    expect(screen.getByLabelText("Name").hasAttribute("aria-invalid")).toBe(
      false,
    );
    expect(container.querySelector("[aria-live]")).toBeNull();
  });
});
