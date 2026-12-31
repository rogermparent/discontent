# @discontent/projects-collection

Ready-made portfolio projects for a Discontent site: the content type, its form, its page and its tags. The [portfolio](../../websites/portfolio) is built on it. It isn't on npm.

## A project

| Field      | What it is                                                                |
| ---------- | ------------------------------------------------------------------------- |
| `name`     | The project's name                                                        |
| `date`     | When it was, as a number of milliseconds. Lists run from newest to oldest |
| `content`  | The full story, in Markdown                                               |
| `summary`  | A line or two for lists                                                   |
| `image`    | The file name of its picture                                              |
| `tags`     | A list of tags, which make the tag pages                                  |
| `role`     | What you did on it                                                        |
| `client`   | Who it was for                                                            |
| `status`   | `shipped`, `wip` or `archived`                                            |
| `featured` | Whether to mark it as one of the best                                     |
| `links`    | A list of `{ label, url }`                                                |
| `draft`    | Kept back: only its editor sees it                                        |

Only `name`, `date` and `content` are required. Lists carry everything but `content` and `links`, so showing a list never loads the full stories. A draft is in no list. Ask for the drafts to get those.

## What's in it

The content type and what reads it are in `controller/`:

| Module                                     | What it holds                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `projectContentConfig`                     | The `ContentTypeConfig` to hand to `@discontent/cms`, with its numbered pages and its tags                                    |
| `types`                                    | `Project`, `ProjectLink`, and the shape of a list entry                                                                       |
| `data/read`                                | `getProjectBySlug(slug)`, a draft's too, and `getPublishedProject(slug)` for a page anyone can open, where a draft is missing |
| `data/readIndex`                           | The list of projects, newest first, whole or a page at a time                                                                 |
| `data/readAllProjectIds`                   | Every slug, for `generateStaticParams`                                                                                        |
| `data/readTagIndex`                        | The tags and the projects under each one                                                                                      |
| `parseFormData`, `formState`, `createSlug` | Checking a submitted form, what it answers, and the first guess at a slug                                                     |
| `uploadUrl`                                | `getProjectUploadUrl(slug, filename)`, the address of a project's picture                                                     |

The parts to show are in `components/`:

| Module                   | What it holds                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `Form/ProjectFormShell`  | The `<form>` itself. The fields go inside it                                                |
| `Form/Create`, `/Update` | The fields for a new or an existing project                                                 |
| `View`                   | A project's page: name, summary, role, client, year, status, tags, picture, story and links |
| `View/Clip`              | A short video inside the story, played once and silently when it comes into view            |
| `TagPage/routes`         | The pages at `/tags` and `/tags/<tag>`, ready to export from a Next.js route                |

There are no server actions here. Each site writes its own, so that it can check who is signed in before anything is saved. The portfolio's are in [`actions/projects.ts`](../../websites/portfolio/editor/controller/actions/projects.ts).

## Part of [Discontent](https://github.com/rogermparent/discontent)
