import { ensureDir, exists, readJson, readdir, rename, rm } from "fs-extra";
import { join, parse, relative, resolve, sep } from "path";
import { Readable } from "node:stream";
import { ReadableStream, TransformStream } from "node:stream/web";
import { writeJsonAtomic, writeStreamAtomic } from "../fs/atomicWrite";
import { getContentDirectory } from "../fs/getContentDirectory";
import { beforeMove, beforeWrite, removeFolder } from "../git/journal";
import { recordsOf } from "../store/records";
import { NewerRecordError, UploadImportError } from "./errors";
import { readRecord, recordIds, recordSpace, writeRecord } from "./records";
import { isNewerRecord, recordToStore, upgradeRecord } from "./schema";
import { isContentSlug } from "./slugShape";
import type {
  ContentTypeConfig,
  FileUploadData,
  UploadAccept,
  UploadFetch,
} from "./types";

/**
 * Get the data directory for a content type
 */
export function getDataDirectory(
  config: ContentTypeConfig,
  contentDirectory?: string,
): string {
  const baseDir = contentDirectory || getContentDirectory();
  return resolve(baseDir, config.dataDirectory);
}

/**
 * A slug that cannot name an item: not one path segment, or one that would
 * resolve outside its type's directory (32-close).
 *
 * Slugs reach the engine from decoded route params (`/api/recipe/<slug>`,
 * `/api/taxonomies/tags/<slug>`, …), and Next decodes `%2F`, so `..%2F..%2Fx`
 * arrives as `../../x`. Creates slugify first; reads, updates, image writes and
 * deletes take the slug as given, and the delete path hands the directory to a
 * recursive `rm`.
 *
 * It carries `code: "ENOENT"` on purpose: such a slug names nothing, so the
 * callers that already turn a missing file into "not found"
 * (`readContentFileOrNull`, the curation error mapping, the routes' 404s)
 * answer it the same way, and a refused slug can't be told apart from an
 * absent one.
 */
export class InvalidSlugError extends Error {
  readonly code = "ENOENT";
  constructor(readonly slug: string) {
    super(`Not a valid content slug: ${JSON.stringify(slug)}`);
    this.name = "InvalidSlugError";
  }
}


/**
 * `base/slug`, or an `InvalidSlugError` when the slug is not one segment or
 * the result would leave `base`. The containment check is belt and braces
 * behind the shape check (an absolute path, say, fails both).
 */
function slugPath(base: string, slug: string): string {
  if (!isContentSlug(slug)) throw new InvalidSlugError(slug);
  const resolved = resolve(base, slug);
  if (!resolved.startsWith(base + sep)) throw new InvalidSlugError(slug);
  return resolved;
}

/**
 * Get the directory for a specific content item
 */
export function getContentItemDirectory(
  config: ContentTypeConfig,
  slug: string,
  contentDirectory?: string,
): string {
  return slugPath(getDataDirectory(config, contentDirectory), slug);
}

/**
 * Get the full path to a content data file
 */
export function getContentFilePath(
  config: ContentTypeConfig,
  slug: string,
  contentDirectory?: string,
): string {
  return join(
    getContentItemDirectory(config, slug, contentDirectory),
    config.dataFilename,
  );
}

/**
 * Get the uploads directory for a content type/slug
 */
export function getUploadsDirectory(
  /*
   * Only `uploadsDirectory` and `contentType` are read, and neither depends on
   * the data generic — but naming the whole `ContentTypeConfig` pinned it to
   * the *default* instantiation, so passing a real typed config
   * (`ContentTypeConfig<Project, …>`) was a type error. Narrowing to what is
   * actually used makes the function usable from the collections it is for.
   */
  config: Pick<ContentTypeConfig, "uploadsDirectory" | "contentType">,
  slug: string,
  contentDirectory?: string,
): string {
  return join(
    getUploadsBaseDirectory(config, slug, contentDirectory),
    "uploads",
  );
}

/**
 * The directory every item's uploads of one type sit under: the declared
 * `uploadsDirectory`, else `uploads/<contentType>`.
 */
export function getTypeUploadsDirectory(
  config: Pick<ContentTypeConfig, "uploadsDirectory" | "contentType">,
  contentDirectory?: string,
): string {
  const baseDir = contentDirectory || getContentDirectory();
  return config.uploadsDirectory
    ? resolve(baseDir, config.uploadsDirectory)
    : resolve(baseDir, "uploads", config.contentType);
}

