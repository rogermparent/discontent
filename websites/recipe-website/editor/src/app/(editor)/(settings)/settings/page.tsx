import { auth, redirectToLogin } from "@/auth";
import { readSettings } from "@/settings";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { isMirror } from "recipe-website-common/config/role";
import { MirrorSettingsNotice } from "../MirrorSettingsNotice";
import {
  parseTimeZone,
  systemTimeZone,
} from "recipe-website-common/util/timeZone";
import { SiteDetailsForm } from "./SiteDetailsForm";
import { TimeZoneForm } from "./TimeZoneForm";

export default async function SettingsPage() {
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/settings`);
  }
  const settings = await readSettings();
  const mirror = isMirror();
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Site details</PageHeading>
        {mirror && <MirrorSettingsNotice />}
        <SiteDetailsForm settings={settings} readOnly={mirror} />
        <TimeZoneForm
          timeZone={parseTimeZone(settings.timeZone)}
          machine={systemTimeZone()}
          zones={["UTC", ...Intl.supportedValuesOf("timeZone")]}
          readOnly={mirror}
        />
      </PageSection>
    </PageMain>
  );
}
