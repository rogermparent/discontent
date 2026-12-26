import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { KeptHere } from "./KeptHere";

export const dynamic = "force-dynamic";

export const metadata = { title: "On this device" };

/**
 * Settings › On this device: what the app keeps here for when the editor is
 * out of reach, how big it is and how old (`docs/taken-plans.md`).
 */
export default async function ThisDevicePage() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/settings/this-device");
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>On this device</PageHeading>
        <KeptHere />
      </PageSection>
    </PageMain>
  );
}
