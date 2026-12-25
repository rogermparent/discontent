import type { Resume } from "@/controller/types";

export interface ResumeLink {
  /** Where the link goes; none when what was typed can't be an address. */
  href?: string;
  /** What the resume shows. */
  label: string;
}

/** `janedoe.dev`, `www.janedoe.dev:8080`: a name with a dot, an optional port. */
const HOST_SHAPE = /^[^\s/?#@:.]+(?:\.[^\s/?#@:.]+)+(?::\d+)?$/;

/**
 * The web address someone meant. A bare `janedoe.dev` gets its `https://`;
 * as an `href` it is a path, which opened a page of this app. Nothing comes
 * back for what can't be a web address, `javascript:` included.
 */
export function webAddress(typed: string): string | undefined {
  const text = typed.trim();
  const rest = /^(?:https?:)?\/\/(.*)$/i.exec(text)?.[1] ?? text;
  if (!HOST_SHAPE.test(rest.split(/[/?#]/, 1)[0])) return undefined;
  const address = /^https?:/i.test(text) ? text : `https://${rest}`;
  return URL.canParse(address) ? new URL(address).href : undefined;
}

/** A website, shown as it was typed. */
export function websiteLink(typed: string): ResumeLink {
  return { href: webAddress(typed), label: typed.trim() };
}

/**
 * A profile given as a name (`janedoe`, `@janedoe`) or as its address, however
 * much of it was pasted. An address on another site stays that site's.
 */
function profileLink(
  typed: string,
  site: { host: string; origin: string; userPath: string },
): ResumeLink {
  const text = typed.trim();
  const address = webAddress(text);
  if (address) {
    const url = new URL(address);
    if (url.hostname.replace(/^www\./, "") !== site.host) {
      return { href: address, label: text };
    }
    const path = url.pathname.replace(/^\/+|\/+$/g, "");
    return {
      href: `${site.origin}/${path}`,
      label: [site.host, path].filter(Boolean).join("/"),
    };
  }
  const user = text.replace(/^[@/]+|\/+$/g, "").replace(/^in\//, "");
  if (!user || /[\s/?#:]/.test(user)) return { label: text };
  return {
    href: `${site.origin}/${site.userPath}${user}`,
    label: `${site.host}/${site.userPath}${user}`,
  };
}

export function githubLink(typed: string): ResumeLink {
  return profileLink(typed, {
    host: "github.com",
    origin: "https://github.com",
    userPath: "",
  });
}

export function linkedinLink(typed: string): ResumeLink {
  return profileLink(typed, {
    host: "linkedin.com",
    origin: "https://www.linkedin.com",
    userPath: "in/",
  });
}

export function emailLink(typed: string): ResumeLink {
  const label = typed.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(label)
    ? { href: `mailto:${label}`, label }
    : { label };
}

/** A link inside a description, where `mailto:` and `tel:` are links too. */
export function descriptionHref(href: string): string | undefined {
  return /^(?:mailto|tel):/i.test(href) ? href : webAddress(href);
}

/** The addresses on a resume that can't be links, by the field they are in. */
export function unlinkedAddresses(
  resume: Resume,
): { field: string; typed: string }[] {
  const filled = (typed?: string) => Boolean(typed?.trim());
  const found: { field: string; link: ResumeLink }[] = [];
  if (filled(resume.email))
    found.push({ field: "Email", link: emailLink(resume.email!) });
  if (filled(resume.website))
    found.push({ field: "Website", link: websiteLink(resume.website!) });
  if (filled(resume.github))
    found.push({ field: "Github", link: githubLink(resume.github!) });
  if (filled(resume.linkedin))
    found.push({ field: "LinkedIn", link: linkedinLink(resume.linkedin!) });
  for (const project of resume.projects ?? []) {
    for (const url of project.url ?? []) {
      if (!filled(url)) continue;
      found.push({
        field: `Project ${project.name || "without a name"}`,
        link: websiteLink(url),
      });
    }
  }
  return found
    .filter(({ link }) => !link.href)
    .map(({ field, link }) => ({ field, typed: link.label }));
}
