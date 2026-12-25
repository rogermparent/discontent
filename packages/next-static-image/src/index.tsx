import { ImageLoaderProps, ImageProps, getImageProps } from "next/image";
import { join, parse, posix } from "path";
import { ImgProps } from "next/dist/shared/lib/get-img-props";
import {
  assertReadable,
  copiesAreBehind,
  queueCopy,
  type PhotoCopy,
} from "./copyQueue";
import { isFinished, queuePossibleImageResize } from "./resizeImage";
import { stat } from "fs-extra";

export interface LocalTransformProps {
  srcPath: string;
  localOutputDirectory: string;
}

export interface StaticImageProps {
  props: ImgProps;
}

export interface TransformedStaticImageProps {
  slug: string;
  image: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  loading?: ImageProps["loading"];
  sizes?: ImageProps["sizes"];
}

const DEFAULT_QUALITY = 75;

const copyFilename = (src: string, width: number, quality: number) =>
  `${parse(src).name}-w${width}q${quality}.webp`;

/** Those of `copies` that are not made yet, or were of an older photo. */
async function unfinished(copies: PhotoCopy[], srcMtime: Date) {
  const finished = await Promise.all(
    copies.map(({ resultPath }) => isFinished(resultPath, srcMtime)),
  );
  return copies.filter((_, index) => !finished[index]);
}

/**
 * The props of an `<img>` of a photo's copies, making the ones that are
 * missing. It waits until every one is there, unless the server makes copies
 * behind its pages (`makeCopiesBehind`): then the missing ones are queued, and
 * a browser that asks for one first gets it from `getPhotoCopy`.
 */
export async function getStaticImageProps(
  { srcPath, localOutputDirectory }: LocalTransformProps,
  imagePropsArgs: ImageProps & { src: string },
): Promise<StaticImageProps> {
  const { src } = imagePropsArgs;

  const { mtime } = await stat(srcPath);

  const resultDirectory = join(localOutputDirectory, src);
  /* By path: Next asks for the widest twice, for `srcset` and for `src`. */
  const copies = new Map<string, PhotoCopy>();

  function loader({ src, width, quality = DEFAULT_QUALITY }: ImageLoaderProps) {
    const resultFilename = copyFilename(src, width, quality);
    const resultPath = join(resultDirectory, resultFilename);
    copies.set(resultPath, { srcPath, resultPath, width, quality });

    const resultSrc = posix.join(
      "/image",
      encodeURI(src),
      encodeURI(resultFilename),
    );

    return resultSrc;
  }

  const imageProps = getImageProps({ loader, ...imagePropsArgs });

  if (copiesAreBehind()) {
    const missing = await unfinished([...copies.values()], mtime);
    if (missing.length > 0) {
      await assertReadable(missing[0], mtime);
      for (const copy of missing) void queueCopy(copy);
    }
  } else {
    await Promise.all(
      [...copies.values()].map((copy) =>
        queuePossibleImageResize({ ...copy, srcMtime: mtime }),
      ),
    );
  }

  return imageProps;
}

/** The widths Next would offer a browser for an image with these `sizes`. */
function widthsFor(sizes: string): number[] {
  const { props } = getImageProps({
    src: "/photo",
    alt: "",
    width: 1,
    height: 1,
    sizes,
    loader: ({ src }) => src,
  });
  /* From the answer: in development Next also tries the loader out. */
  return [...(props.srcSet ?? "").matchAll(/ (\d+)w/g)].map(([, width]) =>
    Number(width),
  );
}

/**
 * Queues the copies a photo shown at `sizes` will be asked for, before a page
 * does. Nothing where pages wait for their copies: they make their own.
 */
export async function queuePhotoCopies(
  { srcPath, localOutputDirectory }: LocalTransformProps,
  { src, sizes }: { src: string; sizes: string },
): Promise<void> {
  if (!copiesAreBehind()) return;
  const { mtime } = await stat(srcPath);
  const copies = widthsFor(sizes).map((width) => ({
    srcPath,
    width,
    quality: DEFAULT_QUALITY,
    resultPath: join(
      localOutputDirectory,
      src,
      copyFilename(src, width, DEFAULT_QUALITY),
    ),
  }));
  for (const copy of await unfinished(copies, mtime)) void queueCopy(copy);
}

const COPY = /-w(\d+)q(\d+)\.webp$/;

/**
 * Has the copy a browser asked for made now, ahead of the queue, when it is
 * missing or of an older photo. `file` is its name in the photo's folder; a
 * name or width no page would use makes nothing. The caller then serves
 * whatever is there: with the photo itself gone, that is the copy made of it.
 */
export async function getPhotoCopy(
  { srcPath, localOutputDirectory }: LocalTransformProps,
  { src, file }: { src: string; file: string },
): Promise<void> {
  if (!copiesAreBehind()) return;
  const [, width, quality] = (COPY.exec(file) ?? []).map(Number);
  if (
    !width ||
    quality !== DEFAULT_QUALITY ||
    file !== copyFilename(src, width, quality) ||
    /* No `vw` in it: every width there is. */
    !widthsFor("1px").includes(width)
  ) {
    return;
  }
  const photo = await stat(srcPath).catch(() => undefined);
  if (!photo?.isFile()) return;
  const resultPath = join(localOutputDirectory, src, file);
  if (await isFinished(resultPath, photo.mtime)) return;
  await queueCopy({ srcPath, resultPath, width, quality }, { urgent: true });
}
