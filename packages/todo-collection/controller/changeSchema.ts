import { z } from "zod";

/** A change as a device sends it (`changes.ts`). What it says is checked later. */
export const todoChange = z.discriminatedUnion("name", [
  z.object({
    name: z.literal("addTodo"),
    args: z.tuple([z.string(), z.string(), z.string(), z.number().optional()]),
  }),
  z.object({
    name: z.literal("setDone"),
    args: z.tuple([z.string(), z.boolean()]),
  }),
  z.object({
    name: z.literal("editTodo"),
    args: z.tuple([
      z.string(),
      z.object({
        title: z.string(),
        note: z.string(),
        minutes: z.number().optional(),
      }),
    ]),
  }),
  z.object({ name: z.literal("deleteTodo"), args: z.tuple([z.string()]) }),
]);
