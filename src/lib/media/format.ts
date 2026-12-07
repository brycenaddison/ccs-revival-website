/** Shared formatting, Markdown image syntax, and local media inspection helpers. */

import type { CSSProperties } from "react";
import { MEDIA_TITLE_MAX } from "../api";

/** Formats a byte count into a concise binary size label. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`;
  return `${Math.round(bytes)} B`;
}

/** Formats milliseconds into `m:ss` for video and audio badges. */
export function formatDurationMs(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Formats a clean default asset title from a local filename. */
export function titleFromFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^.]+$/, "");
  const cleaned = withoutExt.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return (cleaned || filename.trim() || "Untitled asset").slice(0, MEDIA_TITLE_MAX);
}

/** Escapes alt text and URL into Markdown image syntax, reusing `Markdown.tsx`'s `"width=N"` rule. */
export function formatMarkdownImage(
  url: string,
  alt: string,
  width?: number | null,
): string {
  const cleanAlt = alt.replace(/[\r\n]+/g, " ").replace(/[[\]]/g, "").trim();
  const cleanUrl = url
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/[\s<>\\()]/g, ch =>
      encodeURIComponent(ch).replace(/\(/g, "%28").replace(/\)/g, "%29"),
    );
  const w = width !== null && width !== undefined && Number.isInteger(width) && width >= 1 && width <= 9999
    ? ` "width=${width}"`
    : "";
  return `![${cleanAlt}](${cleanUrl}${w})`;
}

/** Parses a comma-separated tag input into normalized unique tags. */
export function parseTagInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const tag = part.trim().toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Measures optional advisory dimensions and duration for local video or audio files.
 * Images are parsed from headers on the server, so this returns empty metadata for them.
 */
export function measureLocalMedia(
  file: File,
): Promise<{ width?: number; height?: number; durationMs?: number }> {
  const isVideo = file.type.startsWith("video/");
  const isAudio = file.type.startsWith("audio/");
  if (!isVideo && !isAudio) return Promise.resolve({});

  return new Promise(resolve => {
    const objectUrl = URL.createObjectURL(file);
    const el = document.createElement(isVideo ? "video" : "audio");
    let settled = false;

    const finish = (meta: { width?: number; height?: number; durationMs?: number }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(meta);
    };

    const timer = window.setTimeout(() => finish({}), 5_000);

    el.preload = "metadata";
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const durationMs =
        Number.isFinite(el.duration) && el.duration >= 0
          ? Math.round(el.duration * 1000)
          : undefined;
      if (isVideo) {
        const video = el as HTMLVideoElement;
        finish({
          ...(video.videoWidth > 0 ? { width: video.videoWidth } : {}),
          ...(video.videoHeight > 0 ? { height: video.videoHeight } : {}),
          ...(durationMs !== undefined ? { durationMs } : {}),
        });
      } else {
        finish(durationMs !== undefined ? { durationMs } : {});
      }
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      finish({});
    };
    el.src = objectUrl;
  });
}

/** Inline checkerboard CSS style for transparent PNG/WebP/WebM previews on both themes. */
export const CHECKERBOARD_STYLE: CSSProperties = {
  backgroundColor: "var(--bg3)",
  backgroundImage:
    "linear-gradient(45deg, var(--border) 25%, transparent 25%), linear-gradient(-45deg, var(--border) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--border) 75%), linear-gradient(-45deg, transparent 75%, var(--border) 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
};
