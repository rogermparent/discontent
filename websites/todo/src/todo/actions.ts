"use server";

import { revalidatePath } from "next/cache";
import { createTodoActions } from "@discontent/todo-collection/controller/actions";
import type { Attaching } from "@discontent/todo-collection/controller/attached";
import type { PlanChange } from "@discontent/todo-collection/controller/plan";
import type {
  Move,
  Template,
  TodoEdit,
} from "@discontent/todo-collection/controller/types";
import type { SharedList } from "@discontent/todo-collection/listLink";
import { visitorPlace } from "./place";

const todo = createTodoActions({
  place: visitorPlace,
  revalidate: () => revalidatePath("/", "layout"),
});

export async function addTodo(
  list: string,
  title: string,
  id?: string,
  attached?: Attaching,
) {
  return todo.addTodo(list, title, id, attached);
}
export async function setDone(id: string, done: boolean) {
  return todo.setDone(id, done);
}
export async function doneFor(id: string, was: string, on: string) {
  return todo.doneFor(id, was, on);
}
export async function postpone(id: string, was: string, to: string) {
  return todo.postpone(id, was, to);
}
export async function editTodo(id: string, edit: TodoEdit) {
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
export async function startPlan(of: string) {
  return todo.startPlan(of);
}
export async function renamePlan(id: string, name: string) {
  return todo.renamePlan(id, name);
}
export async function changePlan(id: string, change: PlanChange) {
  return todo.changePlan(id, change);
}
export async function takePlan(id: string, todos: string[]) {
  return todo.takePlan(id, todos);
}
export async function dropPlan(id: string) {
  return todo.dropPlan(id);
}
export async function saveTemplate(
  template: Omit<Template, "date">,
  id?: string,
) {
  return todo.saveTemplate(template, id);
}
export async function deleteTemplate(id: string) {
  return todo.deleteTemplate(id);
}
export async function setOffline(offline: boolean) {
  return todo.setOffline(offline);
}
