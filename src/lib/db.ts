import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import { type ZodType, z } from "zod";

/**
 * The browser database behind History and Saved, and the one place in this
 * project where **data has to survive a change to its own shape**
 * (ARCHITECTURE §6.4).
 *
 * That is the whole reason history is here rather than in `localStorage`
 * alongside the preferences and the query cache. `localStorage` has no
 * versioning: changing a record's shape means hand-written migration code or
 * losing what the customer kept. IndexedDB runs `upgrade` whenever the stored
 * version is older than the code's, and runs **every** intervening step in
 * order, so a browser several versions behind replays the history of the schema
 * and arrives intact.
 *
 * The schema changes inside this project rather than hypothetically: version 1
 * creates `history`, version 2 adds `saved`. A browser that used the app before
 * Saved existed must come back with its history untouched, and
 * `db.test.ts` builds exactly that browser.
 */
const NAME = "translate";

/**
 * **Bump this, and add an `if (oldVersion < n)` block below. Never edit an
 * existing block.** The blocks are a replay log: a browser at version 1 runs
 * every step from 2 onward, so editing step 2 changes what happens to a
 * customer who has not opened the app since step 1 — and leaves the browsers
 * that already ran the old step 2 in a state nothing describes.
 */
export const DB_VERSION = 2;

/**
 * What both stores hold, and **the only definition of it.**
 *
 * The schemas live here with the database rather than beside each store,
 * because `TranslateDb` below needs the same shapes to type what `idb` reads
 * and writes. Declared twice — once as a type for `idb`, once as a schema for
 * the parse — nothing would check that the two agreed, and the parse is what
 * decides whether a stored row is usable.
 */
const keptTranslation = {
  id: z.string(),
  text: z.string(),
  result: z.string(),
  from: z.string(),
  to: z.string(),
  detectedFrom: z.string().optional(),
};

export const historyRecordSchema = z.object({
  ...keptTranslation,
  /** Epoch milliseconds. Indexed, so the panel lists newest first. */
  at: z.number(),
});

export const savedRecordSchema = z.object({
  ...keptTranslation,
  /** Epoch milliseconds. Indexed, so Saved lists newest first. */
  savedAt: z.number(),
});

export type HistoryRecord = z.infer<typeof historyRecordSchema>;
export type SavedRecord = z.infer<typeof savedRecordSchema>;

/**
 * Parses rows read out of a store, skipping any it cannot read.
 *
 * **Storage is input this session did not write** — a hand-edited value, a row
 * from a half-finished upgrade, or a shape an older version of the code wrote.
 * After a correct upgrade a failure here means a bug, which is worth logging
 * and not worth blanking a whole panel over: one unreadable row would otherwise
 * cost the customer every readable one.
 */
export const parseStoredRows = <T>(
  rows: readonly unknown[],
  schema: ZodType<T>,
  store: string,
): T[] => {
  const parsed: T[] = [];

  for (const row of rows) {
    const result = schema.safeParse(row);
    if (result.success) {
      parsed.push(result.data);
    } else {
      console.warn(`[${store}] skipped an unreadable record`);
    }
  }

  return parsed;
};

export type TranslateDb = DBSchema & {
  history: {
    key: string;
    value: HistoryRecord;
    indexes: { at: number };
  };
  saved: {
    key: string;
    value: SavedRecord;
    indexes: { savedAt: number };
  };
};

/** Raised when IndexedDB cannot be used at all, so callers can say so. */
export class StorageUnavailable extends Error {
  constructor(cause?: unknown) {
    super("IndexedDB is unavailable");
    this.name = "StorageUnavailable";
    this.cause = cause;
  }
}

/**
 * Raised once this page's connection has been given up so another tab could
 * upgrade the database.
 *
 * **It is not the same as storage being unavailable, and the difference is what
 * the customer is told.** After `blocking` fires, this page is running code
 * older than the database on disk: reopening would ask for a version lower than
 * the stored one and get a `VersionError`. Reported as `StorageUnavailable`
 * that reads as "this browser refuses to store anything" — while every row is
 * sitting there intact and a reload would show them.
 */
export class NeedsReload extends Error {
  constructor() {
    super("The database was upgraded by another tab; this page must reload");
    this.name = "NeedsReload";
  }
}

