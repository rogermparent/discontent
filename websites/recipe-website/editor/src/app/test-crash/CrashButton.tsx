"use client";

import { useState } from "react";

/** Crashes the first time it is pressed; drawn again, it is a new button. */
export function CrashButton() {
  const [crashed, setCrashed] = useState(false);
  if (crashed) throw new Error("Crashed in the browser");
  return (
    <main className="p-4">
      <button type="button" onClick={() => setCrashed(true)}>
        Crash
      </button>
    </main>
  );
}
