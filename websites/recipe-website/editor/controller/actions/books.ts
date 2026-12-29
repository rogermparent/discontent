"use server";

import { revalidatePath } from "next/cache";
import { parseIndexText } from "recipe-website-common/util/bookIndex";
import { curationContextFor } from "../apiContext";
import {
  addBook,
  addBookLine,
  addBookLines,
  changeBookLine,
  readBook,
  removeBook,
  renameBook,
} from "../books/store";
import type { CurationContext } from "../curation/context";
import { toErrorObject } from "../curation/errors";
import { authenticateUser } from "./shared";

/**
 * The cookbook shelf's writes (`/books`). Each is one commit authored by
 * whoever is signed in, and each says only how it went: the pages read the
 * shelf per request, and `revalidatePath` sends them back re-rendered.
 */
export type BookResult =
  | {
      ok: true;
      /** What came of it, where "Saved" would not say. */
      said?: string;
      /** The book just added. */
      id?: string;
    }
  | { error: string };

/** An index pasted in is at most this long: the longest are near 400,000. */
const PASTE_MAX = 1_000_000;

function whyNot(error: unknown): { error: string } {
  const { code, message, issues } = toErrorObject(error).error;
  if (code === "busy") {
    return {
      error: "Another change is being saved. Wait a few seconds and try again.",
    };
  }
  return { error: issues?.[0]?.message ?? message };
}

async function bookWrite(
  run: (ctx: CurationContext) => Promise<BookResult | void>,
): Promise<BookResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to change your cookbooks." };
  let answer: BookResult | void;
  try {
    answer = await run(curationContextFor(email));
  } catch (error) {
    return whyNot(error);
  }
  revalidatePath("/books", "layout");
  return answer ?? { ok: true };
}

export interface BookFields {
  title: string;
  author: string;
}

export async function addBookAction(fields: BookFields): Promise<BookResult> {
  return bookWrite(async (ctx) => {
    const { id } = await addBook(ctx, fields);
    return { ok: true, id };
  });
}

export async function renameBookAction(
  id: string,
  fields: BookFields,
): Promise<BookResult> {
  return bookWrite((ctx) => renameBook(ctx, id, fields));
}

export async function removeBookAction(id: string): Promise<BookResult> {
  return bookWrite((ctx) => removeBook(ctx, id));
}

/** One line as its form holds it. */
export interface BookLineFields {
  text: string;
  under: string;
  pages: string;
}

export async function addBookLineAction(
  id: string,
  fields: BookLineFields,
): Promise<BookResult> {
  return bookWrite(async (ctx) => {
    const { added } = await addBookLine(ctx, id, fields);
    return {
      ok: true,
      said: added ? "Added" : "The book has that line already",
    };
  });
}

/** `fields` null takes the line out. */
export async function changeBookLineAction(
  id: string,
  key: string,
  fields: BookLineFields | null,
): Promise<BookResult> {
  return bookWrite((ctx) => changeBookLine(ctx, id, key, fields));
}

function linesSaid(found: number, added: number): string {
  const lines = `${found} line${found === 1 ? "" : "s"}`;
  if (added === found) return `${lines} added`;
  if (added === 0) return `${lines} read, all in the book already`;
  return `${lines} read, ${added} new`;
}

/** An index's words, pasted: read by code, with no model. */
export async function pasteIndexAction(
  id: string,
  text: string,
): Promise<BookResult> {
  if (typeof text !== "string" || !text.trim()) {
    return { error: "Paste the index's words first." };
  }
  if (text.length > PASTE_MAX) {
    return { error: "That is too much at once. Paste a part of it." };
  }
  const { lines, isIndex } = parseIndexText(text);
  if (!isIndex) {
    return {
      error:
        "No index lines were found in that. Each should end in its page number, like “Short ribs, braised, 214”.",
    };
  }
  return bookWrite(async (ctx) => {
    const { added } = await addBookLines(ctx, id, lines);
    return { ok: true, said: linesSaid(lines.length, added) };
  });
}

/** Local reads for nothing; Claude only when it was picked. */
function readerOf(value: unknown): "local" | "claude" {
  return value === "claude" ? "claude" : "local";
}

/**
 * Photos of index pages: each one stored and queued as its own job, so the
 * page can be closed and one bad photo stops no other.
 */
export async function readIndexPhotosAction(
  id: string,
  form: FormData,
): Promise<BookResult> {
  const files = form
    .getAll("photos")
    .filter((part): part is File => part instanceof File && part.size > 0);
  if (files.length === 0) return { error: "Choose a photo first." };
  const model = readerOf(form.get("model"));
  return bookWrite(async (ctx) => {
    const [
      { readerProblem },
      { storePhotos },
      { jobsDirectory },
      { corpusOf, startSpec },
    ] = await Promise.all([
      import("../books/reader"),
      import("../jobs/photos"),
      import("../jobs/location"),
      import("../jobs/kinds"),
    ]);
    const problem = readerProblem(model);
    if (problem) return { error: problem };
    const book = await readBook(ctx, id);
    if (!book) return { error: "That book is gone from the shelf." };
    /* Every photo is checked and stored before the first job starts: one
     * that can't be read (a HEIC) stops nothing half way. */
    const photos = [];
    for (const file of files) {
      photos.push(...(await storePhotos(jobsDirectory(), [file])));
    }
    for (const photo of photos) {
      const started = await startSpec(
        {
          kind: "book-index",
          ...corpusOf(ctx),
          book: id,
          title: book.title,
          photos: [photo],
          model,
        },
        { ctx },
      );
      if (!started.stored) {
        return {
          error:
            "The photos can't be followed: the editor's jobs folder can't be written to.",
        };
      }
    }
    return { ok: true };
  });
}

/** Read a photo again, by the same reader or the other one. */
export async function readPhotoAgainAction(
  job: string,
  reader: string,
): Promise<BookResult> {
  const model = readerOf(reader);
  return bookWrite(async (ctx) => {
    const [
      { readerProblem },
      { jobsDirectory },
      { findJob },
      { retrySpecFor, startSpec },
    ] = await Promise.all([
      import("../books/reader"),
      import("../jobs/location"),
      import("../jobs/store"),
      import("../jobs/kinds"),
    ]);
    const problem = readerProblem(model);
    if (problem) return { error: problem };
    const meta = await findJob(jobsDirectory(), job).catch(() => undefined);
    if (meta?.kind !== "book-index") {
      return { error: "That photo is gone. Add it again." };
    }
    const spec = await retrySpecFor(meta, ctx);
    if (spec.kind !== "book-index") {
      return { error: "That photo is gone. Add it again." };
    }
    await startSpec({ ...spec, model }, { ctx, retryOf: meta.id });
    return { ok: true };
  });
}