let connection: Promise<IDBPDatabase<TranslateDb>> | undefined;
/** Set once `blocking` has fired, after which this page cannot reopen. */
let superseded = false;

/**
 * Opens the database, running any upgrade steps the browser has not seen.
 *
 * The connection is memoised because an upgrade cannot run while an older
 * connection is open — including one this tab opened itself. Two independent
 * `openDB` calls from one page are enough to block each other.
 */
export const getDb = (): Promise<IDBPDatabase<TranslateDb>> => {
  if (connection) return connection;
  if (superseded) return Promise.reject(new NeedsReload());

  if (typeof indexedDB === "undefined") {
    return Promise.reject(new StorageUnavailable());
  }

  // **Wrapped in `try`, because `openDB` calls `indexedDB.open()`
  // synchronously.** A browser that refuses storage by *throwing* from `open`
  // — Firefox's private browsing has done so — would otherwise escape past the
  // `.catch` below and out of `getDb` as something nothing recognises, leaving
  // the panels showing a working UI over an empty list.
  try {
    connection = openDB<TranslateDb>(NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        // Version 1 — the original schema.
        if (oldVersion < 1) {
          const history = db.createObjectStore("history", { keyPath: "id" });
          history.createIndex("at", "at");
        }

        // Version 2 — Saved translations. **It only creates; it does not touch
        // `history`.** That is what makes the upgrade safe for a browser that
        // already holds version-1 rows, and it is the failure this whole
        // milestone exists to prevent: a schema change that silently empties a
        // customer's history.
        if (oldVersion < 2) {
          const saved = db.createObjectStore("saved", { keyPath: "id" });
          saved.createIndex("savedAt", "savedAt");
        }

        // **Nothing here may `await` anything that is not this database.** The
        // upgrade transaction commits as soon as it has nothing pending, so a
        // `fetch`, a timer, or any other unrelated promise ends it halfway —
        // silently, leaving a half-built schema and no error.
      },

      /**
       * This tab is holding an older version open while another tab tries to
       * upgrade. Closing the connection lets that upgrade proceed — and from
       * then on this page cannot use the database again, because its code is
       * the older version. `superseded` is what makes every later call say so
       * instead of trying to reopen and failing with a `VersionError`.
       */
      blocking() {
        void connection?.then((db) => db.close());
        connection = undefined;
        superseded = true;
        onBlocking?.();
      },

      /**
       * The reverse: *this* tab is trying to upgrade and another tab will not
       * let go. Unhandled, `openDB` never resolves — so this does not fix the
       * waiting, it only tells the customer which tab to close so that the
       * upgrade can finish and the promise can settle.
       */
      blocked() {
        onBlocked?.();
      },
    }).catch((error: unknown) => {
      // Forget the rejected promise so a later attempt is not permanently
      // served the same failure.
      connection = undefined;

      // **A `VersionError` means the stored database is newer than this code,
      // not that storage is refused.** `blocking` covers the tab that was
      // holding a connection when another upgraded; this covers the one that
      // was not — a tab opened or reloaded from cache after a deploy bumped
      // the version, which asks for an older version and is turned away. Both
      // end the same way, with a reload, and neither is "this browser will not
      // let the app store anything" said over intact data.
      if (error instanceof DOMException && error.name === "VersionError") {
        superseded = true;
        throw new NeedsReload();
      }

      // Private browsing modes have historically refused IndexedDB outright.
      throw new StorageUnavailable(error);
    });
  } catch (error) {
    connection = undefined;
    return Promise.reject(new StorageUnavailable(error));
  }

  return connection;
};

let onBlocking: (() => void) | undefined;
let onBlocked: (() => void) | undefined;

/**
 * Registers what the UI should do about the two multi-tab outcomes. Set by the
 * component that owns the panels, so the messages live with the markup rather
 * than here.
 */
export const setMultiTabHandlers = (handlers: {
  onBlocking?: () => void;
  onBlocked?: () => void;
}) => {
  onBlocking = handlers.onBlocking;
  onBlocked = handlers.onBlocked;
};

/** Test-only: drops the memoised connection so each test opens its own. */
export const resetConnectionForTests = () => {
  connection = undefined;
  superseded = false;
};
