import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { readMyDays } from "recipe-editor/controller/agent/myDays";
import { SettingsCard } from "../../SettingsCard";
import { MyDaysForm } from "./MyDaysForm";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  readUsualWeek,
  usualFits,
} from "recipe-editor/controller/agent/usualWeek";
import { UsualWeekForm } from "./UsualWeekForm";

export const dynamic = "force-dynamic";

export const metadata = { title: "My days" };

/**
 * Settings › My days (58e2): what a whole-day plan from the curator starts
 * from when the ask doesn't say — the meals in a day, how many people,
 * daily targets, leftovers and a cook budget — and your usual week, a line
 * for each weekday's dinner. Kept in this editor's settings, never in the
 * content repository.
 */
export default async function MyDaysPage() {
  const user = await auth();
  if (!user?.user?.email) return redirectToLogin("/settings/my-days");
  const [{ myDays, saved }, week] = await Promise.all([
    readMyDays(),
    readUsualWeek(),
  ]);
  const fits = await usualFits(
    { contentDirectory: getContentDirectory() },
    week,
  ).catch(() => ({}));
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
          <SettingsCard
            title="Your usual week"
            description="What dinner usually is on each weekday. Every plan you ask for follows it, unless the ask says otherwise, and says when a night couldn't be met. Leave a day blank to have it planned as any other."
          >
            <UsualWeekForm initial={week} initialFits={fits} />
          </SettingsCard>
        </div>
      </PageSection>
    </PageMain>
  );
}
