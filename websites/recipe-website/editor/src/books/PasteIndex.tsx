"use client";

import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Label } from "@discontent/component-library/components/ui/label";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { pasteIndexAction } from "recipe-editor/controller/actions/books";
import { useBookWrite } from "./useBookWrite";
import { WriteNote } from "./WriteNote";

/** The index's words, copied from the phone's own camera or an e-book. */
export function PasteIndex({ book }: { book: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const { busy, error, said, run } = useBookWrite();
  return (
    <form
      aria-label="Paste the index"
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => pasteIndexAction(book, text)).then((answer) => {
          if (answer) setText("");
        });
      }}
    >
      <Label htmlFor={`${id}-text`}>Index text</Label>
      <Textarea
        id={`${id}-text`}
        rows={6}
        spellCheck={false}
        className="font-mono text-sm"
        placeholder={"Beans\n  black, soup, 112\nBraised short ribs, 214"}
        aria-describedby={`${id}-help`}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        Most phones can copy the words out of a photo: hold a finger on them in
        the camera or gallery app. One entry to a line, page number last.
      </p>
      <div className="flex flex-row flex-wrap items-center gap-3">
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={busy || !text.trim()}
        >
          {busy ? "Adding…" : "Add these lines"}
        </Button>
        <WriteNote error={error} said={said} />
      </div>
    </form>
  );
}
