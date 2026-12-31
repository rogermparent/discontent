# @discontent/auth

Password sign-in for a Discontent editor, built on [Better Auth](https://www.better-auth.com). The recipe, portfolio and articles editors use it, and so does the todo app. It isn't on npm.

- **Users are files.** Each one is `<content>/users/<email>`, a JSON file with a bcrypt hash. Signing in only ever reads it. There is no open sign-up: someone is added with an editor's `create-user` script, or by a one-time link.
- **Sessions stay out of the content.** They live in an LMDB store in a folder you choose, so they are never committed or synced with the content.
- **It works on any address.** Sign-in stays on the host the person typed, such as `localhost`, a LAN address or a name on your network. There is no base URL to set, and setting `BETTER_AUTH_URL` would tie it to one host.
- **Guessing is slow.** Tries are limited per account and over the whole editor. There is also a limit per address, but a visitor can fake theirs, so don't count on that one.
- **One-time links and API tokens.** An invite link is good for seven days and a password reset for one, and each opens once. An API token can be read-only. Only a hash of either is kept.
- **"Remember this device"** keeps a session for 90 days from its last use. Without it, the cookie ends with the browser session, and the session itself after a day.

Cookies are not marked `Secure`, because these editors are often opened over plain HTTP on a home network. Put HTTPS in front of an editor that can be reached from anywhere else.

## Setting it up

Set `AUTH_SECRET` (or `BETTER_AUTH_SECRET`) in the environment, for example with `openssl rand -base64 32`. Then make the editor's `auth` module:

```ts
import { resolve } from "node:path";
import { createEditorAuth, type EditorAuth } from "@discontent/auth/config";
import { createNextAuthHelpers } from "@discontent/auth/next";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { getSettingsDirectory } from "@discontent/cms/settings";

const cookiePrefix = "my-editor"; // one per editor, since cookies ignore ports
const usersDirectory = () => resolve(getContentDirectory(), "users");

let editorAuth: EditorAuth | undefined;

export const { auth, redirectToLogin, signInWithPassword, signOut } =
  createNextAuthHelpers({
    getAuth: () =>
      (editorAuth ??= createEditorAuth({
        cookiePrefix,
        usersDirectory,
        storageDirectory: resolve(getSettingsDirectory(), "auth"),
      })),
    usersDirectory,
    cookiePrefix,
  });
```

`await auth()` gives the signed-in person or `null`. Call it in every page and server action that needs an owner, because a server action can be reached by anyone who can reach the site.

The form's action has to be a server action of your own, so wrap `signInWithPassword` in a file that starts with `"use server"`. The portfolio's [`authActions.ts`](../../websites/portfolio/editor/src/app/authActions.ts) is a short example.

## What's in it

| Module            | What it holds                                                                                                              |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `config`          | `createEditorAuth`, the Better Auth setup and its limits                                                                   |
| `next`            | `createNextAuthHelpers`: `auth`, `redirectToLogin`, `signInWithPassword`, `startSignIn`, `signOut` and `signOutEverywhere` |
| `LoginForm`       | The sign-in form, which works before the page's scripts have loaded                                                        |
| `userFiles`       | Reading the user files                                                                                                     |
| `password`        | Hashing and checking with bcrypt                                                                                           |
| `users`           | Writing the user files, and making, checking and revoking API tokens                                                       |
| `links`           | One-time links that invite someone or reset a password                                                                     |
| `AccountLinkForm` | The page such a link opens                                                                                                 |
| `storage`         | The LMDB store for sessions and limits                                                                                     |
| `limits`          | The per-account and whole-editor limits                                                                                    |
| `origin`          | `isSameOriginRequest`, for API routes that accept the session cookie                                                       |
| `redirect`        | `safeRedirectPath`, which only ever answers with a path on this host                                                       |
| `request`         | The address the person is really using, read from the request                                                              |

## Part of [Discontent](https://github.com/rogermparent/discontent)
