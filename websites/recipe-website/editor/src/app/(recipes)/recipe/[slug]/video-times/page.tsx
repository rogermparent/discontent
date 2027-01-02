import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth, redirectToLogin } from "@/auth";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { resolveRecipeVideoSrc } from "recipe-website-common/controller/recipeVideo";
import {
  PageHeading,
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { stepPlainText } from "recipe-website-common/util/stepPlainText";
import { writtenVideoTime } from "recipe-website-common/util/stepVideoTimes";
import { setVideoTimes, stepMark } from "recipe-website-common/util/videoTimes";
import { isEmbeddableVideoUrl } from "recipe-website-common/util/videoUrl";
import {
  VideoTimesEditor,
  type TimedStep,
} from "@/videoTimes/VideoTimesEditor";
import { recipeMovedOrNotFound } from "../../../formerSlugRedirect";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Steps in the video" };

/** `/recipe/<slug>/video-times`: say where each step is in the video. */
export default async function VideoTimesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!(await auth())) return redirectToLogin(`/recipe/${slug}/video-times`);
  const recipe = await recipeItems.read(slug);
  if (!recipe) return recipeMovedOrNotFound(slug, { suffix: "/video-times" });
  const { name, video, instructions = [] } = recipe;
  const src = resolveRecipeVideoSrc(slug, video);
  if (!video || !src || instructions.length === 0) notFound();
  const set = setVideoTimes(recipe);
  const steps = instructions.flatMap((entry, i): TimedStep[] => {
    const grouped = "instructions" in entry;
    return (grouped ? (entry.instructions ?? []) : [entry]).map((step, j) => ({
      of: stepMark(step.text),
      text: [step.name, stepPlainText(step.text)].filter(Boolean).join(". "),
      ...(grouped && j === 0 && entry.name ? { group: entry.name } : {}),
      at: set?.[i]?.[j] ?? null,
      ...(writtenVideoTime(step.text) === undefined
        ? {}
        : { written: writtenVideoTime(step.text) }),
    }));
  });
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading as="h1">Steps in the video</PageHeading>
        <p className="mb-4">
          <Link href={`/recipe/${slug}`} className="underline">
            {name}
          </Link>
        </p>
        <VideoTimesEditor
          slug={slug}
          video={video}
          src={src}
          steps={steps}
          canFind={isEmbeddableVideoUrl(video)}
        />
      </PageSection>
    </PageMain>
  );
}
