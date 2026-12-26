import Link from "next/link";
import { ConciergeBell, GlassWater, QrCode, ShoppingCart } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";

/** On `/drinks`, for the signed-in host: what there is for a party. */
export function PartyLinks() {
  return (
    <section
      aria-label="Having people over"
      className="flex flex-wrap items-center gap-x-4 gap-y-2.5"
    >
      <h2 className="m-0 font-display text-xl font-semibold">
        Having people over?
      </h2>
      <Button asChild variant="outline">
        <Link href="/drinks/menu">
          <QrCode aria-hidden />
          Make a menu they can scan
        </Link>
      </Button>
      <Button asChild variant="outline">
        <Link href="/drinks/bar">
          <ConciergeBell aria-hidden />
          Take orders
        </Link>
      </Button>
      <Button asChild variant="outline">
        <Link href="/drinks/round">
          <GlassWater aria-hidden />
          Mix a round
        </Link>
      </Button>
      <Button asChild variant="outline">
        <Link href="/drinks/party">
          <ShoppingCart aria-hidden />
          Work out what to buy
        </Link>
      </Button>
    </section>
  );
}
