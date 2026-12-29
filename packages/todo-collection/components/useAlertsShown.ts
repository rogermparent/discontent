"use client";

import { useEffect } from "react";
import type { Todo, WithId } from "../controller/types";

/**
 * Take away this device's alerts that no longer hold: the todo was done, put
 * off or deleted since, here or on another device (`server/dueClock.ts`).
 */
export function useAlertsShown(todos: readonly WithId<Todo>[]) {
  useEffect(() => {
    void (async () => {
      const worker = await navigator.serviceWorker?.getRegistration();
      for (const alert of (await worker?.getNotifications()) ?? []) {
        const due = alert.data?.due;
        if (!due) continue;
        const todo = todos.find(({ id }) => id === due.id);
        if (!todo || todo.done || todo.deadline !== due.deadline) alert.close();
      }
    })().catch(() => {});
  }, [todos]);
}
