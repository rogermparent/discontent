"use client";

import { useId } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  PARTY_RULES,
  RULE_SOURCES,
  type PartyRules,
} from "recipe-website-common/util/partyAmounts";
import { NumberField } from "./NumberField";

const FIELDS: [keyof PartyRules, string][] = [
  ["firstHour", "Drinks each in the first hour"],
  ["laterHours", "Drinks each in every hour after"],
  ["ice", "Pounds of ice each"],
  ["wine", "Ounces in a glass of wine"],
  ["spirit", "Ounces of spirit in a drink with no recipe"],
  ["topUp", "Ounces of mixer where a recipe gives no amount"],
];

const Source = ({ href, children }: { href: string; children: string }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="text-primary underline underline-offset-4"
  >
    {children}
  </a>
);

/** The amounts a person, whose they are, and a field to change each. */
export function PartyRulesForm({
  rules,
  changed,
  onChange,
}: {
  rules: PartyRules;
  changed: boolean;
  /** Only what differs from `PARTY_RULES`. */
  onChange: (rules: Partial<PartyRules>) => void;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={`${id}-title`}
      data-testid="party-rules"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-2">
        <h2
          id={`${id}-title`}
          className="m-0 font-display text-xl font-semibold"
        >
          Where the amounts come from
        </h2>
        <p className="m-0">
          Two drinks each in the first hour and one each hour after is{" "}
          <Source href={RULE_SOURCES.food52}>Food52&apos;s</Source> rule, and{" "}
          <Source href={RULE_SOURCES.testKitchen}>
            America&apos;s Test Kitchen&apos;s
          </Source>{" "}
          comes to the same, with five glasses of wine to a bottle and 2 oz of
          spirit a drink. The ice is the top of{" "}
          <Source href={RULE_SOURCES.reddyIce}>Reddy Ice&apos;s</Source> one to
          two pounds a person. The mixer, an ounce of juice to a lime and eight
          wedges to a fruit are this page&apos;s own reckoning.
        </p>
        <p className="m-0">You know your friends: change any of them.</p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {FIELDS.map(([key, label]) => (
          <li key={key} className="flex items-center gap-3">
            <label htmlFor={`${id}-${key}`} className="min-w-0 grow">
              {label}
            </label>
            <NumberField
              id={`${id}-${key}`}
              value={rules[key]}
              max={20}
              decimal
              onChange={(value) => {
                const next = { ...rules, [key]: value };
                onChange(
                  Object.fromEntries(
                    FIELDS.flatMap(([each]) =>
                      next[each] === PARTY_RULES[each]
                        ? []
                        : [[each, next[each]]],
                    ),
                  ),
                );
              }}
              className="w-18 shrink-0"
            />
          </li>
        ))}
      </ul>
      {changed && (
        <Button
          type="button"
          variant="outline"
          className="h-11 self-start"
          onClick={() => onChange({})}
        >
          Back to these rules
        </Button>
      )}
    </section>
  );
}
