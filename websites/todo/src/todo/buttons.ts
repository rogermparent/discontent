import type { TodoButtons } from "@discontent/todo-collection/controller/types";
import * as actions from "./actions";

/** The actions as one object, which a page can hand to the browser. */
export const buttons: TodoButtons = { ...actions };
