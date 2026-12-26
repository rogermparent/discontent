# @discontent/menus-collection

A content module for managing navigation menus. Provides a `ContentTypeConfig`-driven controller with CRUD server actions, form data parsing, and React components for creating and displaying menus with nested `MenuItem` entries.

## Types

```ts
interface MenuItem {
  name: string;
  href: string;
  children?: MenuItem[];
}

interface Menu {
  items?: MenuItem[];
}
```

## Controller (`controller/`)

### Filesystem utilities

| Export                          | Description                                 |
| ------------------------------- | ------------------------------------------- |
| `menusBaseDirectory`            | Absolute path to the menus data directory   |
| `getMenuDirectory(slug)`        | Path to a specific menu's directory         |
| `getMenuFilePath(slug)`         | Path to a specific menu's JSON data file    |
| `getMenuUploadsDirectory(slug)` | Path to a specific menu's uploads directory |

### Data

| Export                | Description                                          |
| --------------------- | ---------------------------------------------------- |
| `getMenuBySlug(slug)` | Reads and returns the `Menu` data for the given slug |

### Writes

| Export                         | Description                                                            |
| ------------------------------ | ---------------------------------------------------------------------- |
| `writeMenu(slug, menu, opts?)` | Stores a menu under the write lock and commits it, in a git repository |
| `removeMenu(slug, opts?)`      | Removes a menu the same way                                            |

### Server actions

| Export                 | Description                                                    |
| ---------------------- | -------------------------------------------------------------- |
| `updateMenu(formData)` | Persists changes to an existing menu and triggers revalidation |
| `deleteMenu(slug)`     | Deletes a menu's directory and index entry                     |

### Utilities

| Export                    | Description                                 |
| ------------------------- | ------------------------------------------- |
| `createSlug(data)`        | Derives a default slug from the menu name   |
| `parseFormData(formData)` | Parses and validates a menu form submission |

### Where links go (`controller/destinations.ts`)

| Export                                | Description                                                      |
| ------------------------------------- | ---------------------------------------------------------------- |
| `deadLinkReason(href, destinations)`  | Why a link opens nothing, or `undefined` when it opens something |
| `countDeadLinks(items, destinations)` | How many of a menu's links go nowhere, nested ones included      |

A site hands the form its pages as `destinations` (`{ href, name, kind? }`). Each item then has a list to pick a page from, and a warning when its address is none of them. Without `destinations` the form is the plain one.

## Components (`components/`)

| Component        | Description                                                                             |
| ---------------- | --------------------------------------------------------------------------------------- |
| `MenuForm`       | Base form wrapper for menu data                                                         |
| `MenuFields`     | Field inputs for menu name and items                                                    |
| `ItemsListInput` | List input for adding, removing and reordering `MenuItem` entries, nested ones included |
| `CreateMenuForm` | Standalone form for creating a new menu                                                 |
| `UpdateMenuForm` | Standalone form for editing an existing menu                                            |

## Part of [Discontent](https://github.com/rogermparent/discontent)
