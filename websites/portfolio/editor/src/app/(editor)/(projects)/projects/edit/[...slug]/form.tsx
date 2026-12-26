"use client";

import UpdateProjectFields from "@discontent/projects-collection/components/Form/Update";
import { ProjectFormShell } from "@discontent/projects-collection/components/Form/ProjectFormShell";
import { useActionState } from "react";
import { Button } from "@discontent/component-library/components/Button";
import { Project } from "@discontent/projects-collection/controller/types";
import { ProjectFormState } from "@discontent/projects-collection/controller/formState";
import { updateProject } from "../../../../../../../controller/actions/projects";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { useBaseVersion } from "@discontent/cms/hooks/useBaseVersion";
import Link from "next/link";
import { NewerVersion } from "@/components/NewerVersion";
import { SaveFailure } from "@/components/SaveFailure";

export default function EditProjectForm({
  project,
  slug,
  version,
  allTags = [],
  defaultImage,
}: {
  slug: string;
  project: Project;
  /** `contentVersion` of `project`: a save is refused over any other. */
  version: string;
  allTags?: string[];
  /** URL of the already-stored image, built by the server page. */
  defaultImage?: string;
}) {
  const initialState = { message: "", errors: {} } as ProjectFormState;
  // Both date and slug: the LMDB index key is [date, slug], so an update that
  // does not know the current date cannot locate the entry it is replacing.
  const updateThisProject = updateProject.bind(null, project.date, slug);
  const [state, dispatch] = useActionState(updateThisProject, initialState);
  const baseVersion = useBaseVersion(version, state);

  return (
    // On a refused round-trip, seed the form from the echoed values rather than
    // from the stored record — with the remount key, since `useForm` reads its
    // defaults only at mount. Neither half was here before, so a validation
    // error threw away the edit it was complaining about.
    <ProjectFormShell
      key={
        state.formData
          ? `${state.changed?.version}-${state.message}`
          : undefined
      }
      action={dispatch}
      project={state.formData || project}
      slug={state.formData?.slug ?? slug}
      className="w-full h-full flex flex-col grow"
    >
      <input type="hidden" name={BASE_VERSION_FIELD} value={baseVersion} />
      <UpdateProjectFields
        state={state}
        allTags={allTags}
        defaultImage={defaultImage}
        storedSlug={slug}
      />
      <div className="flex flex-row flex-nowrap my-1">
        <Button type="submit">Submit</Button>
      </div>
      <SaveFailure state={state} />
      {state.changed && (
        <NewerVersion href={`/project/${state.changed.slug}`} />
      )}
      <div>
        <Link href="/projects">Back to Projects</Link>
      </div>
    </ProjectFormShell>
  );
}
