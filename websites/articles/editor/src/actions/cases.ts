"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { author } from "@/auth";
import {
  addCases,
  CaseChangedError,
  caseSchema,
  caseVersion,
  changeCase,
  readCase,
  readCases,
  removeCase,
  type CaseFields,
} from "../../controller/cases";
import { readRows, type ReadRows } from "../../controller/readRows";
import { changeSettings, readSettingsNow } from "../../controller/settings";

const SIGNED_OUT = "You are signed out, so nothing was saved. Sign in again.";

export interface CaseFormState {
  message?: string;
  /** What was typed, to show again. */
  typed?: CaseFields;
  /** The version the next save is made over. */
  version?: string;
}

/** The form as it was filled in: sources are rows of three fields. */
function typedCase(form: FormData) {
  const all = (name: string) => form.getAll(name).map(String);
  const [titles, urls, archives] = [
    all("sourceTitle"),
    all("sourceUrl"),
    all("sourceArchive"),
  ];
  return {
    ...Object.fromEntries(
      ["title", "subject", "status", "corroborate", "looked", "notes"].map(
        (name) => [name, String(form.get(name) ?? "")],
      ),
    ),
    article: String(form.get("article") ?? ""),
    evidence: all("evidence"),
    sources: titles.map((title, at) => ({
      title,
      url: urls[at] ?? "",
      archive: archives[at] ?? "",
    })),
  } as CaseFields;
}

/** Save a case: a new one when `id` is null. */
export async function saveCase(
  id: string | null,
  _state: CaseFormState,
  form: FormData,
): Promise<CaseFormState> {
  const typed = typedCase(form);
  const version = String(form.get(BASE_VERSION_FIELD) ?? "");
  const by = await author();
  if (!by) return { message: SIGNED_OUT, typed, version };
  const parsed = caseSchema.safeParse(typed);
  if (!parsed.success) {
    return { message: parsed.error.issues[0].message, typed, version };
  }
  try {
    if (id === null) await addCases([parsed.data], by);
    else await changeCase(id, parsed.data, version, by);
  } catch (error) {
    if (!(error instanceof CaseChangedError)) {
      console.error("[cases] a save failed", error);
      return { message: "This couldn't be saved. Try again.", typed, version };
    }
    const now = await readCase(id!);
    return now
      ? { message: error.message, typed, version: caseVersion(now) }
      : { message: "This case was deleted, so nothing was saved.", typed };
  }
  revalidatePath("/", "layout");
  redirect("/cases");
}

export async function deleteCase(id: string): Promise<void> {
  const by = await author();
  if (!by) throw new Error(SIGNED_OUT);
  await removeCase(id, by);
  revalidatePath("/", "layout");
  redirect("/cases");
}

export type ImportPreview =
  | { problem: string }
  | (Omit<ReadRows, "cases" | "evidence" | "statuses"> & { titles: string[] });

async function readFileRows(text: string): Promise<ReadRows> {
  const { evidence, statuses } = await readSettingsNow();
  const { cases } = await readCases();
  return readRows(text, {
    evidence,
    statuses,
    existing: cases.map(({ title }) => title),
  });
}

/** What a file would add, and what of it can't be read. Saves nothing. */
export async function previewImport(text: string): Promise<ImportPreview> {
  if (!(await author())) return { problem: SIGNED_OUT };
  try {
    const { already, problems, unknownColumns, newChoices, cases } =
      await readFileRows(text);
    return {
      already,
      problems,
      unknownColumns,
      newChoices,
      titles: cases.map(({ title }) => title),
    };
  } catch (error) {
    return { problem: `This file can't be read. ${(error as Error).message}` };
  }
}

/** Add what `previewImport` showed. */
export async function importCases(text: string): Promise<{ problem?: string }> {
  const by = await author();
  if (!by) return { problem: SIGNED_OUT };
  try {
    const { cases, evidence, statuses, newChoices } = await readFileRows(text);
    if (newChoices.length > 0) {
      await changeSettings(() => ({ evidence, statuses }));
    }
    await addCases(cases, by);
  } catch (error) {
    console.error("[cases] an import failed", error);
    return {
      problem: "The import stopped. Read the file again to see what is left.",
    };
  }
  revalidatePath("/", "layout");
  redirect("/cases");
}
