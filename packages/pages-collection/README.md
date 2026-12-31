# @discontent/pages-collection

Ready-made plain pages for a Discontent site, such as an About page: the content type, its form and its page. The recipe website, the portfolio and the articles site use it. It isn't on npm.

## A page

| Field     | What it is                                                                |
| --------- | ------------------------------------------------------------------------- |
| `name`    | The page's name                                                           |
| `date`    | When it was made, as a number of milliseconds. Lists run newest to oldest |
| `content` | The page itself, in Markdown                                              |
| `draft`   | Kept back: only its editor sees it                                        |

A list of pages carries only the name, date and slug, so it never loads the pages themselves. A draft is in no list. Ask for the drafts to get those.

## What's in it

| Module                                                  | What it holds                                                                                                           |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `controller/pageContentConfig`                          | The `ContentTypeConfig` to hand to `@discontent/cms`                                                                    |
| `controller/types`                                      | `Page`, and the shape of a list entry                                                                                   |
| `controller/data/read`                                  | `getPageBySlug(slug)`, a draft's too, and `getPublishedPage(slug)` for a page anyone can open, where a draft is missing |
| `controller/data/readIndex`                             | The list of pages, newest first, whole or a page at a time                                                              |
| `controller/parseFormData`, `/formState`, `/createSlug` | Checking a submitted form, what it answers, and the first guess at a slug                                               |
| `components/Form/Create`, `/Update`                     | The fields for a new or an existing page. They go inside your own `<form>`                                              |
| `components/View`                                       | A page's name and its content                                                                                           |

There are no server actions here. Each site writes its own, so that it can check who is signed in before anything is saved. The portfolio's are in [`actions/pages.ts`](../../websites/portfolio/editor/controller/actions/pages.ts).

## Citations

A page can cite its sources with `[^key]` marks, which it numbers and lists at
the end, and credit people in a box that is closed until it is opened:
[docs/citations.md](docs/citations.md).

## Part of [Discontent](https://github.com/rogermparent/discontent)
