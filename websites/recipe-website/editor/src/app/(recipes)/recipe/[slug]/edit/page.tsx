import { readTagPicker } from "recipe-website-common/controller/data/readTermPage";
import { getRecipeBySlug } from "recipe-website-common/controller/data/read";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import EditForm from "./form";
import { recipeMovedOrNotFound } from "../../../formerSlugRedirect";
import { getTransformedRecipeImageProps } from "recipe-website-common/components/RecipeImage";
import { auth, redirectToLogin } from "@/auth";
import { PageMain } from "recipe-website-common/components/PageLayout";
import { fillSourceUrl } from "recipe-editor/controller/curation/fillGaps";
import {
  llmConfig,
  llmUnconfiguredMessage,
} from "recipe-editor/controller/llm/client";
import { readerLabel } from "recipe-editor/controller/llm/readerLabel";
import { usesModelAsked } from "recipe-editor/controller/llm/suggestUses";
import {
  editModelFor,
  editModels as editModelsOf,
  usesModelFor,
} from "recipe-editor/controller/llm/askEdit";
import {
  modelsForTask,
  publicAiModels,
} from "recipe-editor/controller/llm/aiModels";
import { readTaskModelSetting } from "recipe-editor/controller/llm/importModelSetting";
import { readGramsBank } from "recipe-editor/controller/curation/conversions";
import { gramsBankOrSeed } from "recipe-website-common/controller/data/readGramsBank";
import { readCooked } from "recipe-editor/controller/curation/cooked";
import {
  curationContextFor,
  readContext,
} from "recipe-editor/controller/apiContext";
import { isChangeId } from "recipe-editor/controller/curation/committedBefore";
import { hasRecipeHistory } from "recipe-editor/controller/recipeHistory";

export const dynamic = "force-dynamic";

/** An edit kept on the device (`src/outbox/`): its id, as `?away=` names it. */
function awayParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && isChangeId(value) ? value : undefined;
}

/** A job id as `?fill=` or `?read=` may carry it: one value, the store's shape. */
function jobParam(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && /^[0-9A-Z]{26}$/.test(value)
    ? value
    : undefined;
}

export default async function Recipe({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const search = await searchParams;
  const fillJob = jobParam(search.fill);
  const readJob = jobParam(search.read);
  const away = awayParam(search.away);
  const user = await auth();
  if (!user) {
    return redirectToLogin(
      `/recipe/${slug}/edit${
        fillJob
          ? `?fill=${fillJob}`
          : readJob
            ? `?read=${readJob}`
            : away
              ? `?away=${away}`
              : ""
      }`,
    );
  }
  /*
   * The file itself, never the cached read: this page's record is what Save
   * writes back, and the cache can be older than a write another process just
   * made (the CLI, an MCP server). The group's edit page reads the same way.
   */
  const recipe = await getRecipeBySlug({ slug }).catch((error: unknown) => {
    if ((error as { code?: unknown })?.code === "ENOENT") return null;
    throw error;
  });
  if (!recipe) {
    return recipeMovedOrNotFound(slug, {
      suffix: "/edit",
      search,
    });
  }
  const { image } = recipe;
  const defaultImage =
    slug && image
      ? await getTransformedRecipeImageProps({
          slug,
          image,
          alt: "Heading image",
          width: 580,
          height: 450,
          className: "object-cover aspect-ratio-[16/10] h-96",
          sizes: "100vw",
        })
      : undefined;
  const tagPicker = await readTagPicker();
  /* 45b: what "Fill gaps from the source" reads, and who estimates. */
  const fillSource = fillSourceUrl(recipe);
  /* 46f: who "Look for alternatives with the model" asks, or why none. */
  const config = llmConfig();
  const choicesModel = config ? readerLabel(config) : undefined;
  /* 47i: who answers "Edit with AI", and who "Suggest step uses" asks. */
  const models = editModelsOf();
  const uses = usesModelFor(models);
  /* 61b: Edit with AI's "Ask with", from Settings' "AI model for other tasks". */
  const taskModel = await readTaskModelSetting();
  /* 51f: "Add grams" — the bank, and who the model step asks. */
  const email = user.user?.email;
  const gramsEntries = email
    ? await readGramsBank(curationContextFor(email)).catch(gramsBankOrSeed)
    : [];
  const gramsModel = editModelFor(undefined, models);
  /* "Open the edit page with this note": a Made it note, by its entry. */
  const note =
    email && typeof search.note === "string"
      ? (
          await readCooked(
            curationContextFor(email),
            slug,
            recipe.formerSlugs,
          ).catch(() => [])
        ).find(({ id }) => id === search.note)?.note
      : undefined;
  const history = await hasRecipeHistory(readContext(), slug);
  return (
    <PageMain>
      {/* 43e1: the form draws its own frame — heading, rail and sections. */}
      <EditForm
        recipe={recipe}
        slug={slug}
        version={contentVersion(recipe)}
        history={history}
        defaultImage={defaultImage}
        tagPicker={tagPicker}
        fillSource={fillSource}
        llmModel={fillSource ? config?.model : undefined}
        usesModel={
          fillSource && usesModelAsked(config) ? config?.model : undefined
        }
        choicesModel={choicesModel}
        choicesUnavailable={
          choicesModel
            ? undefined
            : `No model is set up in this editor, so none can be asked (${llmUnconfiguredMessage()}).`
        }
        away={away}
        initialFillJob={fillSource ? fillJob : undefined}
        initialReadJob={readJob}
        readModel={
          models.local && models.claude
            ? "the model in your settings"
            : "config" in gramsModel
              ? readerLabel(gramsModel.config)
              : undefined
        }
        {...(note ? { initialRequest: note } : {})}
        editModels={{
          ...(models.local ? { local: readerLabel(models.local) } : {}),
          ...(models.claude ? { claude: readerLabel(models.claude) } : {}),
          registry: publicAiModels(modelsForTask("edit")),
          initial: taskModel,
        }}
        grams={{
          entries: gramsEntries,
          ...("config" in gramsModel
            ? { model: readerLabel(gramsModel.config) }
            : {
                unavailable: `No model is set up in this editor, so none can be asked (${gramsModel.problem}).`,
              }),
        }}
        nutrition={
          "config" in gramsModel
            ? { model: readerLabel(gramsModel.config) }
            : {
                unavailable: `No model is set up in this editor, so none can be asked (${gramsModel.problem}).`,
              }
        }
        usesAsk={
          "config" in uses
            ? { model: readerLabel(uses.config) }
            : models.local || models.claude
              ? { unavailable: uses.problem }
              : undefined
        }
      />
    </PageMain>
  );
}
