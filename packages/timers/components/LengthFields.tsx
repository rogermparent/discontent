"use client";

import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";

/** How long something takes, in hours and minutes; both empty for no timer. */
export function LengthFields({
  id,
  legend = "Timer",
  minutes,
  onChange,
}: {
  id: string;
  legend?: string;
  minutes: number;
  onChange: (minutes: number) => void;
}) {
  const parts = [
    { name: "Hours", value: Math.floor(minutes / 60), each: 60, max: 23 },
    { name: "Minutes", value: minutes % 60, each: 1, max: 59 },
  ];
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {parts.map(({ name, value, each, max }) => (
          <div key={name} className="flex items-center gap-2">
            <Input
              id={`${id}-${name}`}
              type="number"
              inputMode="numeric"
              className="h-11 text-base"
              min={0}
              max={max}
              value={value || ""}
              placeholder="0"
              onChange={(event) => {
                const next = Math.trunc(Number(event.target.value)) || 0;
                onChange(
                  minutes -
                    value * each +
                    Math.max(0, Math.min(max, next)) * each,
                );
              }}
            />
            <Label htmlFor={`${id}-${name}`} className="font-normal">
              {name.toLowerCase()}
            </Label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** "1h 15m": short enough for a button. */
export function shortLength(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return [hours && `${hours}h`, rest && `${rest}m`].filter(Boolean).join(" ");
}
