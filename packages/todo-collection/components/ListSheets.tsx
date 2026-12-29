"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { NAME_LIMIT, type TodoList, type WithId } from "../controller/types";
import { SHEET } from "./LifeSheet";

/** A name, and for lists seen together, which ones. */
export function ListSheet({
  heading,
  about,
  name: named = "",
  lists,
  picked: chosen = [],
  save,
  pending,
  problem,
  onSave,
  close,
  children,
}: {
  heading: string;
  about: string;
  name?: string;
  /** All the lists there are, where some are to be picked. */
  lists?: readonly WithId<TodoList>[];
  picked?: readonly string[];
  /** The words on the button. */
  save: string;
  pending: boolean;
  problem?: string;
  onSave: (name: string, picked: string[]) => void;
  close: () => void;
  children?: ReactNode;
}) {
  const [name, setName] = useState(named);
  const [picked, setPicked] = useState([...chosen]);
  return (
    <DialogRoot open onOpenChange={(open) => !open && close()}>
      <DialogContent className={SHEET}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-xl leading-snug">{heading}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        {problem && (
          <p role="alert" className="text-destructive font-semibold">
            {problem}
          </p>
        )}
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSave(name, picked);
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="list-name">Name</Label>
            <Input
              id="list-name"
              className="h-11 text-base"
              required
              maxLength={NAME_LIMIT}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          {lists && (
            <fieldset>
              <legend className="text-sm font-medium">Lists</legend>
              {lists.map((list) => (
                <label
                  key={list.id}
                  className="flex min-h-12 cursor-pointer items-center gap-3 text-lg"
                >
                  <Checkbox
                    className="size-6 rounded-md [&_svg]:size-5"
                    checked={picked.includes(list.id)}
                    onCheckedChange={(checked) =>
                      setPicked((before) =>
                        checked === true
                          ? [...before, list.id]
                          : before.filter((one) => one !== list.id),
                      )
                    }
                  />
                  {list.name}
                </label>
              ))}
            </fieldset>
          )}
          <Button
            className="h-11 w-full text-base"
            disabled={pending || (!!lists && picked.length < 2)}
          >
            {save}
          </Button>
        </form>
        {children}
      </DialogContent>
    </DialogRoot>
  );
}
