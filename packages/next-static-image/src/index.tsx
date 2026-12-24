import { ImageLoaderProps, ImageProps, getImageProps } from "next/image";
import { join, parse, posix } from "path";
import { ImgProps } from "next/dist/shared/lib/get-img-props";
import { queuePossibleImageResize } from "./resizeImage";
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

export async function getStaticImageProps(
  { srcPath, localOutputDirectory }: LocalTransformProps,
  imagePropsArgs: ImageProps & { src: string },
): Promise<StaticImageProps> {
  const { src } = imagePropsArgs;

  const { mtime } = await stat(srcPath);

  const resultDirectory = join(localOutputDirectory, src);
  /* By path: Next asks for the widest twice, for `srcset` and for `src`. */
  const promisedResizedImages = new Map<string, Promise<void>>();

  function loader({ src, width, quality = 75 }: ImageLoaderProps) {
    const { name } = parse(src);
    const resultFilename = `${name}-w${width}q${quality}.webp`;
    const resultPath = join(resultDirectory, resultFilename);

    if (!promisedResizedImages.has(resultPath)) {
      promisedResizedImages.set(
        resultPath,
        queuePossibleImageResize({
          srcPath,
          srcMtime: mtime,
          width,
          quality,
          resultPath,
        }),
      );
    }

    const resultSrc = posix.join(
      "/image",
      encodeURI(src),
      encodeURI(resultFilename),
    );

    return resultSrc;
  }

  const imageProps = getImageProps({ loader, ...imagePropsArgs });

  await Promise.all(promisedResizedImages.values());

  return imageProps;
}
