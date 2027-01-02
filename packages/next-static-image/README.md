# @discontent/next-static-image

A Next.js utility that solves a gap in the static export workflow: Next.js cannot optimize dynamically-referenced local images at build time the way it can with statically-imported images. This package fills that gap by pre-processing images with `sharp` at render/build time, generating responsive WebP variants and returning standard `getImageProps`-compatible props.

## How It Works

1. At render time, `getStaticImageProps` receives the source image path and an output directory.
2. It enqueues resizes at each responsive width, converting each variant to WebP with a configurable quality.
3. Resized files are written to the local output directory, upright and never enlarged. Each one's modification time is set from its source's, so it is made again only when the source changes or `MAKER_VERSION` (`src/resizeImage.ts`) is raised.
4. It waits for every file, so a static export publishes none that is missing. A server can have them made behind its pages instead (below).
5. It returns the standard Next.js `getImageProps` result with the loader pointing at the generated files — no changes needed at the call site compared to using the built-in Next.js image optimization.

## API

### `getStaticImageProps(transform, imageProps)`

Main entry point for images that need local transformation.

```ts
const { props } = await getStaticImageProps(
  {
    srcPath: "/absolute/path/to/source/image.jpg",
    localOutputDirectory: "./public/image",
  },
  {
    src: "/relative/url/for/image.jpg",
    alt: "Description",
    sizes: "(max-width: 768px) 100vw, 50vw",
  },
);
```

`everyPhotoWidth` in the first argument is for a site whose host counts files: a copy wider than it is made only of a photo wider than the copy before it. Nothing looks different, since a photo is never enlarged.

Returns `StaticImageProps` containing `props` ready to spread onto a `<img>` element.

### Copies made behind the pages

For a server that can make a copy when a browser asks for it. Once it calls `makeCopiesBehind({ run, onReadableChange })` (`src/copyQueue`), `getStaticImageProps` in that process no longer waits: it returns the same props, and queues the copies that are missing.

- `getPhotoCopy(transform, { src, file })`: the photo route calls it before it serves a file. A copy that is missing, or of an older photo, is made then, ahead of the queue. A name or width no page uses makes nothing.
- `queuePhotoCopies(transform, { src, sizes })`: queues the widths a photo shown at `sizes` will need, for a photo that was just saved.
- The queue makes narrow copies first, one at a time (two on 8 cores or more), and always leaves one of the four threads `sharp` shares with the file system.
- A file that is no picture throws, as it does when pages wait. A photo that turns out damaged throws from then on, `onReadableChange` says so, and it is tried again after ten minutes or when the file changes.

Off by default. Never turn it on in a build, or in an app whose photos are plain files.

### `getShareImage({ srcPath, localOutputDirectory, src })`

From `src/shareImage`: the one picture a shared link shows (Open Graph), a JPEG of 1200×630, upright, cropped to fit and never enlarged. Written beside the photo's WebP variants and remade when the photo changes. Returns its site-relative `src`, `width` and `height`.

### `getPureStaticImageProps(imageProps)` / `pureLoader`

For cases where transformation is skipped (e.g. during development or for already-optimized images). `pureLoader` is a Next.js-compatible image loader that constructs responsive URLs without running `sharp`.

## Dependencies

`sharp` comes with this package. `next` is a peer dependency, so the site brings its own.

## Part of [Discontent](https://github.com/rogermparent/discontent)
