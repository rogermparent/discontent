/** What the resume builder's history is made of: its resumes. */
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";
import { createHistoryActions } from "@discontent/cms/git/historyActions";
import {
  contentKind,
  timeLines,
  type HistoryKind,
} from "@discontent/cms/git/siteHistory";
import { revalidatePath } from "next/cache";
import { resumeContentConfig } from "./resumeContentConfig";

export const resumeHistoryKinds: readonly HistoryKind[] = [
  contentKind(resumeContentConfig, {
    id: "resume",
    label: "Resume",
    name: ({ company, job }) => [company, job].filter(Boolean).join(", "),
    parts: [
      { key: "company", label: "Company" },
      { key: "job", label: "Job" },
      { key: "name", label: "Name" },
      { key: "phone", label: "Phone" },
      { key: "email", label: "Email" },
      { key: "address", label: "Address" },
      { key: "github", label: "GitHub" },
      { key: "linkedin", label: "LinkedIn" },
      { key: "website", label: "Website" },
      { key: "skills", label: "Skills" },
      { key: "experience", label: "Experience" },
      { key: "education", label: "Education" },
      { key: "projects", label: "Projects" },
      { key: "date", label: "Date", lines: timeLines },
    ],
  }),
];

export const resumeHistory = createHistoryActions({
  kinds: resumeHistoryKinds,
  /* No sign-in here: the app listens on its own computer only. */
  authenticate: async () => ({}),
  revalidate: () => {
    revalidateDerivedState([resumeContentConfig]);
    revalidatePath("/", "layout");
  },
  ignore: derivedContentPaths([resumeContentConfig]),
  committer: "Resume builder",
});
