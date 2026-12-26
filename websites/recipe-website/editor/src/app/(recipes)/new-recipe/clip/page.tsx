import Link from "next/link";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import {
  aiModels,
  publicAiModels,
} from "recipe-editor/controller/llm/aiModels";
import { readImportModelSetting } from "recipe-editor/controller/llm/importModelSetting";
import { ClipReceiver } from "./ClipReceiver";

export const dynamic = "force-dynamic";

export const metadata = { title: "Save a recipe page" };

/**
 * `/new-recipe/clip`: where the "Save recipe" bookmark (Settings › Tools)
 * opens. It asks the tab that opened it for the page, and goes on to the
 * new-recipe form with it. Signed in only: a signed-out person signs in here
 * and comes back, the page still waiting in its own tab.
 */
export default async function ClipPage() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/new-recipe/clip");
  return (
    <PageMain>
      <PageSection maxWidth="4xl" className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em]">
            Save a recipe page
          </h1>
          <p className="text-sm text-muted-foreground">
            The Save recipe bookmark brings a page here as you see it. Get it in{" "}
            <Link
              href="/settings/tools#save-recipe-bookmark"
              className="underline underline-offset-2"
            >
              Settings › Tools
            </Link>
            .
          </p>
        </div>
        <ClipReceiver
          aiModels={publicAiModels(aiModels())}
          modelDefault={await readImportModelSetting()}
        />
      </PageSection>
    </PageMain>
  );
}
