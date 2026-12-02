import { useEffect, useState } from "react";

import { momentService } from "../services/momentService";

interface MomentImageProps {
  mediaId: string;
  variant?: "thumbnail" | "original";
  className?: string;
  alt?: string;
}

/**
 * Blob-backed image. Object URLs are created only for rendering and revoked
 * when the component unmounts or the media id changes.
 */
export function MomentImage({
  mediaId,
  variant = "thumbnail",
  className = "",
  alt = "",
}: MomentImageProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setFailed(false);
    momentService
      .getMediaBlob(mediaId)
      .then((record) => {
        if (!active || !record) {
          if (active) setFailed(true);
          return;
        }
        const blob =
          variant === "thumbnail"
            ? record.thumbnailBlob ?? record.originalBlob
            : record.originalBlob;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId, variant]);

  if (failed) {
    return (
      <span
        className={`rf-moment-media-fallback ${className}`}
        aria-label="图片无法读取"
      />
    );
  }
  if (!url) {
    return <span className={`rf-moment-media-loading ${className}`} aria-hidden="true" />;
  }
  return <img src={url} alt={alt} loading="lazy" className={className} />;
}