/**
 * Get the base uploads directory for a content type/slug (parent of uploads)
 */
export function getUploadsBaseDirectory(
  config: Pick<ContentTypeConfig, "uploadsDirectory" | "contentType">,
  slug: string,
  contentDirectory?: string,
): string {
  return slugPath(getTypeUploadsDirectory(config, contentDirectory), slug);
}

/**
 * Get the full path to an uploaded file
 */
export function getUploadFilePath(
  config: ContentTypeConfig,
  slug: string,
  filename: string,
  contentDirectory?: string,
): string {
  return join(getUploadsDirectory(config, slug, contentDirectory), filename);
}

/*
 * A record is a file, or a row of the database the site keeps its records in
 * (`store/records.ts`). The functions from here to `renameContentDirectory`
 * are the only ones that know which.
 */

/** A record as it is stored, whatever its version; `ENOENT` where there is none. */
export async function readStoredRecord(
  config: Pick<ContentTypeConfig, "dataDirectory" | "dataFilename">,
  slug: string,
  contentDirectory: string = getContentDirectory(),
): Promise<unknown> {
  const path = getContentFilePath(
    config as ContentTypeConfig,
    slug,
    contentDirectory,
  );
  const store = recordsOf(contentDirectory);
  if (!store) return readJson(path, "utf-8");
  const space = recordSpace(config);
  const stored = await readRecord(store, contentDirectory, space, slug);
  if (stored === undefined) {
    throw Object.assign(new Error(`ENOENT: no record ${space}/${slug}`), {
      code: "ENOENT",
    });
  }
  return JSON.parse(stored);
}

/** Whether anything is stored at `slug`, readable or not. */
export async function hasStoredRecord(
  config: ContentTypeConfig,
  slug: string,
  contentDirectory: string = getContentDirectory(),
): Promise<boolean> {
  const itemDirectory = getContentItemDirectory(config, slug, contentDirectory);
  const store = recordsOf(contentDirectory);
  return store
    ? (await readRecord(store, contentDirectory, recordSpace(config), slug)) !==
        undefined
    : exists(itemDirectory);
}

/** Whether a type has ever had an item. */
export async function hasStoredRecords(
  config: ContentTypeConfig,
  contentDirectory: string = getContentDirectory(),
): Promise<boolean> {
  return recordsOf(contentDirectory)
    ? (await storedSlugs(config, contentDirectory)) !== undefined
    : exists(getDataDirectory(config, contentDirectory));
}

/** Every slug of a type; `undefined` where it has never had an item. */
export async function storedSlugs(
  config: ContentTypeConfig,
  contentDirectory: string = getContentDirectory(),
): Promise<string[] | undefined> {
  const store = recordsOf(contentDirectory);
  if (store) {
    const ids = await recordIds(store, contentDirectory, recordSpace(config));
    return ids.length > 0 ? ids : undefined;
  }
  return readdir(getDataDirectory(config, contentDirectory)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    },
  );
}

/**
 * Write content data to the filesystem — atomically (epic 34, D8): a temp
 * file renamed over the data file, the same bytes `outputJSON` wrote.
 *
 * Every write of a record goes through here, so here is where it gets its
 * version (`schema.ts`) and where one is never written over a newer shape.
 */
export async function writeContentToFilesystem<TData>(
  config: ContentTypeConfig<TData>,
  slug: string,
  data: TData,
  contentDirectory?: string,
): Promise<string> {
  const baseDir = contentDirectory || getContentDirectory();
  const itemDirectory = getContentItemDirectory(
    config as ContentTypeConfig,
    slug,
    contentDirectory,
  );
  await assertWritable(config as ContentTypeConfig, slug, contentDirectory);
  const record = recordToStore(config, slug, data);
  const store = recordsOf(baseDir);
  if (store) await writeRecord(store, baseDir, recordSpace(config), slug, record);
  else {
    await writeJsonAtomic(join(itemDirectory, config.dataFilename), record, {
      spaces: 2,
    });
  }
  return relative(baseDir, join(itemDirectory, config.dataFilename));
}

/**
 * Throw `NewerRecordError` when newer code wrote what is stored at `slug`.
 * Nothing there, or nothing readable, is no reason to refuse. A write checks
 * this before it touches anything, uploads and a rename included.
 */
