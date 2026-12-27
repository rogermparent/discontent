"use server";

import { revalidatePath } from "next/cache";
import { createTodoActions } from "@discontent/todo-collection/controller/actions";
import type { Move } from "@discontent/todo-collection/controller/types";
import type { SharedList } from "@discontent/todo-collection/listLink";
import { place } from "./place";

/* There is no sign-in: the app answers only on the computer it runs on. */
const todo = createTodoActions({
  place: async () => place(),
  revalidate: () => revalidatePath("/", "layout"),
});

export async function addTodo(list: string, title: string) {
  return todo.addTodo(list, title);
}
export async function setDone(id: string, done: boolean) {
  return todo.setDone(id, done);
}
export async function editTodo(
  id: string,
  edit: { title: string; note: string },
) {
  return todo.editTodo(id, edit);
}
export async function moveTodo(id: string, move: Move) {
  return todo.moveTodo(id, move);
}
export async function deleteTodo(id: string) {
  return todo.deleteTodo(id);
}
export async function putBackTodo(id: string, save: string) {
  return todo.putBackTodo(id, save);
}
export async function createList(name: string) {
  return todo.createList(name);
}
export async function renameList(id: string, name: string) {
  return todo.renameList(id, name);
}
export async function deleteList(id: string) {
  return todo.deleteList(id);
}
export async function putBackList(id: string, save: string) {
  return todo.putBackList(id, save);
}
export async function bringList(sent: SharedList, untick: boolean) {
  return todo.bringList(sent, untick);
}
export async function createTogether(name: string, lists: string[]) {
  return todo.createTogether(name, lists);
}
export async function editTogether(id: string, name: string, lists: string[]) {
  return todo.editTogether(id, name, lists);
}
export async function deleteTogether(id: string) {
  return todo.deleteTogether(id);
}
export async function setOffline(offline: boolean) {
  return todo.setOffline(offline);
}
