"use client";

import { useEffect, useId, useRef, useState } from "react";
import { errorProps, Errors } from "../..";
import { FileInput } from "../File";
import { CheckboxInput } from "../Checkbox";
import { StickyVideoPlayer } from "../../../StickyVideoPlayer";

export function VideoInput({
  defaultVideo,
  videoToImport,
  errors,
  label,
  name,
  id,
  clearVideoName = "clearVideo",
  initial,
  previewTitle = "Video preview",
}: {
  defaultVideo?: string;
  videoToImport?: string;
  errors?: string[] | undefined;
  label: string;
  name: string;
  clearVideoName?: string;
  id?: string;
  /** The preview player's accessible name (46b): "Video: Apple Pie". */
  previewTitle?: string;
  /**
   * What the field held before its form remounted (a recipe fill, 45b):
   * the mode, the URL text, a picked file, the remove box. Read at mount.
   */
  initial?: {
    mode?: "file" | "url";
    url?: string;
    file?: File;
    clear?: boolean;
  };
}) {
  const [inputMode, setInputMode] = useState<"file" | "url">(() => {
    if (initial?.mode) return initial.mode;
    if (defaultVideo?.startsWith("http") || videoToImport) {
      return "url";
    }
    return "file";
  });

  const [urlValue, setUrlValue] = useState(() => {
    if (initial?.url !== undefined) {
      return initial.url;
    } else if (defaultVideo?.startsWith("http")) {
      return defaultVideo;
    } else if (videoToImport) {
      return videoToImport;
    }
    return "";
  });

  const [urlError, setUrlError] = useState("");
  /* The URL box's own check and what the save said, one of each. */
  const urlErrors = [
    ...new Set([...(urlError ? [urlError] : []), ...(errors ?? [])]),
  ];
  const ownId = useId();
  const urlId = id ?? ownId;
  const [validatedUrl, setValidatedUrl] = useState(() => {
    if (initial?.url !== undefined) {
      return URL.canParse(initial.url) ? initial.url : "";
    }
    // Initialize with default or imported URL if valid
    if (defaultVideo?.startsWith("http")) {
      return defaultVideo;
    } else if (videoToImport) {
      return videoToImport;
    }
    return "";
  });
  const [videoPreviewURL, setVideoPreviewURL] = useState<string | undefined>(
    () => (initial?.file ? URL.createObjectURL(initial.file) : undefined),
  );

  const [lastVideoToImport, setLastVideoToImport] = useState(videoToImport);
  if (videoToImport !== lastVideoToImport) {
    // Handle video import - switch to URL mode when videoToImport is set
    if (videoToImport) {
      setInputMode("url");
      setUrlValue(videoToImport);
      setValidatedUrl(videoToImport);
    }
    setLastVideoToImport(videoToImport);
  }

  const [lastDefaultVideo, setLastDefaultVideo] = useState(defaultVideo);
  if (defaultVideo !== lastDefaultVideo) {
    // Handle default video - switch to URL mode if it's a URL
    if (defaultVideo?.startsWith("http")) {
      setInputMode("url");
      setUrlValue(defaultVideo);
      setValidatedUrl(defaultVideo);
    }
    setLastDefaultVideo(defaultVideo);
  }

  useEffect(() => {
    if (videoPreviewURL) {
      return () => {
        URL.revokeObjectURL(videoPreviewURL);
      };
    }
  }, [videoPreviewURL]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  /* Start holding the carried file, as if it had been picked (the one way
   * a script may fill a file input; its preview is the state's first value). */
  const initialFile = initial?.file;
  useEffect(() => {
    const input = fileInputRef.current;
    if (!initialFile || !input || typeof DataTransfer === "undefined") return;
    const transfer = new DataTransfer();
    transfer.items.add(initialFile);
    input.files = transfer.files;
  }, [initialFile]);

  const validateUrl = (url: string) => {
    if (!url) {
      setUrlError("");
      setValidatedUrl("");
      return true;
    }
    try {
      new URL(url);
      setUrlError("");
      setValidatedUrl(url);
      return true;
    } catch {
      setUrlError("Invalid URL format");
      setValidatedUrl("");
      return false;
    }
  };

  const handleModeChange = (mode: "file" | "url") => {
    setInputMode(mode);
    // Clear the other mode's data
    if (mode === "file") {
      setUrlValue("");
      setUrlError("");
    } else {
      setVideoPreviewURL(undefined);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const showPreview =
    (inputMode === "file" && videoPreviewURL) ||
    (inputMode === "file" &&
      defaultVideo &&
      !defaultVideo.startsWith("http")) ||
    (inputMode === "url" && validatedUrl && !urlError);

  const previewSrc =
    inputMode === "file"
      ? videoPreviewURL ||
        (defaultVideo && !defaultVideo.startsWith("http") ? defaultVideo : "")
      : validatedUrl;

  return (
    <>
      {/* Radio buttons for mode selection */}
      <fieldset className="mb-4">
        <legend className="font-medium mb-2">{label}</legend>
        <div className="flex gap-4">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={`${name}-mode`}
              value="file"
              checked={inputMode === "file"}
              onChange={() => handleModeChange("file")}
            />
            <span>Upload File</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={`${name}-mode`}
              value="url"
              checked={inputMode === "url"}
              onChange={() => handleModeChange("url")}
            />
            <span>Enter URL</span>
          </label>
        </div>
      </fieldset>

      {/* Conditional input based on mode */}
      {inputMode === "file" ? (
        <FileInput
          label={label}
          /* The legend above already says it: the file input keeps its name
           * for assistive tech, and the page says "Video" once. */
          labelClassName="sr-only"
          name={name}
          id={id}
          errors={errors}
          ref={fileInputRef}
          onChange={(e) => {
            const videosToUpload = e.target?.files;
            if (!videosToUpload) {
              return;
            }
            const previewVideo = videosToUpload[0];
            if (!previewVideo) {
              return;
            }
            const previewURL = URL.createObjectURL(previewVideo);
            setVideoPreviewURL(previewURL);
          }}
        />
      ) : (
        <div>
          <input
            type="text"
            id={id}
            value={urlValue}
            onChange={(e) => {
              setUrlValue(e.target.value);
            }}
            onBlur={() => {
              validateUrl(urlValue);
            }}
            className="px-2 py-1 border rounded w-full aria-invalid:border-destructive"
            placeholder="https://www.youtube.com/watch?v=..."
            aria-label="Video URL"
            {...errorProps({ id: urlId, errors: urlErrors })}
          />
          <Errors id={urlId} errors={urlErrors} />
          {/* Hidden input to submit the URL value */}
          <input type="hidden" name="videoUrl" value={urlValue} />
          {videoToImport && (
            <input type="hidden" name="videoImportUrl" value={videoToImport} />
          )}
        </div>
      )}

      {/* Video preview */}
      {showPreview && previewSrc && (
        <>
          {/*
           * Keyed by the source: a new URL gets a new player element rather
           * than a `src` change on the old one (40f). youtube-video-element
           * resolves its fresh `loadComplete` from the *old* player's
           * `onReady` when the URL changes before that player is ready, then
           * calls `unMute()` on a new player that has no methods yet — a
           * client exception, and the edit form never submitted.
           */}
          <StickyVideoPlayer
            key={previewSrc}
            src={previewSrc}
            className="w-full"
            poster=""
            title={previewTitle}
          />
          {inputMode === "file" && videoPreviewURL && (
            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.value = "";
                  setVideoPreviewURL(undefined);
                }
              }}
            >
              Cancel upload
            </button>
          )}
        </>
      )}

      {/* Clear video checkbox (only for existing videos) */}
      {defaultVideo && inputMode === "file" && !videoPreviewURL ? (
        <CheckboxInput
          name={clearVideoName}
          label="Remove Video"
          defaultChecked={initial?.clear}
        />
      ) : null}
    </>
  );
}
