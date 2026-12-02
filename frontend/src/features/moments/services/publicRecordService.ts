import type { Moment } from "../../../database/types";
import { api } from "../../../services/api";
import { momentService } from "./momentService";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Publishes or hides the public copy of a saved Moment, then records the
 * choice in the local Moment. Local editing stays authoritative; the server
 * only receives fields the account deliberately made public.
 */
export async function setMomentVisibility(
  moment: Moment,
  makePublic: boolean,
): Promise<Moment> {
  if (makePublic) {
    let coverDataUrl: string | null = null;
    const mediaList = await momentService.getMediaList(moment.id);
    const imageMedia = mediaList.find((item) => item.type === "image");
    const videoWithPoster = mediaList.find(
      (item) => item.type === "video" && item.thumbnailAvailable,
    );
    const coverMedia = imageMedia ?? videoWithPoster;
    if (coverMedia) {
      const blobs = await momentService.getMediaBlob(coverMedia.id);
      const cover =
        coverMedia.type === "video"
          ? blobs?.thumbnailBlob
          : blobs?.thumbnailBlob ?? blobs?.originalBlob;
      if (cover && cover.size <= 480_000) {
        coverDataUrl = await blobToDataUrl(cover);
      }
    }
    await api.publishRecord(moment.id, {
      isPublic: true,
      text: moment.text ?? "",
      occurredAt: moment.occurredAt,
      placeName: moment.location?.placeName ?? moment.location?.address ?? null,
      mediaCount: moment.mediaIds.length,
      coverDataUrl,
    });
  } else {
    await api.publishRecord(moment.id, { isPublic: false });
  }
  return momentService.updateMoment(moment.id, {
    visibility: makePublic ? "public" : "private",
  });
}

export async function unpublishMoment(localMomentId: string): Promise<void> {
  await api.publishRecord(localMomentId, { isPublic: false });
}
