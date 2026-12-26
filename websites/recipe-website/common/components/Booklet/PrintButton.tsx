"use client";

import { PrinterIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";

/** The browser's own print window, where "Save as PDF" is one of the printers. */
export function PrintButton() {
  return (
    <Button type="button" onClick={() => window.print()}>
      <PrinterIcon aria-hidden className="size-4" />
      Print or save as PDF
    </Button>
  );
}
