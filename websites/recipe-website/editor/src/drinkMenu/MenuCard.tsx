import type { DrinkChoice } from "recipe-website-common/controller/data/readDrinkMenu";
import type { QrCode } from "recipe-website-common/util/qr";
import { QrImage } from "./QrImage";

/** The card to stand on the bar: all that prints of the page it is on. */
export function MenuCard({
  code,
  title,
  also,
  drinks,
  says,
}: {
  code: QrCode;
  title: string;
  also: string;
  drinks: readonly DrinkChoice[];
  /** Under the code: what scanning it does. */
  says: string;
}) {
  return (
    <div
      aria-hidden
      data-testid="menu-card"
      className="hidden flex-col items-center gap-6 pt-8 text-center text-black print:flex"
    >
      <p className="m-0 font-display text-5xl font-bold">{title}</p>
      <QrImage code={code} label="" className="w-[9cm]" />
      <p className="m-0 text-xl">{says}</p>
      <ul className="m-0 flex max-w-[15cm] list-none flex-wrap justify-center gap-x-5 gap-y-1 p-0 text-lg">
        {drinks.map((drink) => (
          <li key={drink.slug}>
            {drink.menuName}
            {drink.zeroProof && " (zero-proof)"}
          </li>
        ))}
      </ul>
      {also.trim() && <p className="m-0 text-lg">Also: {also.trim()}</p>}
    </div>
  );
}
