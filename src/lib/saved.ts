import {
  type SavedRecord,
  getDb,
  parseStoredRows,
  savedRecordSchema,
} from "@/lib/db";
import { type CommittedTranslation, entryId } from "@/lib/history";

/**
 * The translations the customer starred.
 *
 * Its own store rather than a `saved` flag on a history row, which is what
 * makes it the thing that exercises the schema upgrade: `saved` arrives at
 * database version 2, so a browser that already holds version-1 history has to
 * gain a store without losing rows (ARCHITECTURE §6.4). A flag would have been
 * a smaller change and would have taught nothing — and it would also tie a
 * starred phrase's lifetime to a capped list it can fall off the end of.
 *
 * It shares `entryId` with history, so starring a history entry and starring
 * the same translation from the result pane are the same act.
 */
export const saveTranslation = async (
  translation: CommittedTranslation,
): Promise<void> => {
  const db = await getDb();
  await db.put("saved", {
    ...translation,
    id: entryId(translation),
    savedAt: Date.now(),
  });
};

export const unsaveTranslation = async (id: string): Promise<void> => {
  const db = await getDb();
  await db.delete("saved", id);
};

/** Newest first. Unreadable rows are skipped, as in history. */
export const readSaved = async (): Promise<SavedRecord[]> => {
  const db = await getDb();
  const rows = await db.getAllFromIndex("saved", "savedAt");

  return parseStoredRows(rows, savedRecordSchema, "saved").reverse();
};

/** Whether this exact translation is starred, for the star's own state. */
export const isSaved = async (id: string): Promise<boolean> => {
  const db = await getDb();
  return (await db.getKey("saved", id)) !== undefined;
};
