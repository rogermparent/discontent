import { auth, redirectToLogin } from "@/auth";
import { readSettings } from "@/settings";
import { Exporters } from "./exporter";
import { SiteAddressForm } from "./SiteAddressForm";

export default async function SettingsPage() {
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/export`);
  }
  const { siteAddress } = await readSettings();
  return (
    <main className="h-full w-full p-2 max-w-xl mx-auto grow">
      <h2 className="mb-4 font-bold text-2xl">Export</h2>
      <SiteAddressForm address={siteAddress} />
      <p className="mt-6 px-3 text-sm text-muted-foreground">
        Build makes the static site. Deploy publishes the last finished build to
        Cloudflare Pages, live.
      </p>
      <Exporters />
    </main>
  );
}
