import {
  startTransition,
  useActionState,
  type ComponentProps,
  type FormEvent,
} from "react";
import type { ResumeFormState } from "@/controller/formState";

type SaveResume = (
  state: ResumeFormState,
  formData: FormData,
) => Promise<ResumeFormState>;

/**
 * A resume form's state and the props its `<form>` takes.
 *
 * React resets a `<form action>` once its action answers, a refusal included,
 * which emptied every field the save had just been refused for. Submitting
 * from `onSubmit` in a transition runs the same action without the reset, so
 * the form stays as it was typed (`useFormStatus` still says pending). The
 * `action` stays for a submit that comes before the page is hydrated.
 */
export function useResumeForm(save: SaveResume): {
  state: ResumeFormState;
  formProps: Pick<ComponentProps<"form">, "action" | "onSubmit">;
} {
  const [state, dispatch] = useActionState(save, { message: "", errors: {} });
  return {
    state,
    formProps: {
      action: dispatch,
      onSubmit: (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => dispatch(formData));
      },
    },
  };
}
