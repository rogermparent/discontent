# Discontent

Discontent is a toolkit for websites that come with their own editor. You write in an app made for your kind of content, and it builds a fast static site that you can host anywhere. Your content stays in plain files in a folder you own, and each save can be a git commit.

The best example is a recipe book.

## The recipe editor

<img alt="A recipe in the editor: ingredients to tick off on the left, numbered steps with timers in the middle, and a note about what to do ahead on the right" src="websites/recipe-website/editor/playwright/tests/__screenshots__/recipe-cooking-order.spec.ts/recipe-wide-columns-e2e.png">

- **Cook from it:** scale a recipe, switch to grams, follow one step at a time and start a timer from the step that needs it.
- **Plan and shop:** put dishes in a meal plan, say when you want to eat, and see when to start each one. The shopping list adds up what the recipes need and sorts it by aisle.
- **Bring recipes in:** from a web page, a video, pasted text or a photo of a recipe card.
- **Ask for what you want:** "three quick shrimp dinners I don't already have". The curator searches, reads the pages and shows you what fits. It waits for you before it saves, except for recipes from your list of trusted sites, which you can change or turn off.
- **Take it with you:** install it on a phone, and saved recipes and the shopping list work without a signal.
- **Use it from other tools:** there is a JSON API, a command line and an MCP server for AI assistants.

<p>
  <img alt="Cook view on a phone: one step on the screen, with its timer running" width="280" src="websites/recipe-website/editor/playwright/tests/__screenshots__/cook-view.spec.ts/cook-view-mobile-mobile.png">
  <img alt="The shopping list on a phone, sorted by aisle, with things to tick off" width="280" src="websites/recipe-website/editor/playwright/tests/__screenshots__/shopping-modes.spec.ts/shopping-shop-mobile.png">
</p>

