import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { WhatsNewList } from "recipe-website-common/components/WhatsNew";
import { SettingsCard } from "../../SettingsCard";

export const dynamic = "force-dynamic";

export const metadata = { title: "What’s new" };

/** Settings › What's new: the changes the notice after an update tells
 * (`docs/whats-new.md`), at any time. */
export default async function WhatsNewPage() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/settings/whats-new");
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>What’s new</PageHeading>
        <SettingsCard
          title="Lately"
          description="What changed in the app, newest first."
        >
          <WhatsNewList />
        </SettingsCard>
      </PageSection>
    </PageMain>
  );
}
