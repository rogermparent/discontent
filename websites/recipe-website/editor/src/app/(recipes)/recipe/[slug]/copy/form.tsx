"use client";

import UpdateRecipeFields from "recipe-website-common/components/Form/Update";
import { RecipeFormShell } from "recipe-website-common/components/Form/RecipeFormShell";
import {
  recipeToFormValues,
  useRecipeForm,
  type RecipeFormValues,
} from "recipe-website-common/components/Form/formContext";
import {
  pictureCarry,
  pictureTouched,
  readPictureInputs,
  type PictureInputs,
} from "recipe-website-common/components/Form/pictureCarry";
import {
  keptPictures,
  sameRecipeForm,
  valuesAsRecipe,
  type RecipeDraft,
} from "recipe-website-common/components/Form/recipeDraft";
import {
  DraftBar,
  DraftKept,
} from "recipe-website-common/components/Form/DraftBar";
import { savesDraft } from "recipe-website-common/state/draftKeeper";
import { useDraft, useDraftKeeper } from "recipe-website-common/state/useDraft";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { Recipe } from "recipe-website-common/controller/types";
import { RecipeFormState } from "recipe-website-common/controller/formState";
import { createRecipe } from "recipe-editor/controller/actions";
import type { TagPickerData } from "recipe-website-common/components/Form/Tags/tagPicker";

/** Inside the shell: hands the page the form's values (70d). */
function ValuesProbe({
  readRef,
}: {
  readRef: RefObject<(() => RecipeFormValues) | undefined>;
}) {
  const form = useRecipeForm();
  useEffect(() => {
    readRef.current = () => form.state.values;
  }, [form, readRef]);
  return null;
}

export default function CopyRecipeForm({
  recipe,
  slug,
  tagPicker,
}: {
  recipe: Recipe;
  /** The recipe copied: its drafts are kept by it (70d). */
  slug: string;
  tagPicker?: TagPickerData;
}) {
  const initialState = { message: "", errors: {} } as RecipeFormState;
  const keeper = useDraftKeeper<RecipeDraft>();
  const [state, dispatch] = useActionState(
    savesDraft(createRecipe, keeper.finish),
    initialState,
  );
  const { name: _name, date: _date, ...cleanedRecipe } = recipe;
  const readValues = useRef<(() => RecipeFormValues) | undefined>(undefined);
  const [filled, setFilled] = useState<{
    count: number;
    recipe?: RecipeDraft["recipe"];
    slug?: string;
    pictures?: PictureInputs;
  }>({ count: 0 });
  const shown = filled.recipe ?? cleanedRecipe;
  const drafts = useDraft(keeper, {
    item: `recipe-copy/${slug}`,
    auto: true,
    read() {
      const values = readValues.current?.();
      const element = document.getElementById("recipe-form");
      if (!values || !element) return undefined;
      const read = readPictureInputs(element);
      const inputs = pictureCarry(read, pictureTouched(read, recipe));
      const { pictures, files } = keptPictures(inputs);
      return {
        held: {
          recipe: valuesAsRecipe(shown, values),
          slug: values.slug,
          ...(pictures ? { pictures } : {}),
        },
        title: values.name,
        over: null,
        files,
        pristine: sameRecipeForm(
          recipeToFormValues(cleanedRecipe),
          values,
          inputs,
        ),
      };
    },
    restore: (found) =>
      setFilled(({ count }) => ({ count: count + 1, ...found?.held })),
  });
  return (
    <>
      <DraftBar keeper={keeper} view={drafts} noun="copy" />
      <DraftKept view={drafts}>
        <RecipeFormShell
          key={filled.count}
          action={dispatch}
          recipe={shown}
          slug={filled.slug}
          tagPicker={tagPicker}
          className="w-full h-full flex flex-col grow"
        >
          <ValuesProbe readRef={readValues} />
          <UpdateRecipeFields
            recipe={shown}
            state={state}
            pictures={filled.pictures}
          />
          <div id="missing-fields-error" aria-live="polite" aria-atomic="true">
            {state.message && (
              <p className="mt-2 text-sm text-destructive">{state.message}</p>
            )}
          </div>
          <div className="my-1">
            <SubmitButton>Submit</SubmitButton>
          </div>
        </RecipeFormShell>
      </DraftKept>
    </>
  );
}
