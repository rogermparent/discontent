/**
 * The buttons, for a site to bind once.
 *
 * As with `createHistoryActions`, the site says who is asking (sign-in is per
 * app) and what to draw again, and its own `"use server"` file exports thin
 * wrappers, which are the endpoints.
 */
import { MergeInProgressError } from "@discontent/cms/git/commit";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import { setCopyOffline, type TodoPlace } from "./copy";
import type { TodoButtons, TodoOutcome } from "./types";
import * as write from "./write";

export interface TodoActionsConfig {
  /** Which lists, and in whose name; null for someone who may not. */
  place(): Promise<TodoPlace | null>;
  /** Draw everything again: a todo can be on more than one page. */
  revalidate(): void;
}

export function createTodoActions({
  place,
  revalidate,
}: TodoActionsConfig): TodoButtons {
  async function act(
    run: (place: TodoPlace) => Promise<string | void>,
  ): Promise<TodoOutcome> {
    const where = await place();
    if (!where) return { error: "Sign in first." };
    try {
      const id = await run(where);
      return { ok: true, ...(id ? { id } : {}) };
    } catch (error) {
      if (error instanceof write.TodoRefusal) return { error: error.message };
      if (
        error instanceof RepositoryBusyError ||
        error instanceof MergeInProgressError
      ) {
        return { error: error.message, busy: true };
      }
      console.error("[todo]", error);
      return { error: "Something went wrong, so nothing was saved." };
    } finally {
      revalidate();
    }
  }

  return {
    addTodo: (list, title, id, attached) =>
      act((at) => write.addTodo(at, list, title, id, attached)),
    setDone: (todo, done) => act((at) => write.setDone(at, todo, done)),
    doneFor: (todo, was, on) => act((at) => write.doneFor(at, todo, was, on)),
    postpone: (todo, was, to) => act((at) => write.postpone(at, todo, was, to)),
    editTodo: (todo, edit) => act((at) => write.editTodo(at, todo, edit)),
    moveTodo: (todo, move) => act((at) => write.moveTodo(at, todo, move)),
    deleteTodo: (todo) => act((at) => write.deleteTodo(at, todo)),
    putBackTodo: (todo, save) => act((at) => write.putBackTodo(at, todo, save)),
    createList: (name) => act((at) => write.createList(at, name)),
    renameList: (list, name) => act((at) => write.renameList(at, list, name)),
    deleteList: (list) => act((at) => write.deleteList(at, list)),
    putBackList: (list, save) => act((at) => write.putBackList(at, list, save)),
    bringList: (sent, untick) => act((at) => write.bringList(at, sent, untick)),
    createTogether: (name, lists) =>
      act((at) => write.createTogether(at, name, lists)),
    editTogether: (together, name, lists) =>
      act((at) => write.editTogether(at, together, name, lists)),
    deleteTogether: (together) =>
      act((at) => write.deleteTogether(at, together)),
    startPlan: (of) => act((at) => write.startPlan(at, of)),
    renamePlan: (plan, name) => act((at) => write.renamePlan(at, plan, name)),
    changePlan: (plan, change) =>
      act((at) => write.changePlan(at, plan, change)),
    takePlan: (plan, todos) => act((at) => write.takePlan(at, plan, todos)),
    dropPlan: (plan) => act((at) => write.dropPlan(at, plan)),
    saveTemplate: (template, id) =>
      act((at) => write.saveTemplate(at, template, id)),
    deleteTemplate: (template) =>
      act((at) => write.deleteTemplate(at, template)),
    setOffline: (offline) => act((at) => setCopyOffline(at, offline === true)),
  };
}
