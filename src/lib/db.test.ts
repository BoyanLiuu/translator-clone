import { IDBFactory } from "fake-indexeddb";
import { openDB } from "idb";
import { beforeEach, describe, expect, it } from "vitest";

import {
  DB_VERSION,
  type HistoryRecord,
  getDb,
  resetConnectionForTests,
} from "@/lib/db";

/**
 * The upgrade path, which is the reason history lives in IndexedDB at all.
 *
 * **The failure these tests exist to prevent is a schema change that silently
 * empties a customer's history.** It cannot be caught by using the app, because
 * the developer's own browser upgrades from whatever version they last ran —
 * usually the newest. The only way to meet a browser that is behind is to build
 * one, which is what `openDB(..., 1, ...)` below does.
 *
 * A fresh `IDBFactory` per test, because `fake-indexeddb`'s default instance is
 * shared: one test's version-1 database would otherwise be another test's
 * starting state, and the order of the file would decide whether it passed.
 */
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetConnectionForTests();
});

/** A browser that used the app before Saved translations existed. */
const aVersionOneBrowserWithHistory = async (rows: HistoryRecord[]) => {
  const old = await openDB("translate", 1, {
    upgrade(db) {
      const history = db.createObjectStore("history", { keyPath: "id" });
      history.createIndex("at", "at");
    },
  });

  const tx = old.transaction("history", "readwrite");
  await Promise.all(rows.map((row) => tx.objectStore("history").put(row)));
  await tx.done;

  // Closed, or the upgrade this test is about would be blocked by it — which
  // is a real behaviour, tested separately rather than tripped over here.
  old.close();
};

const row = (id: string, at: number): HistoryRecord => ({
  id,
  text: `text ${id}`,
  result: `result ${id}`,
  from: "en",
  to: "es",
  at,
});

describe("the translate database", () => {
  it("opens a version-1 database at version 2 with every history row intact", async () => {
    await aVersionOneBrowserWithHistory([
      row("a", 1),
      row("b", 2),
      row("c", 3),
    ]);

    const db = await getDb();

    expect(db.version).toBe(DB_VERSION);
    // The whole point. An upgrade step that recreated `history` — or a
    // `createObjectStore` outside its `if (oldVersion < n)` guard — would throw
    // or arrive here with an empty store.
    await expect(db.count("history")).resolves.toBe(3);
    await expect(db.get("history", "b")).resolves.toMatchObject({
      text: "text b",
      result: "result b",
    });
  });

  it("gives that upgraded database the new `saved` store and its index", async () => {
    await aVersionOneBrowserWithHistory([row("a", 1)]);

    const db = await getDb();

    expect([...db.objectStoreNames].sort()).toEqual(["history", "saved"]);
    await expect(db.getAllFromIndex("saved", "savedAt")).resolves.toEqual([]);
  });

  it("runs both upgrade steps on a fresh database", async () => {
    // The mirror of the test above, and the one an `if (oldVersion === 1)`
    // would break: a browser that has never opened the app arrives with
    // `oldVersion` 0 and must still get *both* stores.
    const db = await getDb();

    expect([...db.objectStoreNames].sort()).toEqual(["history", "saved"]);
    expect([
      ...db.transaction("history").objectStore("history").indexNames,
    ]).toEqual(["at"]);
    expect([
      ...db.transaction("saved").objectStore("saved").indexNames,
    ]).toEqual(["savedAt"]);
  });

  it("reuses one connection, because a second would block its own upgrade", async () => {
    // Two independent `openDB` calls from one page are enough to deadlock an
    // upgrade: the older connection blocks it, and both are this tab's.
    const [first, second] = await Promise.all([getDb(), getDb()]);

    expect(first).toBe(second);
  });

  it("reports storage as unavailable when `open` throws synchronously", async () => {
    // `openDB` calls `indexedDB.open()` synchronously, and a browser that
    // refuses storage by throwing from it — Firefox's private browsing has —
    // escapes a promise `.catch` entirely. Unwrapped, the error leaves `getDb`
    // as something nothing recognises and the panels show a working UI over an
    // empty list instead of saying nothing can be kept.
    globalThis.indexedDB = {
      open: () => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    } as unknown as IDBFactory;
    resetConnectionForTests();

    await expect(getDb()).rejects.toThrow(/unavailable/i);
  });

  it("asks for a reload when the stored database is already ahead of this code", async () => {
    // A tab opened or restored from cache *after* a deploy bumped the version,
    // so it never held a connection for `blocking` to fire on. It asks for an
    // older version than the one on disk and is turned away with a
    // `VersionError`.
    const ahead = indexedDB.open("translate", DB_VERSION + 1);
    await new Promise((done) => {
      ahead.onupgradeneeded = () => {};
      ahead.onsuccess = () => done(ahead.result.close());
    });
    resetConnectionForTests();

    // Reported as `StorageUnavailable`, the panel hides the list and says this
    // browser will not store anything — over a database whose rows are all
    // there and which a reload would show.
    await expect(getDb()).rejects.toThrow(/reload/i);
  });

  it("asks for a reload, not storage, once another tab has upgraded it", async () => {
    const db = await getDb();
    expect(db.version).toBe(DB_VERSION);

    // The next deploy: something opens the database at a higher version while
    // this page holds the current one. `blocking` fires, this page gives up its
    // connection, and it can never reopen — its code is older than the data.
    const ahead = indexedDB.open("translate", DB_VERSION + 1);
    await new Promise((done) => {
      ahead.onsuccess = () => done(ahead.result.close());
      ahead.onerror = () => done(undefined);
    });

    // Reported as `StorageUnavailable`, this reads to the customer as "your
    // browser refuses to store anything" — said over a database whose every
    // row is intact and which a reload would show.
    await expect(getDb()).rejects.toThrow(/reload/i);
  });

  it("reports storage as unavailable instead of hanging", async () => {
    // Private browsing modes have historically refused IndexedDB outright. The
    // panels need to be able to say "cannot be saved here"; a promise that
    // never settles leaves them spinning instead.
    // @ts-expect-error — removing a global the environment normally provides
    delete globalThis.indexedDB;
    resetConnectionForTests();

    await expect(getDb()).rejects.toThrow(/unavailable/i);
  });
});
