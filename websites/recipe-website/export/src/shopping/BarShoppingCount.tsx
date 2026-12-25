"use client";

import dynamic from "next/dynamic";

/**
 * `ShoppingCount`, fetched only by a reader whose bottom bar holds Shopping:
 * the layout is on every page, and reading a list takes the ingredient code.
 */
export const BarShoppingCount = dynamic(
  () => import("./ShoppingCount").then((module) => module.ShoppingCount),
  { ssr: false },
);
