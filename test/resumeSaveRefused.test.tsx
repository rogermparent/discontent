// The resume builder's saves that are refused: the action answers the form
// instead of throwing (an error page took the filled-in form with it), and
// the form keeps what was typed (React resets a `<form action>` once its
// action answers).

import { fireEvent, render, screen } from "@testing-library/react";
import { mkdtemp, outputJson, pathExists, readJson, rm } from "fs-extra";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { useResumeForm } from "../websites/resume-builder/src/components/Resume/Form/useResumeForm";
import createResume from "../websites/resume-builder/src/controller/actions/create";
import updateResume from "../websites/resume-builder/src/controller/actions/update";
import type { ResumeFormState } from "../websites/resume-builder/src/controller/formState";
import { redirects, resetRedirects } from "./stub_navigation.js";

const EMPTY: ResumeFormState = { message: "", errors: {} };

let contentDirectory: string;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "resume-save-"));
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  resetRedirects();
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

const resumeFile = (slug: string) =>
  join(contentDirectory, "resumes/data", slug, "resume.json");

function resumeForm(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) formData.set(name, value);
  return formData;
}

async function storeResume(slug: string, name: string) {
  await outputJson(resumeFile(slug), {
    company: "Acme",
    job: "Engineer",
    name,
    date: 1,
  });
}

describe("a resume save that is refused", () => {
  it("answers a create at a taken address, and leaves that resume alone", async () => {
    await storeResume("acme-engineer", "First");
    const state = await createResume(
      EMPTY,
      resumeForm({ company: "Acme", job: "Engineer", name: "Second" }),
    );
    expect(state.message).toContain('already at "acme-engineer"');
    expect(state.errors.slug).toHaveLength(1);
    expect(redirects).toEqual([]);
    expect((await readJson(resumeFile("acme-engineer"))).name).toBe("First");
  });

  it("answers a rename onto a taken address, and moves nothing", async () => {
    await storeResume("acme-engineer", "First");
    await storeResume("acme-manager", "Second");
    const state = await updateResume(
      1,
      "acme-manager",
      EMPTY,
      resumeForm({ company: "Acme", job: "Manager", slug: "acme-engineer" }),
    );
    expect(state.message).toContain('already at "acme-engineer"');
    expect(redirects).toEqual([]);
    expect((await readJson(resumeFile("acme-engineer"))).name).toBe("First");
    expect((await readJson(resumeFile("acme-manager"))).name).toBe("Second");
  });

  it("answers an address that can't be one", async () => {
    await storeResume("acme-engineer", "First");
    const state = await updateResume(
      1,
      "acme-engineer",
      EMPTY,
      resumeForm({ company: "Acme", job: "Engineer", slug: "///" }),
    );
    expect(state.message).toContain("can't be a resume's address");
    expect(await pathExists(resumeFile("acme-engineer"))).toBe(true);
  });

  it("keeps the address when the slug is left blank", async () => {
    await storeResume("acme-engineer", "First");
    await updateResume(
      1,
      "acme-engineer",
      EMPTY,
      resumeForm({ company: "Globex", job: "Manager", slug: "" }),
    );
    expect((await readJson(resumeFile("acme-engineer"))).company).toBe(
      "Globex",
    );
    expect(redirects).toEqual(["/resume/acme-engineer"]);
  });

  it("still saves at a free address", async () => {
    await createResume(
      EMPTY,
      resumeForm({ company: "Acme", job: "Engineer", name: "First" }),
    );
    expect((await readJson(resumeFile("acme-engineer"))).name).toBe("First");
    expect(redirects).toEqual(["/resume/acme-engineer"]);
  });
});

describe("useResumeForm", () => {
  function Form({ save }: { save: Parameters<typeof useResumeForm>[0] }) {
    const { state, formProps } = useResumeForm(save);
    return (
      <form {...formProps}>
        <input name="company" aria-label="Company" defaultValue="Acme" />
        <p>{state.message}</p>
        <button type="submit">Submit</button>
      </form>
    );
  }

  it("keeps what was typed when the save is refused", async () => {
    const save = vi.fn(async (_state: ResumeFormState, formData: FormData) => ({
      errors: {},
      message: `Refused ${formData.get("company")}`,
    }));
    render(<Form save={save} />);
    fireEvent.change(screen.getByLabelText("Company"), {
      target: { value: "Globex" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    expect(await screen.findByText("Refused Globex")).toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toHaveValue("Globex");
    expect(save).toHaveBeenCalledTimes(1);
  });
});
