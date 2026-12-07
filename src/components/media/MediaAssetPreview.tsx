import { Film, Volume2 } from "lucide-react";
import type { MediaAsset } from "@/lib/api";
import { CHECKERBOARD_STYLE } from "@/lib/media/format";
import { cn } from "@/lib/cn";

interface Props {
  asset: Pick<MediaAsset, "mediaKind" | "url" | "title">;
  /** Interactive controls render in detail views; grid thumbnails stay lightweight. */
  interactive?: boolean;
  className?: string;
}

/** Checkerboard preview surface for transparent PNG/WebP/WebM graphics, video, and audio. */
export function MediaAssetPreview({ asset, interactive = false, className }: Props) {
  if (asset.mediaKind === "image") {
    return (
      <div
        style={CHECKERBOARD_STYLE}
        className={cn("relative flex items-center justify-center overflow-hidden", className)}
      >
        <img
          src={asset.url}
          alt={asset.title}
          loading="lazy"
          decoding="async"
          className="max-h-full max-w-full object-contain"
        />
      </div>
    );
  }

  if (asset.mediaKind === "video") {
    return (
      <div
        style={CHECKERBOARD_STYLE}
        className={cn("relative flex items-center justify-center overflow-hidden", className)}
      >
        {interactive ? (
          <video
            src={asset.url}
            controls
            loop
            playsInline
            preload="metadata"
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <>
            <video
              src={asset.url}
              muted
              playsInline
              preload="metadata"
              className="max-h-full max-w-full object-contain pointer-events-none"
            />
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
              <span className="flex size-9 items-center justify-center rounded-full bg-black/70 text-white">
                <Film size={16} aria-hidden="true" />
              </span>
            </span>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-center gap-2 overflow-hidden bg-bg3 px-3",
        className,
      )}
    >
      <Volume2 size={interactive ? 28 : 24} aria-hidden="true" className="text-brand" />
      {interactive ? (
        <audio src={asset.url} controls preload="metadata" className="w-full max-w-sm" />
      ) : (
        <span className="font-mono text-[11px] text-text-secondary">Audio clip</span>
      )}
    </div>
  );
}
