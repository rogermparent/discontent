import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { readMyDays } from "recipe-editor/controller/agent/myDays";
import { SettingsCard } from "../../SettingsCard";
import { MyDaysForm } from "./MyDaysForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "My days" };

/**
 * Settings › My days (58e2): what a whole-day plan from the curator starts
 * from when the ask doesn't say — the meals in a day, how many people,
 * daily targets, leftovers and a cook budget. Kept in this editor's
 * settings, never in the content repository.
 */
export default async function MyDaysPage() {
  const user = await auth();
  if (!user?.user?.email) return redirectToLogin("/settings/my-days");
  const { myDays, saved } = await readMyDays();
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>My days</PageHeading>
        <div className="space-y-6">
          <SettingsCard
            title="Your days"
            description="When you ask the curator to plan days (“plan my week”), it starts from these for whatever the ask doesn't say. Targets you name in the ask replace your daily targets; the plan's chips say which came from here."
          >
            <MyDaysForm initial={myDays} saved={saved} />
          </SettingsCard>
        </div>
      </PageSection>
    </PageMain>
  );
}
