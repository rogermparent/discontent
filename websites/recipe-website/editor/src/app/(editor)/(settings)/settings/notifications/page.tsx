import { notFound } from "next/navigation";
import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { pushConfig } from "recipe-editor/controller/push/config";
import { deviceView, readDevices } from "recipe-editor/controller/push/store";
import { SettingsCard } from "../../SettingsCard";
import { NotificationsPanel } from "./NotificationsPanel";

export const dynamic = "force-dynamic";

export const metadata = { title: "Notifications" };

/**
 * Settings › Notifications (69n): push notifications on this device — a
 * kitchen timer that rings from another app, an import done or failed, the
 * curator's "3 waiting on you". Only where push is set up (VAPID keys in
 * the editor's environment; else a 404, and no nav item). Turning it on
 * asks the browser's permission on that click; each kind is a switch per
 * device; "Send a test" sends one now.
 */
export default async function NotificationsPage() {
  const config = pushConfig();
  if (!config) notFound();
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/settings/notifications");
  const devices = (await readDevices())
    .filter((device) => device.user === session.user.email)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(deviceView);
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Notifications</PageHeading>
        <div className="space-y-6">
          <SettingsCard
            title="On this device"
            description="Notifications come through the browser's push service (Google's, for Chrome on Android), so this editor sends them over the internet. Each device chooses its own."
          >
            <NotificationsPanel
              publicKey={config.publicKey}
              devices={devices}
              testSeam={!!process.env.TEST_MODE}
            />
          </SettingsCard>
        </div>
      </PageSection>
    </PageMain>
  );
}
