import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { getDatabase } from "../src/database/database";
import { folderRepository } from "../src/features/collections/repositories/folderRepository";
import { momentService } from "../src/features/moments/services/momentService";

describe("unified folders", () => {
  it("creates exactly one default folder per type", async () => {
    const defaults = await folderRepository.getOrCreateOwner();
    expect(defaults.PLACE_COLLECTION.isDefault).toBe(true);
    expect(defaults.JOURNEY_COLLECTION.isDefault).toBe(true);
    expect(defaults.PLACE_COLLECTION.type).toBe("PLACE_COLLECTION");
    const again = await folderRepository.getOrCreateOwner();
    expect(again.PLACE_COLLECTION.id).toBe(defaults.PLACE_COLLECTION.id);
    expect(again.JOURNEY_COLLECTION.id).toBe(defaults.JOURNEY_COLLECTION.id);
  });

  it("rejects duplicate names in the same type and protects defaults", async () => {
    const custom = await folderRepository.create("PLACE_COLLECTION", "咖啡馆");
    await expect(
      folderRepository.create("PLACE_COLLECTION", " 咖啡馆 "),
    ).rejects.toThrow("FOLDER_NAME_DUPLICATE");
    const renamed = await folderRepository.rename(custom.id, "喜欢的地方");
    expect(renamed.name).toBe("喜欢的地方");
    const defaults = await folderRepository.getOrCreateOwner();
    await expect(
      folderRepository.deleteAndMoveToDefault(defaults.PLACE_COLLECTION.id),
    ).rejects.toThrow("DEFAULT_FOLDER_CANNOT_DELETE");
  });

  it("moves Moments to the default place folder when a custom folder is deleted", async () => {
    const defaultFolders = await folderRepository.getOrCreateOwner();
    const custom = await folderRepository.create("PLACE_COLLECTION", "临时目录");
    const moment = await momentService.createAndSave({ text: "目录迁移测试" });
    const db = await getDatabase();
    const stored = await db.get("moments", moment.id);
    expect(stored).toBeTruthy();
    await db.put("moments", { ...stored!, folderId: custom.id });
    await folderRepository.deleteAndMoveToDefault(custom.id);
    const after = await db.get("moments", moment.id);
    expect(after?.folderId).toBe(defaultFolders.PLACE_COLLECTION.id);
    await momentService.deleteMoment(moment.id);
  });

  it("saves a Moment into an explicit folder and tracks recents separately", async () => {
    const defaults = await folderRepository.getOrCreateOwner();
    const place = await folderRepository.create("PLACE_COLLECTION", "这次保存的目录");
    const journey = await folderRepository.create("JOURNEY_COLLECTION", "旅程目录");
    await folderRepository.recordRecent("JOURNEY_COLLECTION", journey.id);
    const moment = await momentService.createAndSave({
      text: "指定收藏目录",
      folderId: place.id,
    });
    expect(moment.folderId).toBe(place.id);
    expect((await folderRepository.getRecent("PLACE_COLLECTION"))?.id).toBe(place.id);
    expect((await folderRepository.getRecent("JOURNEY_COLLECTION"))?.id).toBe(journey.id);

    await folderRepository.moveMoments([moment.id], defaults.PLACE_COLLECTION.id);
    await expect((getDatabase()).then((db) => db.get("moments", moment.id))).resolves.toMatchObject({
      folderId: defaults.PLACE_COLLECTION.id,
    });
    await expect(
      folderRepository.moveMoments([moment.id], journey.id),
    ).rejects.toThrow("FOLDER_TYPE_MISMATCH");
    await momentService.deleteMoment(moment.id);
    await folderRepository.deleteAndMoveToDefault(place.id);
    await folderRepository.deleteAndMoveToDefault(journey.id);
  });

  it("moves an ended Journey without changing another folder type", async () => {
    const place = await folderRepository.create("PLACE_COLLECTION", "只放地点");
    const journeyFolder = await folderRepository.create("JOURNEY_COLLECTION", "只放旅程");
    const db = await getDatabase();
    const timestamp = new Date().toISOString();
    await db.put("journeys", {
      id: "journey-folder-target-test",
      ownerId: "test-owner",
      title: "测试旅程",
      tripId: null,
      folderId: journeyFolder.id,
      schemaVersion: 1,
      revision: 1,
      status: "ended",
      startedAt: timestamp,
      endedAt: timestamp,
      endReason: "manual",
      timezoneId: "Asia/Shanghai",
      updatedAt: timestamp,
      deletedAt: null,
    });
    await expect(
      folderRepository.moveJourneys(["journey-folder-target-test"], place.id),
    ).rejects.toThrow("FOLDER_TYPE_MISMATCH");
    const defaults = await folderRepository.getOrCreateOwner();
    await folderRepository.moveJourneys(
      ["journey-folder-target-test"],
      defaults.JOURNEY_COLLECTION.id,
    );
    expect((await db.get("journeys", "journey-folder-target-test"))?.folderId).toBe(
      defaults.JOURNEY_COLLECTION.id,
    );
    await db.delete("journeys", "journey-folder-target-test");
    await folderRepository.deleteAndMoveToDefault(place.id);
    await folderRepository.deleteAndMoveToDefault(journeyFolder.id);
  });
});
