import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { PhoneBarPicker } from "recipe-website-common/components/AppLayout/PhoneBarPicker";
import { SettingsCard } from "../../SettingsCard";

export const dynamic = "force-dynamic";

export const metadata = { title: "Bottom bar" };

/**
 * Settings › Bottom bar: the four pages a phone's bottom bar holds, on this
 * device alone (`docs/bottom-bar.md`). The phone's menu has the same picker,
 * for readers who have no Settings.
 */
export default async function BottomBarPage() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/settings/bottom-bar");
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Bottom bar</PageHeading>
        <SettingsCard
          title="On this device"
          description="Pick the four you use most. They sit at the bottom of the screen on a phone, and the menu holds the rest."
        >
          <PhoneBarPicker />
        </SettingsCard>
      </PageSection>
    </PageMain>
  );
}
