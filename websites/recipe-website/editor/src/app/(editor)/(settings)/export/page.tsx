import { auth, redirectToLogin } from "@/auth";
import { readSettings } from "@/settings";
import { Exporters } from "./exporter";
import { ShareInventoryForm } from "./ShareInventoryForm";
import { ShareYearForm } from "./ShareYearForm";
import { EditorAddressForm, SiteAddressForm } from "./SiteAddressForm";
import { exportUnavailableReason } from "./availability";
import { ExportStaleness } from "./ExportStaleness";
import { SiteSize } from "./SiteSize";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";

export default async function SettingsPage() {
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/export`);
  }
  const [unavailable, settings] = await Promise.all([
    exportUnavailableReason(),
    readSettings(),
  ]);
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Export</PageHeading>
        {!unavailable ? (
          <>
            <ExportStaleness />
            <SiteSize />
            <SiteAddressForm address={settings.siteAddress} />
            <EditorAddressForm address={settings.editorAddress} />
            <ShareInventoryForm
              enabled={settings.shareInventoryOnExport === true}
            />
            <ShareYearForm enabled={settings.shareYearOnExport === true} />
            <p className="p-2 text-sm text-muted-foreground">
              Build makes the static site. Deploy publishes the last finished
              build to Cloudflare Pages, live.
            </p>
            <Exporters />
          </>
        ) : (
          <p
            className="p-2 text-muted-foreground"
            data-testid="export-unavailable"
          >
            {unavailable}
          </p>
        )}
      </PageSection>
    </PageMain>
  );
}