export async function assertWritable(
  config: ContentTypeConfig,
  slug: string,
  contentDirectory?: string,
): Promise<void> {
  const stored = await readStoredRecord(config, slug, contentDirectory).catch(
    () => undefined,
  );
  if (isNewerRecord(config, stored)) {
    throw new NewerRecordError(config.contentType, slug);
  }
}

/**
 * Read content data from the filesystem, in the shape this code knows: every
 * read of a record goes through here, so an older one is upgraded for all of
 * them (`schema.ts`).
 */
export async function readContentFromFilesystem<TData>(
  config: ContentTypeConfig<TData>,
  slug: string,
  contentDirectory?: string,
): Promise<TData> {
  const stored = await readStoredRecord(config, slug, contentDirectory);
  return upgradeRecord(config, slug, stored as TData);
}

/**
 * Delete content data from the filesystem
 */
export async function deleteContentFromFilesystem(
  config: ContentTypeConfig,
  slug: string,
  contentDirectory?: string,
): Promise<string[]> {
  const baseDir = contentDirectory || getContentDirectory();
  const paths: string[] = [];

  const itemDirectory = getContentItemDirectory(config, slug, contentDirectory);
  if (await hasStoredRecord(config, slug, baseDir)) {
    paths.push(relative(baseDir, itemDirectory));
    const store = recordsOf(baseDir);
    if (store) await writeRecord(store, baseDir, recordSpace(config), slug, null);
    else await removeFolder(itemDirectory);
  }

  // Also remove uploads directory if it exists
  const uploadsBase = getUploadsBaseDirectory(config, slug, contentDirectory);
  if (await exists(uploadsBase)) {
    paths.push(relative(baseDir, uploadsBase));
    await removeFolder(uploadsBase);
  }

  return paths;
}

/**
 * Rename content directory when slug changes
 */
export async function renameContentDirectory(
  config: ContentTypeConfig,
  oldSlug: string,
  newSlug: string,
  contentDirectory?: string,
): Promise<string[]> {
  const baseDir = contentDirectory || getContentDirectory();
  const paths: string[] = [];

  const oldDir = getContentItemDirectory(config, oldSlug, contentDirectory);
  const newDir = getContentItemDirectory(config, newSlug, contentDirectory);

  if (await hasStoredRecord(config, oldSlug, baseDir)) {
    paths.push(relative(baseDir, oldDir));
    paths.push(relative(baseDir, newDir));
    const store = recordsOf(baseDir);
    if (store) {
      const space = recordSpace(config);
      const record = await readStoredRecord(config, oldSlug, baseDir);
      await writeRecord(store, baseDir, space, oldSlug, null);
      await writeRecord(store, baseDir, space, newSlug, record);
    } else {
      await beforeMove(oldDir, newDir);
      await rename(oldDir, newDir);
    }
  }

  // Also rename uploads directory if it exists
  const oldUploadsDir = getUploadsDirectory(config, oldSlug, contentDirectory);
  const newUploadsDir = getUploadsDirectory(config, newSlug, contentDirectory);
  if (await exists(oldUploadsDir)) {
    paths.push(relative(baseDir, oldUploadsDir));
    paths.push(relative(baseDir, newUploadsDir));
    await beforeMove(oldUploadsDir, newUploadsDir);
    await ensureDir(resolve(newUploadsDir, ".."));
    await rename(oldUploadsDir, newUploadsDir);
  }

  return paths;
}

/**
 * Get upload info from form data. `uploadFetch` is the write's (47b): it
 * rides on an import's `FileUploadData`, so whichever upload processor runs
 * hands it to `writeUploadFile`.
 */
export async function getUploadInfo(
  {
    file,
    clearFile,
    fileImportUrl,
    existingFile,
    accept,
    maxBytes,
  }: {
    file?: File;
    clearFile?: boolean;
    fileImportUrl?: string;
    existingFile?: string;
    accept?: UploadAccept;
    maxBytes?: number;
  },
  uploadFetch?: UploadFetch,
): Promise<FileUploadData | undefined> {
  if (file && file.size !== 0) {
    return { fileName: file.name, file };
  }
  if (clearFile) {
    return undefined;
  }
  if (fileImportUrl) {
    /* 47h: not a URL is the form's plain refusal, not a TypeError. */
    if (!URL.canParse(fileImportUrl)) {
      throw new UploadImportError(
        `${fileImportUrl} is not a web address; nothing was saved.`,
        fileImportUrl,
      );
    }
    const url = new URL(fileImportUrl);
    const basenameWithoutParams = parse(url.pathname).base;
    return {
      fileName: basenameWithoutParams,
      fileImportUrl,
      ...(uploadFetch ? { uploadFetch } : {}),
      ...(accept ? { accept } : {}),
      ...(maxBytes !== undefined ? { maxBytes } : {}),
    };
  }
  if (existingFile) {
    return { fileName: existingFile };
  }
}

