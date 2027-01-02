"use client";
/* eslint-disable @next/next/no-img-element */

import { useState, type ComponentProps, type ReactNode } from "react";
import { getImageProps } from "next/image";
import { pureLoader } from "@discontent/next-static-image/src/Pure";
import { RECIPE_PHOTO } from "../View/Body";

/*
 * 72a: a photo by its address alone. On the server a photo's sizes are made as
 * it is drawn; here they are only asked for, and the worker answers with a
 * copy it kept or, for the editor, the public site's nearest size
 * (`sw-away.js`).
 */

/** The widest copy the public site has of every photo (`imageSizes.mjs`). */
const WIDEST = Number(process.env.NEXT_PUBLIC_EVERY_PHOTO_WIDTH) || Infinity;

const loader: typeof pureLoader = (photo) =>
  pureLoader({ ...photo, width: Math.min(photo.width, WIDEST) });

const UPLOADS = {
  recipe: "uploads/recipe",
  plan: "uploads/group",
  term: "uploads/tag-term",
} as const;

type PhotoProps = {
  of: keyof typeof UPLOADS;
  slug: string;
  image: string;
  alt: string;
  width: number;
  height: number;
  sizes?: string;
  className?: string;
  loading?: "eager" | "lazy";
};

export function photoProps({
  of,
  slug,
  image,
  ...rest
}: PhotoProps): ComponentProps<"img"> {
  return getImageProps({
    loader,
    src: `/${UPLOADS[of]}/${slug}/uploads/${image}`,
    ...rest,
  }).props;
}

export function AwayPhoto({
  fallback,
  ...photo
}: PhotoProps & { fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <img
      {...photoProps(photo)}
      alt={photo.alt}
      onError={() => setFailed(true)}
    />
  );
}

/** The recipe page's own photo; none once it could not be had. */
export function useRecipePhoto(
  slug: string,
  name: string,
  image: string | undefined,
): ComponentProps<"img"> | undefined {
  const [failed, setFailed] = useState(false);
  if (!image || failed) return undefined;
  return {
    ...photoProps({
      of: "recipe",
      slug,
      image,
      alt: `Photo of ${name}`,
      ...RECIPE_PHOTO,
    }),
    onError: () => setFailed(true),
  };
}
