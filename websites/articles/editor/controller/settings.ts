import { cache } from "react";
import {
  readSettings as readSettingsFile,
  updateSettings,
} from "@discontent/cms/settings";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import type { SiteDetails } from "articles-website-common/controller/site";
import { privateFolder } from "./privateFolder";

/** One kind of evidence, or one status: cases keep the id, people see the label. */
export interface Choice {
  id: string;
  label: string;
}

export interface Settings extends SiteDetails {
  evidence: Choice[];
  statuses: Choice[];
}

/** What a new site starts from, until its Settings say otherwise. */
export const STARTING_CHOICES = {
  evidence: [
    { id: "own-words", label: "Own words" },
    { id: "reported", label: "Reported" },
    { id: "decided", label: "Decided" },
  ],
  statuses: [
    { id: "article", label: "Article" },
    { id: "reserve", label: "Reserve" },
    { id: "needs-corroboration", label: "Needs corroboration" },
  ],
} satisfies Pick<Settings, "evidence" | "statuses">;

export async function readSettingsNow(): Promise<Settings> {
  privateFolder();
  return { ...STARTING_CHOICES, ...(await readSettingsFile<Settings>()) };
}

/** The same, read once a request. */
export const readSettings = cache(readSettingsNow);

export async function changeSettings(
  change: (settings: Settings) => Partial<Settings>,
): Promise<void> {
  privateFolder();
  await updateSettings<Settings>((current) => ({
    ...current,
    ...change({ ...STARTING_CHOICES, ...current }),
  }));
}

const plain = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** The choice someone means by its label or its id, whatever the case. */
export const findChoice = (choices: readonly Choice[], text: string) =>
  choices.find(({ id, label }) =>
    [plain(id), plain(label)].includes(plain(text)),
  );

/** The choices with one more, under an id none of them has. */
export function withChoice(choices: readonly Choice[], label: string) {
  if (!label.trim() || findChoice(choices, label)) return [...choices];
  const base = proposeSlug(label) || "choice";
  let id = base;
  for (let n = 2; choices.some((choice) => choice.id === id); n++) {
    id = `${base}-${n}`;
  }
  return [...choices, { id, label: label.trim() }];
}
