import { useEffect, useState } from "react";

import { momentService } from "../services/momentService";

interface MomentVideoProps {
  mediaId: string;
  variant?: "thumbnail" | "original";
  className?: string;
}

/**
 * Blob-backed video. Thumbnails keep the grid light and show a play affordance;
 * the original variant exposes native controls in the lightbox/detail view.
 */
export function MomentVideo({
  mediaId,
  variant = "thumbnail",
  className = "",
}: MomentVideoProps) {
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let nextVideoUrl: string | null = null;
    let nextPosterUrl: string | null = null;
    setVideoUrl(null);
    setPosterUrl(null);
    setFailed(false);
    momentService
      .getMediaBlob(mediaId)
      .then((record) => {
        if (!active || !record) {
          if (active) setFailed(true);
          return;
        }
        nextVideoUrl = URL.createObjectURL(record.originalBlob);
        if (record.thumbnailBlob) {
          nextPosterUrl = URL.createObjectURL(record.thumbnailBlob);
        }
        setVideoUrl(nextVideoUrl);
        setPosterUrl(nextPosterUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (nextVideoUrl) URL.revokeObjectURL(nextVideoUrl);
      if (nextPosterUrl) URL.revokeObjectURL(nextPosterUrl);
    };
  }, [mediaId]);

  if (failed) {
    return <span className={`rf-moment-media-fallback ${className}`} aria-label="视频无法读取" />;
  }
  if (!videoUrl) {
    return <span className={`rf-moment-media-loading ${className}`} aria-hidden="true" />;
  }

  return (
    <span className={`rf-moment-video rf-moment-video--${variant} ${className}`}>
      <video
        src={videoUrl}
        poster={posterUrl ?? undefined}
        controls={variant === "original"}
        playsInline
        muted={variant !== "original"}
        preload="metadata"
      />
      {variant !== "original" && (
        <span className="rf-moment-video__play" aria-hidden="true">
          <i />
        </span>
      )}
    </span>
  );
}
