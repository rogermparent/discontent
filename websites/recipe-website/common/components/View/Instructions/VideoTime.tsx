"use client";

import { useVideoPlayer } from "@discontent/component-library/components/VideoPlayer/Provider";
import { ReactNode } from "react";

export function VideoTime({
  children,
  time,
}: {
  children?: ReactNode;
  time: number;
}) {
  const [_state, dispatch] = useVideoPlayer();
  return (
    <span
      className="cursor-pointer underline pointer-coarse:relative pointer-coarse:z-[1]"
      onClick={() => {
        dispatch({ type: "SET_VIDEO_TIME", time });
      }}
    >
      {children}
    </span>
  );
}
