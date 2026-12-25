"use client";

import { useState } from "react";
import { splitLines, splitWords, type Kind, type Values } from "./kinds";
import { scaleIngredient } from "./scale";

/*
 * The page each kind of content makes: the reader's side of the demonstration.
 *
 * No headings in here. These are pictures of other pages, and an <h1> inside
 * the case study's own outline would claim to be a section of it.
 */

const SCALES = [
  { label: "½×", name: "half", factor: [1, 2] },
  { label: "1×", name: "as written", factor: [1, 1] },
  { label: "2×", name: "double", factor: [2, 1] },
] as const;

/** Three linzer cookies, drawn: the sample needs no photo to download. */
function Cookies() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 320 120"
      className="h-auto w-full rounded-md"
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="320" height="120" fill="#e9dccb" />
      {[
        [62, 62],
        [160, 54],
        [258, 66],
      ].map(([x, y]) => (
        <g key={x}>
          <ellipse cx={x + 3} cy={y + 7} rx="42" ry="40" fill="#cdb99f" />
          <circle cx={x} cy={y} r="41" fill="#dba566" />
          <circle cx={x} cy={y} r="36" fill="#c98d4e" />
          <circle cx={x} cy={y} r="16" fill="#8f1428" />
          <circle cx={x} cy={y} r="13" fill="#a3182d" />
          <path
            d={`M${x - 8} ${y - 5}a10 10 0 0 1 9 -5`}
            stroke="#e9a3ad"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      ))}
    </svg>
  );
}

function Title({ children }: { children: string }) {
  return (
    <p className="font-display text-2xl font-bold leading-tight tracking-tight wrap-anywhere">
      {children}
    </p>
  );
}

function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <p className="mt-4 flex flex-wrap gap-2 text-sm">
      {tags.map((tag) => (
        <span
          key={tag}
          className="rounded-sm bg-secondary px-2 py-0.5 text-secondary-foreground wrap-anywhere"
        >
          {tag}
        </span>
      ))}
    </p>
  );
}

function RecipePage({ values }: { values: Values }) {
  const [scale, setScale] = useState(1);
  const ingredients = splitLines(values.ingredients);
  const makes = scaleIngredient(values.makes.trim(), SCALES[scale].factor);
  return (
    <>
      <Cookies />
      <div className="mt-4">
        <Title>{values.name}</Title>
      </div>
      {values.makes.trim() && (
        <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">
          Makes {makes.amount} {makes.rest}
        </p>
      )}
      <div
        role="group"
        aria-label="Scale the recipe"
        className="mt-4 inline-flex rounded-md border border-border"
      >
        {SCALES.map(({ label, name }, index) => (
          <button
            key={label}
            type="button"
            aria-label={`${label} ${name}`}
            aria-pressed={index === scale}
            onClick={() => setScale(index)}
            className="min-h-9 min-w-11 px-3 font-mono text-sm first:rounded-l-md last:rounded-r-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {label}
          </button>
        ))}
      </div>
      <div data-testid="try-ingredients" className="mt-3">
        {ingredients.map((line, index) => {
          const { amount, rest } = scaleIngredient(line, SCALES[scale].factor);
          return (
            <p
              key={index}
              className="border-b border-border py-2 last:border-b-0 wrap-anywhere"
            >
              {amount && <strong className="font-semibold">{amount} </strong>}
              {rest}
            </p>
          );
        })}
      </div>
      <Tags tags={splitWords(values.tags)} />
    </>
  );
}

function ProjectPage({ values }: { values: Values }) {
  return (
    <>
      <Title>{values.name}</Title>
      {values.summary && (
        <p className="mt-3 text-muted-foreground wrap-anywhere">
          {values.summary}
        </p>
      )}
      {values.role && (
        <p className="mt-4 border-t border-border pt-4 text-sm wrap-anywhere">
          <span className="block font-mono text-xs text-muted-foreground">
            Role
          </span>
          {values.role}
        </p>
      )}
      <Tags tags={splitWords(values.tags)} />
    </>
  );
}

function ResumePage({ values }: { values: Values }) {
  const skills = splitWords(values.skills);
  return (
    <>
      <Title>{values.name}</Title>
      {(values.job || values.company) && (
        <p className="mt-1 text-muted-foreground wrap-anywhere">
          {[values.job, values.company].filter(Boolean).join(", ")}
        </p>
      )}
      {skills.length > 0 && (
        <p className="mt-5 border-t border-border pt-4 wrap-anywhere">
          <span className="block text-sm font-semibold">Skills</span>
          {skills.join(" · ")}
        </p>
      )}
      <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">
        A made-up person. The real builder has experience, projects and
        education too, and prints to PDF.
      </p>
    </>
  );
}

export function Preview({ kind, values }: { kind: Kind; values: Values }) {
  if (kind === "project") return <ProjectPage values={values} />;
  if (kind === "resume") return <ResumePage values={values} />;
  return <RecipePage values={values} />;
}