/** How long an upload's `fileImportUrl` download may take, body included. */
export const UPLOAD_FETCH_TIMEOUT_MS = 60_000;

/**
 * The most an upload's `fileImportUrl` may answer unless its spec says
 * (47h): 15 MB, the recipe editor's image cap (`MAX_IMAGE_BYTES`).
 */
export const UPLOAD_IMPORT_MAX_BYTES = 15 * 1024 * 1024;

/** A picture's file name, for a server that labels nothing (as the recipe importer). */
const IMAGE_FILE =
  /\.(?:jpe?g|png|gif|webp|avif|svg|bmp|tiff?|heic|heif|ico)$/i;

/** `13.4 MB`, `3 KB`, `512 bytes`. */
function megabytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

/**
 * Whether `response` may be stored for `accept` (47h): an image is
 * `image/*`, or an unlabelled (or `application/octet-stream`) body at a URL
 * whose path names an image file — the recipe importer's rule. Fails
 * closed: an HTML page saved as a project's picture is refused.
 */
function acceptable(
  response: Response,
  url: string,
  accept: UploadAccept | undefined,
): string | undefined {
  if (!accept) return undefined;
  const type = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (type.startsWith("image/")) return undefined;
  if (type === "" || type === "application/octet-stream") {
    try {
      if (IMAGE_FILE.test(new URL(url).pathname)) return undefined;
    } catch {
      /* Refused below. */
    }
  }
  return `${url} is not an image (content-type ${type || "missing"}); nothing was saved.`;
}

/** Thrown inside the body's stream when it passes the cap. */
class OverCapError extends Error {}

/**
 * The body, counted as it streams (47h): it fails — so the atomic write
 * leaves nothing — the moment it passes `maxBytes`, whatever the response's
 * `content-length` said. A web transform, so the body's own failure (the
 * deadline, a reset) still reaches the write.
 */
