"use client";

import { useState } from "react";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";

/** A number to type. What can't be one is only shown until the field is left. */
export function NumberField({
  value,
  onChange,
  min = 0,
  max,
  decimal = false,
  className,
  ...props
}: {
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max: number;
  decimal?: boolean;
  className?: string;
}) {
  const [typed, setTyped] = useState<string>();
  const read = (text: string) =>
    (decimal ? /^\d+(?:\.\d+)?$|^\.\d+$/ : /^\d+$/).test(text.trim()) &&
    Number(text) >= min &&
    Number(text) <= max
      ? Number(text)
      : undefined;
  return (
    <Input
      {...props}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      autoComplete="off"
      value={typed ?? String(value)}
      aria-invalid={typed !== undefined && read(typed) === undefined}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        setTyped(event.target.value);
        const next = read(event.target.value);
        if (next !== undefined) onChange(next);
      }}
      onBlur={() => setTyped(undefined)}
      className={cn("h-11 bg-card text-center tabular-nums", className)}
    />
  );
}
