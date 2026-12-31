"use server";

import { revalidatePath } from "next/cache";
import type { LoginState } from "@discontent/auth/next";
import { readSiteAddress } from "@discontent/publish/siteAddress";
import { author, signInWithPassword, signOut } from "@/auth";
import { buildSite } from "../../controller/build";
import { readCases } from "../../controller/cases";
import {
  changeSettings,
  readSettingsNow,
  withChoice,
  type Choice,
} from "../../controller/settings";

export async function signInAction(state: LoginState, form: FormData) {
  return signInWithPassword(state, form);
}

export async function signOutAction() {
  await signOut("/login");
}

export interface Told {
  ok?: boolean;
  message?: string;
}

/** The labels as the form has them: a changed one keeps its id, a new one gets one. */
function choicesFrom(form: FormData, name: string): Choice[] {
  const ids = form.getAll(`${name}Id`).map(String);
  const labels = form
    .getAll(`${name}Label`)
    .map((label) => String(label).trim());
  const kept = ids
    .map((id, at) => ({ id, label: labels[at] ?? "" }))
    .filter(({ id, label }) => id && label);
  return labels
    .filter((_label, at) => !ids[at])
    .reduce<Choice[]>(withChoice, kept);
}

export async function saveSettings(_told: Told, form: FormData): Promise<Told> {
  if (!(await author()))
    return { message: "You are signed out. Sign in again." };
  const typed = (name: string) =>
    String(form.get(name) ?? "").trim() || undefined;
  let address = typed("address");
  if (address) {
    const reading = readSiteAddress(address);
    if (reading.problem !== undefined) return { message: reading.problem };
    ({ address } = reading);
  }
  const evidence = choicesFrom(form, "evidence");
  const statuses = choicesFrom(form, "statuses");
  const { cases } = await readCases();
  const before = await readSettingsNow();
  for (const [was, will, used] of [
    [before.evidence, evidence, cases.flatMap((one) => one.evidence)],
    [before.statuses, statuses, cases.map(({ status }) => status)],
  ] as const) {
    const lost = was.find(
      ({ id }) => used.includes(id) && !will.some((choice) => choice.id === id),
    );
    if (lost) {
      const count = used.filter((id) => id === lost.id).length;
      return {
        message: `“${lost.label}” is still on ${count} ${count === 1 ? "case" : "cases"}. Change those first, or give it another name.`,
      };
    }
  }
  await changeSettings(() => ({
    title: typed("title"),
    description: typed("description"),
    address,
    evidence,
    statuses,
  }));
  revalidatePath("/", "layout");
  return { ok: true, message: "Saved." };
}

let building = false;

export async function buildAction(): Promise<Told & { log?: string }> {
  if (!(await author()))
    return { message: "You are signed out. Sign in again." };
  if (building) return { message: "The site is being built already." };
  building = true;
  try {
    const { ok, log } = await buildSite();
    return {
      ok,
      log,
      message: ok
        ? "The site is built, in websites/articles/export/out. It is on this computer only."
        : "The build failed. What it said is below.",
    };
  } catch (error) {
    return { message: (error as Error).message };
  } finally {
    building = false;
  }
}
