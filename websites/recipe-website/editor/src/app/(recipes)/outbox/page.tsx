import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth, redirectToLogin } from "@/auth";
import { OutboxView } from "@/outbox/OutboxView";
import { OUTBOX_PATH } from "@/pwa/shareTarget";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Done away from home",
  robots: { index: false },
};

/** What this device did away from home (`docs/away-changes.md`). */
export default async function OutboxPage() {
  if (!(await auth())) return redirectToLogin(OUTBOX_PATH);
  return (
    <PageMain>
      <PageSection grow>
        <OutboxView />
      </PageSection>
    </PageMain>
  );
}
