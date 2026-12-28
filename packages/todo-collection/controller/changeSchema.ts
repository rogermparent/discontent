import { z } from "zod";
import { PRIORITIES } from "./attached";

/** What can be attached to a todo, in any change: checked in `write.ts`. */
export const attaching = z.object({
  note: z.string().optional(),
  minutes: z.number().optional(),
  timers: z
    .array(z.object({ id: z.string(), name: z.string(), minutes: z.number() }))
    .optional(),
  tags: z.array(z.string()).optional(),
  priority: z.enum([...PRIORITIES, ""]).optional(),
  scheduled: z.string().optional(),
  deadline: z.string().optional(),
  repeat: z.string().optional(),
  lastDone: z.string().optional(),
});

/** A change as a device sends it (`changes.ts`). What it says is checked later. */
export const todoChange = z.discriminatedUnion("name", [
  z.object({
    name: z.literal("addTodo"),
    args: z.tuple([
      z.string(),
      z.string(),
      z.string(),
      /* A page kept since before there was more than one timer says a length. */
      z
        .union([attaching, z.number().transform((minutes) => ({ minutes }))])
        .optional(),
    ]),
  }),
  z.object({
    name: z.literal("setDone"),
    args: z.tuple([z.string(), z.boolean()]),
  }),
  z.object({
    name: z.literal("doneFor"),
    args: z.tuple([z.string(), z.string(), z.string()]),
  }),
  z.object({
    name: z.literal("postpone"),
    args: z.tuple([z.string(), z.string(), z.string()]),
  }),
  z.object({
    name: z.literal("editTodo"),
    args: z.tuple([
      z.string(),
      attaching.extend({ title: z.string(), note: z.string() }),
    ]),
  }),
  z.object({ name: z.literal("deleteTodo"), args: z.tuple([z.string()]) }),
]);
