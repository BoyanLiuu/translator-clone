import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb, resetConnectionForTests } from "@/lib/db";
import {
  HISTORY_LIMIT,
  clearHistory,
  deleteHistoryEntry,
  entryId,
  filterEntries,
  readHistory,
  recordHistory,
} from "@/lib/history";

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetConnectionForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const translation = (text: string, to = "es") => ({
  text,
  result: `[${to}] ${text}`,
  from: "en",
  to,
});

describe("history", () => {
  it("records a commit", async () => {
    await recordHistory(translation("hello"));

    await expect(readHistory()).resolves.toMatchObject([
      { text: "hello", result: "[es] hello" },
    ]);
  });

  it("lists newest first", async () => {
    await recordHistory(translation("first"));
    await recordHistory(translation("second"));
    await recordHistory(translation("third"));

    const entries = await readHistory();

    // Read through the `at` index and reversed, so the panel never sorts in
    // memory — which is also why `at` is indexed at all.
    expect(entries.map((entry) => entry.text)).toEqual([
      "third",
      "second",
      "first",
    ]);
  });

  it("refreshes an existing entry instead of adding a second", async () => {
    await recordHistory(translation("hello"));
    await recordHistory(translation("goodbye"));
    await recordHistory(translation("hello"));

    const entries = await readHistory();

    // Looking a phrase up again is the most ordinary thing a customer does.
    // With a random id per commit, history fills with the same row and the
    // useful older entries fall off the end of the cap.
    expect(entries.map((entry) => entry.text)).toEqual(["hello", "goodbye"]);
  });

  it("treats the same text into a different language as a different entry", async () => {
    await recordHistory(translation("hello", "es"));
    await recordHistory(translation("hello", "fr"));

    // The identity is the text *and* both languages. Keyed on text alone, the
    // French translation would overwrite the Spanish one.
    await expect(readHistory()).resolves.toHaveLength(2);
  });

  it("keeps the cap, dropping the oldest", async () => {
    // A clock that always moves forward. Without this the loop below writes
    // many entries inside one millisecond, they tie on `at`, and the index
    // orders the tie by key — so "phrase 10" sorts before "phrase 2" and which
    // entries get dropped depends on how fast the machine ran the test. The
    // first version of this test passed for that reason rather than on merit.
    let clock = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => (clock += 1000));

    for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
      await recordHistory(translation(`phrase ${index}`));
    }

    const entries = await readHistory();

    expect(entries).toHaveLength(HISTORY_LIMIT);
    expect(entries[0].text).toBe(`phrase ${HISTORY_LIMIT + 4}`);
    // Unbounded, this grows for as long as the customer uses the app, and
    // every panel open reads all of it.
    expect(entries.at(-1)?.text).toBe("phrase 5");
  });

  it("searches the text and the translation", async () => {
    await recordHistory(translation("good morning"));
    await recordHistory(translation("good night"));
    const entries = await readHistory();

    expect(filterEntries(entries, "morning")).toHaveLength(1);
    // The result side too: a customer who remembers the Spanish and not the
    // English should still find the entry.
    expect(filterEntries(entries, "[es] good")).toHaveLength(2);
    expect(filterEntries(entries, "nothing here")).toHaveLength(0);
    // An empty term is not a filter, so the panel can tell "no history" from
    // "no match" — which is what decides whether Clear all is available.
    expect(filterEntries(entries, "   ")).toHaveLength(2);
  });

  it("skips an unreadable record instead of throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await recordHistory(translation("fine"));

    // What a hand-edited value or a row written by older code looks like.
    const db = await getDb();
    await db.put("history", {
      id: "broken",
      text: "broken",
      // @ts-expect-error — deliberately the wrong type, which is the point
      result: 42,
      from: "en",
      to: "es",
      at: Date.now(),
    });

    // One bad row must not cost the customer every readable one — and it must
    // not throw inside the panel, because it would do so again on every open.
    await expect(readHistory()).resolves.toMatchObject([{ text: "fine" }]);
    expect(warn).toHaveBeenCalled();
  });

  it("deletes one entry and clears them all", async () => {
    await recordHistory(translation("keep"));
    await recordHistory(translation("remove"));

    await deleteHistoryEntry(entryId(translation("remove")));
    await expect(readHistory()).resolves.toMatchObject([{ text: "keep" }]);

    await clearHistory();
    await expect(readHistory()).resolves.toEqual([]);
  });
});
