import { useEffect, useState } from "react";

import { momentService } from "../services/momentService";
import { MomentImage } from "./MomentImage";
import { MomentVideo } from "./MomentVideo";

interface MomentMediaTileProps {
  mediaId: string;
  variant?: "thumbnail" | "original";
  className?: string;
  alt?: string;
}

/** Chooses the image or video renderer from persisted media metadata. */
export function MomentMediaTile({
  mediaId,
  variant = "thumbnail",
  className = "",
  alt = "",
}: MomentMediaTileProps) {
  const [isVideo, setIsVideo] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    setIsVideo(null);
    momentService
      .getMediaMetadata(mediaId)
      .then((media) => {
        if (active) setIsVideo(media?.type === "video");
      })
      .catch(() => {
        if (active) setIsVideo(false);
      });
    return () => {
      active = false;
    };
  }, [mediaId]);

  if (isVideo === null) {
    return <span className={`rf-moment-media-loading ${className}`} aria-hidden="true" />;
  }
  if (isVideo) {
    return <MomentVideo mediaId={mediaId} variant={variant} className={className} />;
  }
  return <MomentImage mediaId={mediaId} variant={variant} className={className} alt={alt} />;
}
