import { Page } from "../../controller/types";

import { CitedMarkdown } from "@discontent/component-library/components/Citations";

export const PageView = ({
  page,
  showProblems,
}: {
  page?: Page;
  /** For its editor: say which citations need putting right. */
  showProblems?: boolean;
}) => {
  if (!page) {
    throw new Error("Page data not found!");
  }

  const { name, content } = page;

  return (
    <div className="w-full h-full p-2 print:p-0 grow flex flex-col flex-nowrap max-w-xl">
      <h1 className="text-3xl font-bold mt-4 mb-6">{name}</h1>
      {content && (
        <CitedMarkdown showProblems={showProblems}>{content}</CitedMarkdown>
      )}
    </div>
  );
};
