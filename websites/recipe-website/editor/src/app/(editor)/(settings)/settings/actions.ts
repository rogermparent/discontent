"use server";

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { parseTheme } from "@discontent/component-library/theming";
import type { ContactLinks } from "recipe-website-common/config/site";
import { parseRegion } from "recipe-website-common/util/produceSeasons";
import { parseTimeZone } from "recipe-website-common/util/timeZone";
import { isMirror, mirrorRefusal } from "recipe-website-common/config/role";
import { readSiteAddress } from "recipe-website-common/config/siteAddress";
import {
  readEditorAddress,
  sameMachine,
} from "recipe-website-common/util/recipeLink";
import { auth } from "@/auth";
import {
  readSettings,
  updateSettings as updateSettingsLocked,
  type NamedPreset,
  type Settings,
} from "@/settings";
import { getInstance } from "../../../../../controller/instance/start";
import { CONTACT_KEYS } from "../../../../../controller/instance/siteSettings";

/** On a mirror, site settings arrive from the workstation (epic 28, D7). */
const MIRROR_REFUSAL = () => mirrorRefusal("editing site settings");

/** After a workstation save, sync so the mirrors get the new settings (D7). */
function settingsSaved() {
  getInstance()?.runner?.request("settings");
}

export interface SettingsActionState {
  message: string;
  success: boolean;
}

export interface PresetActionResult {
  success: boolean;
  message?: string;
}

export async function updateSettings(
  _previousState: SettingsActionState | null,
  formData: FormData,
): Promise<SettingsActionState> {
  const session = await auth();
  if (!session?.user?.email) {
    return { message: "Authentication required", success: false };
  }

  // Merge onto existing settings: a given form only submits its own fields, so
  // we preserve every field it doesn't carry (e.g. the Tools form leaves the
  // saved theme untouched, and the Theme editor leaves ytdlpPath untouched).
  if (
    isMirror() &&
    (formData.has("theme") ||
      formData.has("footerNote") ||
      formData.has("timeZone") ||
      formData.has("region") ||
      CONTACT_KEYS.some((key) => formData.has(`contact.${key}`)))
  ) {
    return { message: MIRROR_REFUSAL(), success: false };
  }

  /* The form's own keys, laid on settings.json under the engine's settings
   * lock (47j review): an import may write a learned notes selector or its
   * count meanwhile, and a read-then-write here would drop it. */
  const next: Partial<Settings> = {};

  if (formData.has("ytdlpPath")) {
    const ytdlpPath = formData.get("ytdlpPath");
    next.ytdlpPath =
      typeof ytdlpPath === "string" && ytdlpPath ? ytdlpPath : undefined;
  }

  if (formData.has("theme")) {
    const raw = formData.get("theme");
    const parsed = typeof raw === "string" ? parseTheme(raw) : null;
    if (typeof raw === "string" && raw && !parsed) {
      return { message: "Invalid theme data.", success: false };
    }
    next.theme = parsed ?? undefined;
  }

  if (formData.has("footerNote")) {
    const note = formData.get("footerNote");
    next.footerNote =
      typeof note === "string" && note.trim() ? note.trim() : undefined;
  }

  if (formData.has("timeZone")) {
    const raw = formData.get("timeZone");
    const timeZone = parseTimeZone(raw);
    if (typeof raw === "string" && raw.trim() && !timeZone) {
      return {
        message: `“${raw.trim()}” isn’t a time zone. Pick one from the list, like America/New_York.`,
        success: false,
      };
    }
    next.timeZone = timeZone;
  }

  if (formData.has("region")) {
    const region = parseRegion(formData.get("region"));
    if (!region) {
      return { message: "Pick a region from the list.", success: false };
    }
    next.region = region;
  }

  // The Site details form namespaces contact inputs as `contact.<key>`; collect
  // the non-empty ones into a ContactLinks object (or clear it entirely).
  if (CONTACT_KEYS.some((key) => formData.has(`contact.${key}`))) {
    const contact: ContactLinks = {};
    for (const key of CONTACT_KEYS) {
      const value = formData.get(`contact.${key}`);
      if (typeof value === "string" && value.trim()) {
        contact[key] = value.trim();
      }
    }
    next.contact = Object.keys(contact).length > 0 ? contact : undefined;
  }

  if (formData.has("siteAddress")) {
    const typed = formData.get("siteAddress");
    if (typeof typed === "string" && typed.trim()) {
      const reading = readSiteAddress(typed);
      if (reading.problem !== undefined) {
        return { message: reading.problem, success: false };
      }
      /* The address this editor is open at, as the browser says it. */
      const here = (await headers()).get("origin") ?? undefined;
      const { editorAddress } = await readSettings();
      if (sameMachine(reading.address, [here, editorAddress])) {
        return {
          message:
            "That is this editor’s own address. Use the one visitors open.",
          success: false,
        };
      }
      next.siteAddress = reading.address;
    } else {
      next.siteAddress = undefined;
    }
  }

  if (formData.has("editorAddress")) {
    const typed = formData.get("editorAddress");
    if (typeof typed === "string" && typed.trim()) {
      const reading = readEditorAddress(typed);
      if (reading.problem !== undefined) {
        return { message: reading.problem, success: false };
      }
      next.editorAddress = reading.address;
    } else {
      next.editorAddress = undefined;
    }
  }

  /*
   * U6's export switch (the Export page): a checkbox posts nothing when off,
   * so its form carries a marker field that says the switch was on the page.
   */
  if (formData.has("shareInventoryOnExport.present")) {
    next.shareInventoryOnExport =
      formData.get("shareInventoryOnExport") === "on" ? true : undefined;
  }

  /* The year pages' switch, the same way. */
  if (formData.has("shareYearOnExport.present")) {
    next.shareYearOnExport =
      formData.get("shareYearOnExport") === "on" ? true : undefined;
  }

  try {
    await updateSettingsLocked((current) => ({ ...current, ...next }));
    // The site default is injected in the root layout, so refresh every route.
    revalidatePath("/", "layout");
    settingsSaved();
    return { message: "Settings saved.", success: true };
  } catch {
    return { message: "Failed to save settings.", success: false };
  }
}

