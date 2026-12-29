/**
 * A photo of a cookbook's index page, read into the book's lines: the
 * `book-index` job. The vision model only transcribes
 * (`llm/vision.ts`, with this module's words); code reads the text
 * (`parseIndexText`) and keeps the dishes and pages, nothing else.
 *
 * **Who reads it.** The local model, which costs nothing, unless a person
 * picked Claude for these photos (`BOOK_INDEX_MODEL`). There is no Auto here
 * on purpose: Auto may turn to Claude when the GPU is busy, and a shelf is a
 * hundred pages. A busy GPU fails the read and the page offers it again.
 *
 * **What is kept.** One photo is one job and one commit. The photo stays in
 * this machine's job store until its job is pruned, so it can be read again;
 * the text of a page that read as an index is kept beside it for the same
 * reason (a save that failed after a paid read is not paid for twice). A
 * page that is not an index leaves neither lines nor text.
 */
import { parseIndexText } from "recipe-website-common/util/bookIndex";
import type { CurationContext } from "../curation/context";
import { ImportError, NotFoundError } from "../curation/errors";
import { jobContext, type JobRun } from "../jobs/context";
import { jobsDirectory } from "../jobs/location";
import {
  loadTranscript,
  readStoredPhotos,
  saveTranscript,
  type StoredPhoto,
} from "../jobs/photos";
import type { ModelChoice } from "../llm/modelChoice";
import {
  assertPhotoImport,
  transcribePhotos,
  type TranscribeAsk,
} from "../llm/vision";
import { addBookLines, readBook } from "./store";

/** Who reads an index photo when nobody said: the free one. */
export const BOOK_INDEX_MODEL: Exclude<ModelChoice, "auto"> = "local";

/** What the model answers for a photo of anything else. */
const NOT_AN_INDEX = "NOT AN INDEX";

export const INDEX_SYSTEM_PROMPT = `You transcribe photographs of the index at the back of a cookbook into plain text.

Rules:
- Write one index entry per line: its words exactly as they are printed, a comma, then its page numbers.
- If the page has columns, transcribe the first column from top to bottom, then the next column.
- Start a sub-entry with two spaces more than the entry it stands under.
- If an entry runs on to a second printed line, write it on one line.
- Copy every page number exactly. Do not add, correct, translate, sort or leave out anything.
- If a word cannot be read, write [?] in its place.
- If the photo does not show an index page, answer only: ${NOT_AN_INDEX}
- Answer with the transcribed text only.`;

export const INDEX_ASK: TranscribeAsk = {
  system: INDEX_SYSTEM_PROMPT,
  user: () => "Transcribe this photo of a cookbook's index page.",
};

/** What reading one photo came to. */
export interface BookIndexResult {
  book: string;
  /** Lines the page read as, and how many of them the book did not have. */
  found: number;
  added: number;
  /** Lines marked for a look. */
  check: number;
  /** Lines with words that gave no page. */
  unread: number;
  /** The model that read it. */
  model: string;
  warnings?: string[];
}

/** Read one photo of an index page into a book. */
export async function readIndexPhoto(
  ctx: CurationContext,
  { book, photo }: { book: string; photo: StoredPhoto },
  run?: JobRun,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<BookIndexResult> {
  const job = jobContext(run);
  /* Before the model: a book taken off the shelf while its photos waited. */
  if (!(await readBook(ctx, book))) {
    throw new NotFoundError("That book is gone from the shelf.");
  }
  const vision = assertPhotoImport();
  const kept = { model: vision.model, prompt: INDEX_SYSTEM_PROMPT };
  const before = await loadTranscript(dir, [photo], kept);
  const read =
    before ??
    (await transcribePhotos({
      photos: await readStoredPhotos(dir, [photo]),
      config: vision,
      ask: INDEX_ASK,
      job,
    }));
  const reading = parseIndexText(read.text);
  if (!reading.isIndex) {
    throw new ImportError(
      "No index lines were found in this photo, so nothing was kept. Photograph one column at a time, close up and flat.",
    );
  }
  if (!before) {
    await saveTranscript(dir, [photo], {
      text: read.text,
      ...kept,
      ...(job.jobId ? { job: job.jobId } : {}),
    });
  }
  const { added } = await addBookLines(ctx, book, reading.lines);
  const cutOff = "cutOff" in read && read.cutOff;
  const found = reading.lines.length;
  job.log.info(
    "book.lines",
    `${found} line${found === 1 ? "" : "s"} read, ${added} new`,
    { found, added, unread: reading.unread },
  );
  return {
    book,
    found,
    added,
    check: reading.lines.filter((line) => line.check).length,
    unread: reading.unread,
    model: read.model,
    ...(cutOff
      ? {
          warnings: [
            "The page was too long to read in one go, so its last lines are missing. Photograph the rest of it on its own.",
          ],
        }
      : {}),
  };
}
