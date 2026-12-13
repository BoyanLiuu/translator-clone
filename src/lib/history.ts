import {
  type HistoryRecord,
  getDb,
  historyRecordSchema,
  parseStoredRows,
} from "@/lib/db";

/**
 * The translations the customer committed, newest first.
 *
 * **Only commits are recorded, never debounced results.** Translation runs on
 * every pause, so recording what the pane shows would fill history with the
 * prefixes of every sentence ever typed — "hel", "hell", "hello" — and bury the
 * things a person actually meant to keep. A commit is the customer signalling
 * they are done with this text: blur, Enter, copy, or save.
 */

/** How many entries are kept. The oldest fall off the end. */
export const HISTORY_LIMIT = 100;

export type CommittedTranslation = {
  text: string;
  result: string;
  from: string;
  to: string;
  detectedFrom?: string;
};

/**
 * The identity of a translation: its text and its two languages.
 *
 * **Deterministic, so committing the same thing twice refreshes one entry
 * rather than adding a second.** Looking a phrase up again is the most ordinary
 * thing a customer does, and with a random id per commit, history fills with
 * the same row over and over and the useful older entries fall off the end.
 * `\u0000` cannot occur in a language code or in text a textarea produces, so
 * two different translations cannot collide on one id.
 */
export const entryId = ({
  text,
  from,
  to,
}: Pick<CommittedTranslation, "text" | "from" | "to">): string =>
  `${from}\u0000${to}\u0000${text}`;

/**
 * Records a committed translation, or moves an existing one back to the top.
 * Trims the store to `HISTORY_LIMIT` in the same transaction, so the cap cannot
 * be left unapplied by a tab closing in between.
 */
export const recordHistory = async (
  translation: CommittedTranslation,
): Promise<void> => {
  const db = await getDb();
  const tx = db.transaction("history", "readwrite");
  const store = tx.objectStore("history");

  await store.put({
    ...translation,
    id: entryId(translation),
    at: Date.now(),
  });

  // Counted before the cursor is opened, so the number to drop is settled
  // before anything starts walking the index.
  const overflow = (await store.count()) - HISTORY_LIMIT;
  // Oldest first, so the ones to drop are at the front. Entries written in the
  // same millisecond tie on `at` and are then ordered by key, which is good
  // enough: the cap exists to bound the store, not to arbitrate between two
  // commits a customer made in the same instant.
  let cursor = await store.index("at").openCursor();
  for (let dropped = 0; dropped < overflow && cursor; dropped += 1) {
    await cursor.delete();
    cursor = await cursor.continue();
  }

  await tx.done;
};

/** Reads history newest first. Unreadable rows are skipped, not thrown. */
export const readHistory = async (): Promise<HistoryRecord[]> => {
  const db = await getDb();
  const rows = await db.getAllFromIndex("history", "at");

  // Read through the `at` index, which is ascending, then reversed — so the
  // panel never sorts in memory, which is the whole reason `at` is indexed.
  return parseStoredRows(rows, historyRecordSchema, "history").reverse();
};

/**
 * Filters entries already read, rather than taking the search term into the
 * read.
 *
 * **Searching is not a database question here.** The store is capped at
 * `HISTORY_LIMIT`, so filtering in memory costs nothing — while a search term
 * inside `readHistory` would mean a fresh IndexedDB read on every keystroke,
 * and would leave the panel unable to tell "no history" from "no match",
 * which is the difference between an empty state and a disabled Clear all.
 *
 * The result side is searched too: a customer who remembers the Spanish and
 * not the English should still find the entry.
 */
export const filterEntries = <T extends { text: string; result: string }>(
  entries: readonly T[],
  search: string,
): T[] => {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...entries];

  return entries.filter(
    (entry) =>
      entry.text.toLowerCase().includes(needle) ||
      entry.result.toLowerCase().includes(needle),
  );
};

export const deleteHistoryEntry = async (id: string): Promise<void> => {
  const db = await getDb();
  await db.delete("history", id);
};

export const clearHistory = async (): Promise<void> => {
  const db = await getDb();
  await db.clear("history");
};
