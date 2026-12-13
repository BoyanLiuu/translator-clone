import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient } from "@tanstack/react-query";
import {
  type PersistQueryClientOptions,
  type PersistedClient,
  removeOldestQuery,
} from "@tanstack/react-query-persist-client";
import { z } from "zod";

import {
  RESPONSE_SCHEMA_VERSION,
  translateResponseSchema,
} from "@/lib/translate/contract";
import { TRANSLATE_QUERY_PREFIX } from "@/lib/use-translation";

/**
 * The query client and the `localStorage` cache behind it.
 *
 * TanStack Query is the single owner of translation results: the cache, the
 * cancellation of superseded requests, and the guarantee that an older response
 * never replaces a newer one all come from it (ARCHITECTURE §6.1). This module
 * is only its configuration, and every value here is a decision.
 */

/**
 * Seven days. Long, because a translation of identical text into the same
 * language does not go out of date — the only reason to drop an entry is to
 * reclaim space.
 */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        /**
         * `Infinity`, because the answer cannot become wrong. This is the
         * setting that makes "retype a word you already translated" free, and
         * it is also why cache *invalidation* has almost nothing to do in this
         * project: nothing is ever invalidated, only evicted.
         */
        staleTime: Infinity,
        /**
         * Never shorter than the persister's `maxAge`. An entry
         * garbage-collected from memory sooner than the persister would drop it
         * is an entry that is written to storage and then discarded before it
         * could ever be restored — the cache would look configured and do
         * nothing (ARCHITECTURE Appendix D).
         */
        gcTime: MAX_AGE_MS,
        /**
         * **No client retries.** Every retry is another request through the
         * Vercel Firewall's 30-per-minute budget (M6), spent on a failure the
         * user's next keystroke replaces anyway. The server retries instead,
         * where a retry costs no rate-limit budget and is bounded by a deadline
         * (ARCHITECTURE §6.2).
         */
        retry: false,
        /**
         * The window is not a reason to ask again: the text has not changed and
         * neither has the answer.
         */
        refetchOnWindowFocus: false,
      },
    },
  });

/**
 * `undefined` on the server, which the persister documents as the SSR case and
 * handles by making every method a no-op. It is reached during the one server
 * render of the provider; nothing queries there.
 */
const storage = typeof window === "undefined" ? undefined : window.localStorage;

/**
 * The envelope the persister writes, described loosely on purpose: the library
 * owns this shape, and the only part worth asserting here is the one we then
 * reach into.
 */
const persistedCacheSchema = z.object({
  clientState: z.object({
    queries: z.array(z.looseObject({ state: z.looseObject({}) })),
  }),
});

/**
 * **Everything read back out of browser storage is parsed, including the
 * cache.** The `buster` only says *which version of the code* wrote the
 * entries; it says nothing about whether they are still intact. A hand-edited
 * value, a half-written entry from a tab killed mid-write, or anything else
 * sharing the origin leaves a response that was never checked by anything —
 * `postTranslate`'s parse guards the network, not `localStorage` — and a
 * `detectedFrom` that is a number instead of a string renders straight into
 * the pane and throws, on this load and on every reload after it.
 *
 * A bad entry is dropped rather than discarding the whole cache, because one
 * corrupt row is not a reason to re-pay for every other translation.
 */
const deserialize = (cached: string): PersistedClient => {
  // Checked before the cast, so the cast is backed by something. A malformed
  // envelope throws, which the restore treats as a reason to discard the whole
  // cache — the right outcome when the structure itself cannot be trusted.
  const raw: unknown = JSON.parse(cached);
  persistedCacheSchema.parse(raw);
  const client = raw as PersistedClient;

  return {
    ...client,
    clientState: {
      ...client.clientState,
      queries: client.clientState.queries.filter(({ state }) => {
        // `undefined` data is a query persisted without a result — an error or
        // a cancellation. Harmless, and not ours to invent a result for.
        if (state.data === undefined) return true;
        if (translateResponseSchema.safeParse(state.data).success) return true;

        console.warn("[cache] dropped an unreadable persisted translation");
        return false;
      }),
    },
  };
};

const persister = createAsyncStoragePersister({
  storage,
  deserialize,
  /**
   * A write fails when `localStorage` is full. Dropping the oldest cached
   * query and trying again is what keeps a full quota from breaking the cache
   * outright — the alternative is that the newest translation, the one the
   * customer is looking at, is the one that fails to persist.
   */
  retry: removeOldestQuery,
});

export const persistOptions: Omit<PersistQueryClientOptions, "queryClient"> = {
  persister,
  maxAge: MAX_AGE_MS,
  /**
   * Tied to the response shape. A persisted cache saved under a different
   * buster is thrown away on restore instead of being hydrated into code that
   * expects different fields.
   */
  buster: `v${RESPONSE_SCHEMA_VERSION}`,

  dehydrateOptions: {
    /**
     * **Only translations are persisted.** From M3 this client also holds the
     * History and Saved lists, which are reads *of* IndexedDB — the durable
     * copy. Persisting them would write the same rows into `localStorage`
     * under a second, unversioned format, where they would compete for the
     * same quota as the translation cache and be restored stale after another
     * tab had changed them. The query key is the filter rather than a flag on
     * each query, so a new kind of query is excluded by default rather than
     * included by accident.
     *
     * The `status` check restores the library's own default, which this
     * predicate replaces: a failed query has no data worth keeping.
     */
    shouldDehydrateQuery: (query) =>
      query.state.status === "success" &&
      query.queryKey[0] === TRANSLATE_QUERY_PREFIX,
  },
};
