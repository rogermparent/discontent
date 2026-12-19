import { auth, redirectToLogin } from "@/auth";
import { readSettings } from "@/settings";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { isMirror } from "recipe-website-common/config/role";
import { MirrorSettingsNotice } from "../../MirrorSettingsNotice";
import { ThemeEditor } from "../ThemeEditor";
import { editorDefaultMode } from "@/pwa/editorTheme";

/**
 * 69x: what "Default color mode" left unset means — the editor's own default
 * (dark, unless `RECIPE_DEFAULT_COLOR_MODE` says otherwise) and the
 * read-only site's (dark, 67b).
 */
function unsetModeNote(): string {
  const mode = editorDefaultMode(undefined);
  return mode === "dark"
    ? "Not set: the editor and the read-only site start dark."
    : mode === "light"
      ? "Not set: the editor starts light, and the read-only site starts dark."
      : "Not set: the editor follows the device, and the read-only site starts dark.";
}

export default async function ThemePage() {
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/settings/theme`);
  }
  const settings = await readSettings();
  const note = unsetModeNote();
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Appearance</PageHeading>
        {isMirror() ? (
          <>
            <MirrorSettingsNotice />
            {/* Shown as the workstation set it, but not editable here. */}
            <fieldset
              disabled
              inert
              className="mx-2 my-4 min-w-0 opacity-75"
              data-testid="theme-read-only"
            >
              <ThemeEditor
                theme={settings.theme}
                presets={settings.presets}
                unsetModeNote={note}
              />
            </fieldset>
          </>
        ) : (
          <div className="mx-2 my-4">
            <ThemeEditor
              theme={settings.theme}
              presets={settings.presets}
              unsetModeNote={note}
            />
          </div>
        )}
      </PageSection>
    </PageMain>
  );
}
