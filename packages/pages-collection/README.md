# @discontent/pages-collection

Ready-made plain pages for a Discontent site, such as an About page: the content type, its form and its page. The recipe website and the portfolio both use it. It isn't on npm.

## A page

| Field     | What it is                                                                |
| --------- | ------------------------------------------------------------------------- |
| `name`    | The page's name                                                           |
| `date`    | When it was made, as a number of milliseconds. Lists run newest to oldest |
| `content` | The page itself, in Markdown                                              |

A list of pages carries only the name, date and slug, so it never loads the pages themselves.

## What's in it

| Module                                                  | What it holds                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| `controller/pageContentConfig`                          | The `ContentTypeConfig` to hand to `@discontent/cms`                       |
| `controller/types`                                      | `Page`, and the shape of a list entry                                      |
| `controller/data/read`                                  | `getPageBySlug(slug)`                                                      |
| `controller/data/readIndex`                             | The list of pages, newest first, whole or a page at a time                 |
| `controller/parseFormData`, `/formState`, `/createSlug` | Checking a submitted form, what it answers, and the first guess at a slug  |
| `components/Form/Create`, `/Update`                     | The fields for a new or an existing page. They go inside your own `<form>` |
| `components/View`                                       | A page's name and its content                                              |

There are no server actions here. Each site writes its own, so that it can check who is signed in before anything is saved. The portfolio's are in [`actions/pages.ts`](../../websites/portfolio/editor/controller/actions/pages.ts).

## Part of [Discontent](https://github.com/rogermparent/discontent)
