# Sharing into the installed app

> **Durable doc**: what happens when the editor is picked in a phone's share
> sheet, with a link, some words or a photo.

The app has to be installed from Chrome (or Edge); an iPhone doesn't list web
apps in its share sheet.

| Shared                      | Opens                                                  |
| --------------------------- | ------------------------------------------------------ |
| a link                      | the import, with the link filled in                    |
| words with no link          | the import, with the words in Text (or shown)          |
| one to four photos          | the import on **Photo**, with the photos in page order |
| a page with a picture of it | the page's link: it says more than the picture         |

Nothing is read until Import is pressed.

## How a photo gets there

The manifest asks for a form (`POST /share`, `multipart/form-data`), the only
way a browser hands over a file. The service worker answers it on the device
(`public/sw-share.js`):

- **A link or words** go on to `GET /share?…`, as an installed copy with the old
  manifest still opens by itself. The editor answers that, or, out of reach, the
  worker keeps it (`away-changes.md`).
- **Photos** are written in a cache of their own (`shared-photos-v1`), and
  `/new-recipe?photos=<id>` opened. The page reads them there
  (`src/pwa/sharedPhotos.ts`) and puts them in Photo, as if they had been picked.

So a photo doesn't leave the device before Import.

## When it waits

A photo shared and not imported is kept for a week, five shares at most, and
offered the next time **New recipe** is opened: "A photo you shared on Fri 25 Dec
is waiting on this device." With the editor out of reach the import can't open,
so this is also how a photo shared away from home is found again.

It goes once its import has started, on Remove, on signing out, and by age. The
worker's own caches are cleared at a sign-in, and a share may be what asks for
the sign-in; that is why this one isn't among them.

## When it can't

- **No model that reads photos**: the page says so, and the photo waits.
- **No room, or no worker yet** (the first minutes after installing): the import
  opens on Photo and says that the photo didn't get here. The server never reads
  a photo from `/share`, since nobody has signed in there.

## Not done

- A photo shared as the picture of a recipe that is in the app already.
- Desktop Chrome may hand a share to a window that is open (`focus-existing`)
  without its photo; not tried.
