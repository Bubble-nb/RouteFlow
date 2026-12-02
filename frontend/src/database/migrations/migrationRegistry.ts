/**
 * Database migrations are intentionally centralised by IndexedDB version.
 * v1 trips, v2 edit snapshots, v3 journal, v4 local-user foundation.
 */
export const DATABASE_VERSION = 11;

export const DATABASE_MIGRATIONS: Readonly<
  Record<number, { title: string; stores: readonly string[] }>
> = {
  1: { title: "trips", stores: ["trips"] },
  2: { title: "edit snapshots", stores: ["history"] },
  3: { title: "journal", stores: ["journal"] },
  4: {
    title: "local user + local data foundation",
    stores: [
      "local_users",
      "user_preferences",
      "trip_drafts",
      "edit_history",
      "app_sessions",
      "app_metadata",
      "temporary_assets",
    ],
  },
  5: {
    title: "moments + moment media",
    stores: ["moments", "momentMedia", "momentMediaBlobs"],
  },
  6: {
    title: "memory collections",
    stores: ["memory_collections", "memory_collection_items"],
  },
  7: {
    title: "foreground journey tracking",
    stores: [
      "journeys",
      "track_points",
      "track_segments",
      "journey_gaps",
      "journey_moments",
      "journey_checkpoints",
      "journey_folders",
    ],
  },
  8: {
    title: "unified place/journey collection folders",
    stores: ["folders"],
  },
  9: {
    title: "travel journals",
    stores: [
      "travel_journals",
      "journal_journeys",
      "journal_moments",
      "journal_blocks",
    ],
  },
  10: {
    title: "creative works",
    stores: ["creative_works", "creative_versions"],
  },
  11: {
    title: "schema self-repair for field workspaces",
    stores: ["*core stores*"],
  },
};
