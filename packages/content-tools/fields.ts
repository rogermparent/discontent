/**
 * Field rules the sites' tool schemas share.
 *
 * The text comes from a model, and may have reached it by way of a page
 * somebody else wrote. So an address can't run code, and every length has an
 * end: far past anything real, and short of filling a disk by mistake.
 */
import { z } from "zod";

export const MAX_ITEMS = 200;

export const line = () => z.string().max(500);
export const text = (max = 20_000) => z.string().max(max);
export const list = <T extends z.ZodType>(item: T) =>
  z.array(item).max(MAX_ITEMS);

export const SlugSchema = z.string().min(1).max(200);

/** Schemes that run or open something instead of going to a page. */
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript|file|blob|about):/i;

/**
 * An address that ends up in an `href`. A bare domain or a path is fine; a
 * scheme that runs code is not, and neither is a control character, which
 * browsers skip when they read a scheme (`java\nscript:`).
 */
export const link = () =>
  line()
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      message: "A link can't hold line breaks or control characters.",
    })
    .refine((value) => !UNSAFE_SCHEME.test(value.trim()), {
      message: "A link has to be a web address.",
    });

/** `http://…` or `https://…`, whole. */
export const webAddress = () =>
  link().refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), {
    message: "Give the whole address, starting with https://.",
  });
