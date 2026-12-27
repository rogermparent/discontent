import type {
  AnyContentTypeConfig,
  ContentTypeConfig,
} from "@discontent/cms/content/types";
import type { Plan, Template, Todo, TodoList, Together } from "./types";

/*
 * Every record is a file of its own, named by an id and not by its words: two
 * copies can both add "Milk" while they are apart, and a rename moves nothing.
 */

type Key = [number, string];

export const todoConfig: ContentTypeConfig<Todo, Todo, Key> = {
  contentType: "todo",
  dataDirectory: "todos/data",
  indexDirectory: "todos/index",
  dataFilename: "todo.json",
  buildIndexValue: (data) => data,
  buildIndexKey: (slug, data) => [data.position, slug],
};

export const listConfig: ContentTypeConfig<TodoList, TodoList, Key> = {
  contentType: "list",
  dataDirectory: "lists/data",
  indexDirectory: "lists/index",
  dataFilename: "list.json",
  buildIndexValue: (data) => data,
  buildIndexKey: (slug, data) => [data.date, slug],
};

export const togetherConfig: ContentTypeConfig<Together, Together, Key> = {
  contentType: "together",
  dataDirectory: "together/data",
  indexDirectory: "together/index",
  dataFilename: "together.json",
  buildIndexValue: (data) => data,
  buildIndexKey: (slug, data) => [data.date, slug],
};

export const planConfig: ContentTypeConfig<Plan, Plan, Key> = {
  contentType: "plan",
  dataDirectory: "plans/data",
  indexDirectory: "plans/index",
  dataFilename: "plan.json",
  buildIndexValue: (data) => data,
  buildIndexKey: (slug, data) => [data.date, slug],
};

export const templateConfig: ContentTypeConfig<Template, Template, Key> = {
  contentType: "template",
  dataDirectory: "templates/data",
  indexDirectory: "templates/index",
  dataFilename: "template.json",
  buildIndexValue: (data) => data,
  buildIndexKey: (slug, data) => [data.date, slug],
};

export const todoTypes = [
  listConfig,
  todoConfig,
  togetherConfig,
  planConfig,
  templateConfig,
] as unknown as readonly AnyContentTypeConfig[];