function capped(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): ReadableStream<Uint8Array> {
  let total = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxBytes) {
          controller.error(new OverCapError(`over ${megabytes(maxBytes)}`));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

/**
 * Write an uploaded file to the filesystem — atomically (epic 34, D8), so a
 * failed or interrupted download leaves the previous file, not a torn one.
 */
export async function writeUploadFile(
  config: ContentTypeConfig,
  slug: string,
  uploadData: FileUploadData,
  contentDirectory?: string,
): Promise<void> {
  const { fileName, file, fileImportUrl } = uploadData;

  if (!file && !fileImportUrl) {
    return;
  }

  const resultPath = getUploadFilePath(
    config,
    slug,
    fileName,
    contentDirectory,
  );

  if (file) {
    await writeStreamAtomic(
      resultPath,
      Readable.fromWeb(file.stream() as ReadableStream),
    );
  } else if (fileImportUrl) {
    const maxBytes = uploadData.maxBytes ?? UPLOAD_IMPORT_MAX_BYTES;
    const response = await fetchUploadImport(
      fileImportUrl,
      uploadData.uploadFetch,
      { accept: uploadData.accept, maxBytes },
    );
    /*
     * No body writes an empty file, as the stream opened up front used to.
     * A body that fails after the headers (the deadline, a reset, the cap)
     * is the download's failure too, and says so on the form; the atomic
     * write leaves nothing behind. Streamed through the count, never
     * buffered whole.
     */
    try {
      await writeStreamAtomic(
        resultPath,
        response.body
          ? Readable.fromWeb(
              capped(response.body as ReadableStream<Uint8Array>, maxBytes),
            )
          : undefined,
      );
    } catch (error) {
      if (error instanceof OverCapError) {
        throw new UploadImportError(
          `${fileImportUrl} is ${error.message}, more than an import takes; nothing was saved.`,
          fileImportUrl,
          { cause: error },
        );
      }
      throw new UploadImportError(
        `Could not download ${fileImportUrl}: ${reasonOf(error)}.`,
        fileImportUrl,
        { cause: error },
      );
    }
  }
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * An upload's `fileImportUrl`, downloaded through the write's `uploadFetch`
 * (47b) — never plain `fetch`, which followed redirects anywhere, checked no
 * host and wrote a 404 page as the image. Throws `UploadImportError`, and
 * nothing is written: with no fetcher (the import is refused, failing
 * closed), when the fetcher throws (a guard's refusal keeps its own
 * message), and for an answer that is not a success.
 */
async function fetchUploadImport(
  url: string,
  uploadFetch: UploadFetch | undefined,
  { accept, maxBytes }: { accept?: UploadAccept; maxBytes: number },
): Promise<Response> {
  if (!uploadFetch) {
    throw new UploadImportError(
      `This editor does not import files from a URL; upload the file instead.`,
      url,
    );
  }
  let response: Response;
  try {
    /*
     * Bounded: this runs inside the write lock, whose heartbeat would keep a
     * hung download's lock fresh forever.
     */
    response = await uploadFetch(url, {
      signal: AbortSignal.timeout(UPLOAD_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof UploadImportError) throw error;
    throw new UploadImportError(
      `Could not download ${url}: ${reasonOf(error)}.`,
      url,
      { cause: error },
    );
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const status = [response.status, response.statusText]
      .filter(Boolean)
      .join(" ");
    throw new UploadImportError(
      `${url} answered ${status}, not the file; nothing was saved.`,
      url,
    );
  }
  /* 47h: the type and the declared size, refused before the body is read. */
  const refusal = acceptable(response, url, accept);
  const declared = Number(response.headers.get("content-length") ?? NaN);
  const tooBig = Number.isFinite(declared) && declared > maxBytes;
  if (refusal || tooBig) {
    await response.body?.cancel().catch(() => {});
    throw new UploadImportError(
      refusal ??
        `${url} is ${megabytes(declared)}, more than an import takes (${megabytes(maxBytes)}); nothing was saved.`,
      url,
    );
  }
  return response;
}

/**
 * Remove an old upload file
 */
export async function removeUploadFile(
  config: ContentTypeConfig,
  slug: string,
  filename: string,
  contentDirectory?: string,
): Promise<void> {
  const uploadFilePath = getUploadFilePath(
    config,
    slug,
    filename,
    contentDirectory,
  );
  if (await exists(uploadFilePath)) {
    await beforeWrite(uploadFilePath);
    await rm(uploadFilePath);
  }
}

/**
 * Process upload changes - writes new files and removes old ones.
 *
 * The new file first, then the old one's removal (47b): a refused or failed
 * import (`UploadImportError`) used to find the existing file already
 * deleted, leaving the working tree dirty with no commit to explain it. Same
 * name as before: the atomic write replaced it, so there is nothing to
 * remove.
 */
export async function processUploadChanges(
  config: ContentTypeConfig,
  slug: string,
  uploadData: FileUploadData | undefined,
  existingFile: string | undefined,
  contentDirectory?: string,
): Promise<string[]> {
  const baseDir = contentDirectory || getContentDirectory();
  const paths: string[] = [];

  const replacesExisting =
    existingFile !== undefined &&
    (uploadData === undefined ||
      Boolean(uploadData.file) ||
      Boolean(uploadData.fileImportUrl));
  const existingPath =
    existingFile === undefined
      ? undefined
      : getUploadFilePath(config, slug, existingFile, contentDirectory);
  if (replacesExisting && existingPath) {
    paths.push(relative(baseDir, existingPath));
  }

  // Write new file if provided
  let newPath: string | undefined;
  if (uploadData) {
    newPath = getUploadFilePath(
      config,
      slug,
      uploadData.fileName,
      contentDirectory,
    );
    paths.push(relative(baseDir, newPath));
    await writeUploadFile(config, slug, uploadData, contentDirectory);
  }

  // Then delete the file it replaced
  if (replacesExisting && existingFile !== undefined && existingPath !== newPath) {
    await removeUploadFile(config, slug, existingFile, contentDirectory);
  }

  return paths;
}

/* Moved to the pure `slugShape.ts`; still importable from here. */
export { isContentSlug };