/**
 * Save the current theme knobs as a named, owner-side preset. Validates the
 * JSON through `parseTheme` (same whitelist as the site default) and appends it
 * to `settings.presets` with a fresh UUID.
 */
export async function savePreset(
  name: string,
  themeJSON: string,
): Promise<PresetActionResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { success: false, message: "Authentication required" };
  }

  if (isMirror()) return { success: false, message: MIRROR_REFUSAL() };

  const trimmed = name.trim();
  if (!trimmed) {
    return { success: false, message: "A preset name is required." };
  }
  const theme = parseTheme(themeJSON);
  if (!theme) {
    return { success: false, message: "Invalid theme data." };
  }

  const preset: NamedPreset = { id: randomUUID(), name: trimmed, theme };

  try {
    /* Under the settings lock: a save of another key (preferred sources,
     * a learned notes selector) meanwhile is kept, not overwritten (51g). */
    await updateSettingsLocked((existing) => ({
      ...existing,
      presets: [...(existing.presets ?? []), preset],
    }));
    revalidatePath("/", "layout");
    settingsSaved();
    return { success: true };
  } catch {
    return { success: false, message: "Failed to save preset." };
  }
}

/** Delete an owner-saved named preset by id. */
export async function deletePreset(id: string): Promise<PresetActionResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { success: false, message: "Authentication required" };
  }

  if (isMirror()) return { success: false, message: MIRROR_REFUSAL() };

  try {
    await updateSettingsLocked((existing) => ({
      ...existing,
      presets: (existing.presets ?? []).filter((p) => p.id !== id),
    }));
    revalidatePath("/", "layout");
    settingsSaved();
    return { success: true };
  } catch {
    return { success: false, message: "Failed to delete preset." };
  }
}