The curator and some imports need an AI model, either Claude or one on your own machine. Everything else works without one. These pictures come from the browser tests, so they are made-up recipes in the real app. More about it is in the [recipe website's README](websites/recipe-website).

## How a site is put together

A site with public pages is two Next.js apps that share one content folder:

- **The editor** is where you sign in, write and upload pictures. It runs on your own computer or server.
- **The export** turns the same folder into a static site. Visitors only ever see that, so there is no server to keep up for them.

An app that is only for the people who use it, like the todo lists or the resume builder below, is just the first.

```text
content/
  recipes/
    data/bean-toast/recipe.json   what you wrote, the one source of truth
    index/                        sorted lists for quick reading, rebuilt from the files at any time
  uploads/recipe/bean-toast/      its pictures
```

If the content folder is a git repository, saving a recipe commits the files it changed. The lists are kept in [LMDB](https://github.com/kriszyp/lmdb-js), a small database that lives in files, so there is no database server to run. If you don't want git, the engine can keep what you write and the lists in SQLite instead, without the history pages and the syncing that git gives.

You describe each kind of content once:

```ts
import type { ContentTypeConfig } from "@discontent/cms/content/types";

interface Book {
  title: string;
  date: number;
  review: string;
}

export const bookConfig: ContentTypeConfig<
  Book,
  { title: string },
  [number, string]
> = {
  contentType: "books",
  dataDirectory: "books/data",
  indexDirectory: "books/index",
  dataFilename: "book.json",
  // what a list needs to show, so it never has to open every file
  buildIndexValue: (book) => ({ title: book.title }),
  // the order of the list: by date, then by address
  buildIndexKey: (slug, book) => [book.date, slug],
};
```

From that the engine saves, renames and deletes books, keeps their list in order, takes uploads and makes the commits. Add a few lines and it also handles tags, drafts, numbered pages, links between items that survive a rename, and a history page where an earlier save can be put back. The forms and pages are yours to write, with the shared parts below. The smallest whole app is the [notes demo](packages/cms/demo).

## Try it

You need git and Node 22.22.2 or newer.

```sh
git clone https://github.com/rogermparent/discontent.git
cd discontent
corepack enable
pnpm install

cd websites/recipe-website/editor
cp -r playwright/fixtures/test-content/year-in-kitchen content   # sample recipes; skip it to start empty
echo "AUTH_SECRET=$(openssl rand -base64 32)" >> .env.local
pnpm create-user
pnpm dev
```

Then open <http://localhost:3000>. To sign in, use the email and password you gave `create-user`.

## Packages

| Package                                                           | What it does                                                                                                            |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`@discontent/cms`](packages/cms)                                 | The engine: saves content as files, keeps sorted lists, tags and links between items, and commits to git                |
| [`@discontent/component-library`](packages/component-library)     | React parts for editors and sites: form fields, a Markdown editor, dialogs, video, themes, citations and a history page |
| [`@discontent/auth`](packages/auth)                               | Password sign-in for an editor, built on Better Auth, with users kept as files, one-time invite links and API tokens    |
| [`@discontent/url-guard`](packages/url-guard)                     | A `fetch` for addresses people type in, which refuses anything on the server's own machine or network                   |
| [`@discontent/next-static-image`](packages/next-static-image)     | Photos resized while a static Next.js site is built, which Next.js can't do for pictures it finds in a file             |
| [`@discontent/projects-collection`](packages/projects-collection) | Ready-made portfolio projects: the content type, its form, its page and its tags                                        |
| [`@discontent/pages-collection`](packages/pages-collection)       | Ready-made plain pages, such as an About page: the content type, its form and its page                                  |
| [`@discontent/menus-collection`](packages/menus-collection)       | Navigation menus that are edited in the app                                                                             |
| [`@discontent/todo-collection`](packages/todo-collection)         | Ready-made todo lists: shared, kept on each phone, and with a whole history to drag back through                        |
| [`@discontent/timers`](packages/timers)                           | Timers that a whole home shares, and that ring on a locked phone                                                        |
| [`@discontent/content-tools`](packages/content-tools)             | The parts for giving a site a command line and an MCP server: list, read, create, copy and update, never delete         |
| [`@discontent/publish`](packages/publish)                         | Puts a finished site on Cloudflare Pages, and checks the public address it is built with                                |

Only `@discontent/cms` is on npm, and that copy (1.1.0, from April 2026) is much older than this repository. For now, use the packages from a clone, the way the websites here do.

## Websites

| Website                                     | What it is                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [`recipe-website`](websites/recipe-website) | The recipe book above, and the most complete site here                                                         |
| [`portfolio`](websites/portfolio)           | A portfolio built around the list of your work, with search, four layouts and themes                           |
| [`articles`](websites/articles)             | Articles by subject, with drafts and cited sources, and a private place for the cases behind them              |
| [`resume-builder`](websites/resume-builder) | One resume per job you apply for, copied from a base one and printed to PDF. It has no public site             |
| [`todo`](websites/todo)                     | Todo lists for a household, with tags, deadlines and timers, that remember every change. It has no public site |

## Reading further

- [The engine's README](packages/cms) covers content types, tags, slugs, drafts, what happens when a save fails or would overwrite a newer one, and SQLite.
- [The engine's docs](packages/cms/docs) explain how a save refreshes as few pages as it can, how several copies of a site are kept the same, and how its history and backup work.
- [The recipe website's docs](websites/recipe-website/docs) have a page for each larger feature. The `agent-epic-*` files there are logs of how it was built.

## Running the tests

```sh
pnpm exec vitest run                                # unit tests, from the root
pnpm --filter recipe-editor typecheck
pnpm --filter recipe-editor e2e-dev                 # the recipe editor in a real browser
```

The browser tests use [Playwright](https://playwright.dev) and their own made-up content, never yours. The [recipe website's README](websites/recipe-website#test-suite) says how to run a single one, and [`CLAUDE.md`](CLAUDE.md) has the full list of checks.
