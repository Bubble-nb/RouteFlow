export type JournalMood = "calm" | "joy" | "tired" | "wonder";

export interface JournalLocation {
  name: string;
  longitude: number;
  latitude: number;
  coordinateSystem: "GCJ-02";
}

export interface JournalEntry {
  id: string;
  schemaVersion: 1;
  tripId: string | null;
  title: string;
  text: string;
  mood: JournalMood;
  createdAt: string;
  photo: Blob | null;
  location: JournalLocation | null;
}
