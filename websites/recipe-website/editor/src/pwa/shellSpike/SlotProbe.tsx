"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * 70a item (e1): one parallel-route slot's page (`/test-views`, TEST_MODE
 * only). It shows which slot it is, the route it was matched for, what
 * `usePathname` says inside it, and a field whose value shows whether the
 * slot stayed mounted.
 */
export function SlotProbe({ slot, name }: { slot: string; name: string }) {
  const pathname = usePathname();
  return (
    <section data-testid={`slot-${slot}`} className="rounded border p-2">
      <h2 data-testid={`slot-${slot}-name`}>
        {slot}: {name}
      </h2>
      <p>
        usePathname:{" "}
        <code data-testid={`slot-${slot}-pathname`}>{pathname}</code>
      </p>
      <input data-testid={`slot-${slot}-note`} aria-label={`Note in ${slot}`} />
      <nav className="flex gap-2">
        <Link href="/test-views/m/a" data-testid={`${slot}-to-m-a`}>
          main a
        </Link>
        <Link href="/test-views/m/b" data-testid={`${slot}-to-m-b`}>
          main b
        </Link>
        <Link href="/test-views/s/x" data-testid={`${slot}-to-s-x`}>
          side x
        </Link>
        <Link href="/test-views/s/y" data-testid={`${slot}-to-s-y`}>
          side y
        </Link>
      </nav>
    </section>
  );
}
