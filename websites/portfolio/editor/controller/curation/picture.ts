/**
 * A picture from this machine, checked before it goes on a public site.
 *
 * The path comes from whoever calls the tool, and the file ends up published.
 * So it is opened as a picture and its format read from what is in it, never
 * from its name: a key or a document renamed `.png` is refused. An SVG is a
 * document that can carry a script, and is refused too.
 *
 * What is stored is a copy without the camera's own notes, which on a phone's
 * photo include where it was taken. The turn they describe is applied first.
 */
import path from "node:path";
import { stat } from "node:fs/promises";
import { fromCaller } from "@discontent/content-tools/target";
import { ToolError } from "@discontent/content-tools/errors";
import sharp from "sharp";

/** The engine's cap for a picture brought in by address. */
const MAX_BYTES = 15 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
  avif: "avif",
  gif: "gif",
};

const refuse = (message: string) =>
  new ToolError("validation", `Nothing was saved: ${message}`);

export async function readPicture(typed: string): Promise<File> {
  const file = fromCaller(typed);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw refuse("there is no file at that path.");
  if (info.size > MAX_BYTES) throw refuse("the picture is over 15 MB.");

  const notAPicture = refuse(
    "that file isn't a JPEG, PNG, WebP, AVIF or GIF picture.",
  );
  let bytes: Buffer;
  let extension: string | undefined;
  try {
    const picture = sharp(file, { animated: true });
    const { format, compression, pages = 1 } = await picture.metadata();
    extension =
      format === "heif"
        ? compression === "av1"
          ? "avif"
          : undefined
        : EXTENSIONS[format];
    if (!extension) throw notAPicture;
    /* "As the camera held it". A moving picture has no such note, and can't
     * be turned. */
    if (pages === 1) picture.autoOrient();
    if (extension === "jpg") picture.jpeg({ quality: 92 });
    bytes = await picture.toBuffer();
  } catch {
    throw notAPicture;
  }
  const stem =
    path
      .parse(file)
      .name.replace(/[^\w-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100) || "picture";
  return new File([new Uint8Array(bytes)], `${stem}.${extension}`);
}
