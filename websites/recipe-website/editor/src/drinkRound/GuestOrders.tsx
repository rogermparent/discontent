"use client";

import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import {
  readOrders,
  type RoundDrink,
  type RoundItem,
} from "recipe-website-common/util/round";

/** What guests sent from the menu, pasted in and added to the round. */
export function GuestOrders({
  drinks,
  onMenu,
  onAdd,
}: {
  drinks: readonly RoundDrink[];
  /** The menu they ordered from, when it was made in this browser. */
  onMenu: readonly string[];
  onAdd: (items: RoundItem[]) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const add = () => {
    const { items, unknown } = readOrders(text, drinks, onMenu);
    const count = items.reduce((sum, item) => sum + item.count, 0);
    if (count > 0) onAdd(items);
    setSaid(
      [
        count > 0
          ? `Added ${count} ${count === 1 ? "drink" : "drinks"}.`
          : unknown.length === 0
            ? "There's no order in that. It looks like “2 × Negroni”."
            : "",
        unknown.length > 0
          ? `Not among your drinks: ${unknown.join(", ")}.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    if (count > 0 && unknown.length === 0) setText("");
  };
  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => setOpen(true)}
      >
        Paste what guests sent
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        What guests sent
      </label>
      <Textarea
        id={id}
        value={text}
        rows={4}
        placeholder={"Sam would like:\n2 × Negroni"}
        onChange={(event) => setText(event.target.value)}
        className="bg-card"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={!text.trim()} onClick={add}>
          Add to the round
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {said}
        </span>
      </div>
    </div>
  );
}
