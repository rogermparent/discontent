"use client";

import { deployAction } from "@/app/(recipes)/scriptAction";
import type { StreamActionResult } from "@/app/(recipes)/runCommand";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { useRouter } from "next/navigation";
import { ReactNode, useCallback, useState } from "react";
import { buildExport } from "./exportAction";

const decoder = new TextDecoder();

function OutputWindow({ children }: { children: ReactNode }) {
  return (
    <div className="my-1 h-96 w-full overflow-auto rounded-lg border border-border bg-muted text-sm">
      <pre className="inline-block min-w-full p-3 font-mono text-muted-foreground">
        {children}
      </pre>
    </div>
  );
}

function useStreamText(onDone: () => void) {
  const [streamText, setStreamText] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const fetchStream = useCallback(
    (streamAction: () => Promise<StreamActionResult>) => {
      setIsRunning(true);
      (typeof streamAction === "string"
        ? fetch(streamAction).then((res) => res?.body)
        : streamAction()
      )
        .then((currentStreamResponse) => {
          if (currentStreamResponse) {
            if (typeof currentStreamResponse === "string") {
              setStreamText(currentStreamResponse);
            } else {
              setStreamText("");
              (async () => {
                const reader = currentStreamResponse.getReader();
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) {
                    setIsRunning(false);
                    onDone();
                    return;
                  }
                  setStreamText((cur) => cur + decoder.decode(value));
                }
              })();
            }
          }
        })
        .catch(() => {
          setIsRunning(false);
        });
    },
    [onDone],
  );
  return { streamText, isRunning, fetchStream };
}

function StreamActionLog({
  streamAction,
  buttonText,
}: {
  streamAction: () => Promise<StreamActionResult>;
  buttonText: string;
}) {
  /* What the page says above of the last build: its age and its size. */
  const { refresh } = useRouter();
  const { streamText, isRunning, fetchStream } = useStreamText(refresh);
  return (
    <form
      className="p-1 block"
      onSubmit={(e) => {
        e.preventDefault();
        fetchStream(streamAction);
      }}
    >
      <SubmitButton>{buttonText}</SubmitButton>
      {isRunning && (
        <>
          {" "}
          <i>running...</i>
        </>
      )}
      <OutputWindow>{streamText}</OutputWindow>
    </form>
  );
}

export function Exporters() {
  return (
    <div className="p-2 w-full">
      <StreamActionLog streamAction={buildExport} buttonText="Build" />
      <StreamActionLog streamAction={deployAction} buttonText="Deploy" />
    </div>
  );
}
